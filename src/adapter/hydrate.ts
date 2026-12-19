// I/O half of the Live Adapter: fetch Jira + Confluence (Forge user context), then hand off to the pure parser.
import api, { NeedsAuthenticationError, route } from '@forge/api';
import { computePolicyDigest, evaluateClause, findShadowedClauseIds } from '../engine/index';
import type { PolicyClause, PolicyVersion } from '../engine/contracts';
import {
  assemble,
  buildIssuePayload,
  NO_CLAUSE_TABLE,
  findPageIds,
  latestPayloadEditMs,
  nodeText,
  pageAdf,
  parseApprovals,
  parseCapabilities,
  parseCites,
  parseClauses,
  parseDestination,
  parseGovernance,
  parseViewMentionNames,
  snapshotCapabilities,
  unresolvedMentionIds,
  type AdfNode,
  type Assembled,
  type ConfluencePage,
  type JiraComment,
  type JiraIssue,
} from './parse';
import { NO_PAGE_ACCESS } from '../summary';

export const HYDRATE_DEADLINE_MS = 10_000; // SPEC §3 Tier A: one shared budget for the whole hydrate
const MAX_VERSIONS = 20;
const MAX_CANDIDATE_LINKS = 3;

export type Requester = Pick<ReturnType<typeof api.asUser>, 'requestJira' | 'requestConfluence'>;
export type Hydrated = Assembled & {
  versionsTruncated?: boolean;
  commentsTruncated?: boolean;
  candidateLinkCount?: number;
  policySpaceKey?: string;
  labels?: string[];
  issueComments?: { id?: string; text: string }[];
};

export interface PolicyInspection {
  pageId: string;
  title: string;
  spaceKey: string;
  pageUrl?: string;
  version: number;
  previousVersion?: number;
  currentDigest: string;
  previousDigest?: string;
  earlyCutoff: boolean;
  semanticChanged: boolean;
  clauses: PolicyClause[];
  shadowedClauseIds: string[];
  orphanedEscalations: string[];
  retiredClauseIds: string[];
  capabilityGrants: Record<string, string[]>;
  hasPolicyTable: boolean;
  error?: string;
}

async function getJson<T>(
  label: string,
  p: Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>,
): Promise<T> {
  const res = await p;
  // asUser: Confluence hides pages the viewer may not read behind 403/404
  if (!res.ok && label.startsWith('Confluence') && (res.status === 403 || res.status === 404)) {
    throw new Error(`${NO_PAGE_ACCESS} (restricted or deleted; HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(`${label} returned HTTP ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Best-effort resolution of mention `accountId -> displayName` for Capability-table mentions that omit `attrs.text`.
 * Zero extra calls when `attrs.text` is already populated. Uses existing `read:page:confluence` scope via `?body-format=view`.
 */
async function resolveMentionNames(
  pageId: string,
  adf: AdfNode,
  client: Requester,
  issue?: JiraIssue,
): Promise<Record<string, string>> {
  const missing = unresolvedMentionIds(adf);
  if (missing.length === 0) return {};

  const missingSet = new Set(missing);
  const names: Record<string, string> = {};
  const seedUser = (u?: { accountId?: string; displayName?: string }) => {
    const id = u?.accountId;
    const name = u?.displayName?.trim();
    if (id && name && missingSet.has(id) && !names[id]) names[id] = name;
  };
  if (issue) {
    seedUser(issue.fields.reporter);
    for (const c of issue.fields.comment?.comments ?? []) seedUser(c.author);
  }
  if (missing.every((id) => Boolean(names[id]))) return names;

  try {
    const res = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=view`);
    if (res.ok) {
      const data = (await res.json()) as { body?: { view?: { value?: string } } };
      const html = data.body?.view?.value ?? '';
      const parsed = parseViewMentionNames(html);
      for (const id of missing) {
        if (!names[id] && parsed[id]) names[id] = parsed[id];
      }
    }
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) throw e;
    // Best-effort only: fall back to "Unknown user" in parse.ts rather than leaking raw accountIds.
  }
  return names;
}

async function hydrateSinglePolicy(
  pageId: string,
  hydratedIssue: JiraIssue,
  client: Requester,
): Promise<{ assembled: Assembled; versionsTruncated: boolean }> {
  // Phase 1: fetch only the current Confluence page and validate its Clause table before requesting /versions or history.
  const current = await getJson<ConfluencePage>(
    'Confluence page',
    client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`),
  );

  const webui = current._links?.webui ?? '';
  const spaceKey = webui.match(/\/spaces\/([^/]+)/)?.[1] ?? '';
  if (spaceKey.startsWith('~')) {
    return {
      assembled: {
        fallbackReason:
          'personal Confluence spaces (~*) cannot govern Jira approvals; move the policy to a shared governance space',
      },
      versionsTruncated: false,
    };
  }

  let currentAdf: AdfNode;
  let currentClauses: PolicyClause[] | null;
  try {
    currentAdf = pageAdf(current);
    currentClauses = parseClauses(currentAdf);
  } catch (e) {
    return {
      assembled: { fallbackReason: e instanceof Error ? e.message : String(e) },
      versionsTruncated: false,
    };
  }
  if (currentClauses === null) {
    return { assembled: { fallbackReason: NO_CLAUSE_TABLE }, versionsTruncated: false };
  }

  // Phase 2: valid policy page — fetch /versions metadata, map approval timestamps, and lazy-fetch only required history.
  const versionList = await getJson<{
    results: { number: number; createdAt?: string }[];
    _links?: { next?: string };
  }>(
    'Confluence versions',
    client.requestConfluence(
      route`/wiki/api/v2/pages/${pageId}/versions?sort=-modified-date&limit=${String(MAX_VERSIONS)}`,
    ),
  );

  const seenOlder = new Set<number>();
  const olderMeta: { number: number; createdAt: string }[] = [];
  for (const v of versionList.results) {
    if (v.number < current.version.number && !seenOlder.has(v.number)) {
      seenOlder.add(v.number);
      olderMeta.push({ number: v.number, createdAt: v.createdAt ?? '' });
    }
  }
  olderMeta.sort((a, b) => b.number - a.number);
  const windowOlder = olderMeta.slice(0, MAX_VERSIONS - 1);

  const userNames = await resolveMentionNames(pageId, currentAdf, client, hydratedIssue);

  let versionsToFetch: number[] = [];
  if (windowOlder.length > 0) {
    const caps = parseCapabilities(currentAdf, userNames);
    const clauseFields = new Set(currentClauses.map((c) => c.field));
    const latestEditMs = latestPayloadEditMs(hydratedIssue, clauseFields);
    const metaVersions: PolicyVersion[] = [
      ...windowOlder.map((v) => ({ version: v.number, publishedAt: v.createdAt, clauses: [] as PolicyClause[] })),
      { version: current.version.number, publishedAt: current.version.createdAt, clauses: currentClauses },
    ].sort((a, b) => a.version - b.version);

    const approvals = parseApprovals(hydratedIssue, metaVersions, caps, latestEditMs);
    const payload = buildIssuePayload(hydratedIssue, clauseFields);
    const citedClauseIds = parseCites(hydratedIssue.fields.description ?? {});

    // Escalations signed on the current policy version are guaranteed to match currentDigest without fetching history.
    const currentVersionOverridePlus = new Set(
      approvals
        .filter((a) => a.policyVersion === current.version.number)
        .flatMap((a) => a.capabilities)
        .filter((cap) => cap.startsWith('D+:'))
        .map((cap) => cap.slice(3)),
    );
    const hasUnendorsedViolation = currentClauses.some((clause) => {
      if (evaluateClause(clause, payload).ok) return false;
      return !(clause.escalation && currentVersionOverridePlus.has(clause.escalation));
    });

    if (citedClauseIds.length > 0 || hasUnendorsedViolation) {
      // Honeywords retired-clause detection (or older-version escalation digest check) needs full history in window.
      versionsToFetch = windowOlder.map((v) => v.number);
    } else if (approvals.length > 0) {
      const oldestApprovedVersion = Math.min(...approvals.map((a) => a.policyVersion));
      if (
        oldestApprovedVersion > 0 &&
        oldestApprovedVersion < current.version.number &&
        windowOlder.some((v) => v.number === oldestApprovedVersion)
      ) {
        // Adapton early-cutoff staleness check needs only the oldest approved version's digest.
        versionsToFetch = [oldestApprovedVersion];
      }
    }
  }

  const fetchedHistory: ConfluencePage[] = [];
  const purgedVersions = new Set<number>();
  if (versionsToFetch.length > 0) {
    const historyResults = await Promise.all(
      versionsToFetch.map((n) =>
        getJson<ConfluencePage>(
          `Confluence page v${n}`,
          client.requestConfluence(
            route`/wiki/api/v2/pages/${pageId}?version=${String(n)}&body-format=atlas_doc_format`,
          ),
        ).catch((e) => {
          // only a purged version (404) may be skipped; a 429/5xx could hide a retired-clause trap, so fail closed
          if (e instanceof Error && /HTTP 404\)?$/.test(e.message)) {
            purgedVersions.add(n);
            return null;
          }
          throw e;
        }),
      ),
    );
    for (const p of historyResults) {
      if (p !== null) fetchedHistory.push(p);
    }
  }

  const fetchedOrPurged = new Set<number>([
    ...fetchedHistory.map((p) => p.version.number),
    ...purgedVersions,
  ]);
  const versionStubs = windowOlder
    .filter((v) => !fetchedOrPurged.has(v.number))
    .map((v) => ({ version: v.number, publishedAt: v.createdAt }));

  return {
    assembled: assemble(hydratedIssue, [...fetchedHistory, current], userNames, {
      currentAdf,
      currentClauses,
      versionStubs,
    }),
    versionsTruncated: Boolean(versionList._links?.next),
  };
}

async function fetchAll(issueKey: string, client: Requester, seen: { labels?: string[] }): Promise<Hydrated> {
  const [issue, remotelinks] = await Promise.all([
    getJson<JiraIssue>(
      'Jira issue',
      client.requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,description,comment,labels,reporter,project,priority,issuetype,status,components,duedate,*navigable,-attachment,-issuelinks,-subtasks,-worklog,-watches,-votes,-timetracking,-aggregateprogress,-progress,-environment&expand=names,changelog`,
      ),
    ),
    getJson<unknown>(
      'Jira remote links',
      client.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`),
    ).catch((e) => {
      if (e instanceof NeedsAuthenticationError) throw e;
      return [];
    }),
  ]);
  const labels = issue.fields.labels ?? [];
  seen.labels = labels; // later failures still pick the seed by `seed:<ID>` label (SPEC §3)

  const pageIds = findPageIds(remotelinks, issue.fields.description ?? {}).slice(0, MAX_CANDIDATE_LINKS);
  if (pageIds.length === 0) {
    return { fallbackReason: `no Confluence policy page linked from ${issueKey}`, labels };
  }

  const embeddedComments = issue.fields.comment?.comments ?? [];
  const totalComments = issue.fields.comment?.total ?? embeddedComments.length;
  const needsAllComments = totalComments > embeddedComments.length;
  const commentsTruncated = totalComments > 200;

  let hydratedIssue = issue;
  if (needsAllComments) {
    // newest first: fetch up to 200 comments (2 pages of 100) so comment floods cannot push out recent approvals
    const page1 = await getJson<{ comments?: JiraComment[] }>(
      'Jira comments',
      client.requestJira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=100`),
    );
    const page2 =
      totalComments > 100
        ? await getJson<{ comments?: JiraComment[] }>(
            'Jira comments page 2',
            client.requestJira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&startAt=100&maxResults=100`),
          )
        : { comments: [] };
    hydratedIssue = {
      ...issue,
      fields: {
        ...issue.fields,
        comment: { ...issue.fields.comment, comments: [...(page1.comments ?? []), ...(page2.comments ?? [])] },
      },
    };
  }

  const issueComments = (hydratedIssue.fields.comment?.comments ?? []).map((c) => ({
    id: c.id,
    text: nodeText(c.body),
  }));

  // Fail closed: evaluate all candidate links (skipping only pages without a Clause table).
  // Any error stops here, and >=2 pages with valid Clause tables fail closed as ambiguous policy substitution.
  const validPolicies: { assembled: Extract<Assembled, { request: unknown }>; versionsTruncated: boolean }[] = [];
  for (const pageId of pageIds) {
    const { assembled, versionsTruncated } = await hydrateSinglePolicy(pageId, hydratedIssue, client);
    if ('request' in assembled) {
      validPolicies.push({ assembled, versionsTruncated });
      continue;
    }
    if (assembled.fallbackReason !== NO_CLAUSE_TABLE) {
      return { ...assembled, labels, versionsTruncated, commentsTruncated };
    }
  }
  if (validPolicies.length > 1) {
    const ids = validPolicies.map((p) => p.assembled.policy.pageId).join(', ');
    return {
      fallbackReason: `multiple Confluence policy pages with Clause tables are linked (${ids}); keep only one governing policy link`,
      labels,
    };
  }
  if (validPolicies.length === 1) {
    const winner = validPolicies[0];
    return {
      ...winner.assembled,
      labels,
      versionsTruncated: winner.versionsTruncated,
      commentsTruncated,
      candidateLinkCount: pageIds.length,
      policySpaceKey: winner.assembled.policy.spaceKey,
      issueComments,
    };
  }
  return { fallbackReason: NO_CLAUSE_TABLE, labels };
}

/**
 * Live hydrate under one 10s deadline. Any failure becomes `{ fallbackReason }`, except
 * NeedsAuthenticationError, which is rethrown so Forge can show the user-consent prompt.
 */
export async function hydrate(issueKey: string, client: Requester = api.asUser()): Promise<Hydrated> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const seen: { labels?: string[] } = {};
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`live hydrate exceeded ${HYDRATE_DEADLINE_MS / 1000}s`)),
        HYDRATE_DEADLINE_MS,
      );
    });
    return await Promise.race([fetchAll(issueKey, client, seen), deadline]);
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) throw e;
    return { fallbackReason: e instanceof Error ? e.message : String(e), labels: seen.labels };
  } finally {
    clearTimeout(timer);
  }
}

/** Inspect a Confluence policy page (for Confluence byline & Rovo blast-radius audits). */
export async function hydratePolicyPage(
  pageId: string,
  client: Requester = api.asUser(),
): Promise<PolicyInspection> {
  const [current, versionList] = await Promise.all([
    getJson<ConfluencePage>(
      'Confluence page',
      client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`),
    ),
    getJson<{ results: { number: number }[] }>(
      'Confluence versions',
      client.requestConfluence(route`/wiki/api/v2/pages/${pageId}/versions?sort=-modified-date&limit=${String(MAX_VERSIONS)}`),
    ).catch((e) => {
      if (e instanceof NeedsAuthenticationError) throw e;
      return { results: [] };
    }),
  ]);

  const adf = pageAdf(current);
  const webui = current._links?.webui ?? '';
  const spaceKey = webui.match(/\/spaces\/([^/]+)/)?.[1] ?? '';
  const pageUrl = current._links?.base && webui ? `${current._links.base}${webui}` : undefined;

  if (spaceKey.startsWith('~')) {
    return {
      pageId: current.id,
      title: current.title,
      spaceKey,
      pageUrl,
      version: current.version.number,
      currentDigest: '',
      earlyCutoff: false,
      semanticChanged: false,
      clauses: [],
      shadowedClauseIds: [],
      orphanedEscalations: [],
      retiredClauseIds: [],
      capabilityGrants: {},
      hasPolicyTable: false,
      error: 'Personal Confluence spaces (~*) cannot govern Jira approvals; move this policy to a shared space.',
    };
  }

  let clauses: PolicyClause[] | null = null;
  let parseErr: string | undefined;
  try {
    clauses = parseClauses(adf);
  } catch (e) {
    parseErr = e instanceof Error ? e.message : String(e);
  }

  if (!clauses || parseErr) {
    return {
      pageId: current.id,
      title: current.title,
      spaceKey,
      pageUrl,
      version: current.version.number,
      currentDigest: '',
      earlyCutoff: false,
      semanticChanged: false,
      clauses: [],
      shadowedClauseIds: [],
      orphanedEscalations: [],
      retiredClauseIds: [],
      capabilityGrants: {},
      hasPolicyTable: false,
      error: parseErr,
    };
  }

  const userNames = await resolveMentionNames(pageId, adf, client);
  const caps = parseCapabilities(adf, userNames);
  const currentVer: PolicyVersion = {
    version: current.version.number,
    publishedAt: current.version.createdAt,
    clauses,
    capabilitySnapshot: snapshotCapabilities(caps),
    destinationSnapshot: parseDestination(adf),
    governance: parseGovernance(adf),
  };
  const currentDigest = await computePolicyDigest(currentVer);

  const priorNums = versionList.results
    .map((v) => v.number)
    .filter((n) => n < current.version.number)
    .sort((a, b) => b - a)
    .slice(0, MAX_VERSIONS - 1);
  const prevNum = priorNums[0];

  let previousDigest: string | undefined;
  const retiredSet = new Set<string>();
  const curIds = new Set(clauses.map((c) => c.id));
  if (priorNums.length > 0) {
    const priorPages = await Promise.all(
      priorNums.map((n) =>
        getJson<ConfluencePage>(
          `Confluence page v${n}`,
          client.requestConfluence(
            route`/wiki/api/v2/pages/${pageId}?version=${String(n)}&body-format=atlas_doc_format`,
          ),
        ).catch((e) => {
          if (e instanceof NeedsAuthenticationError) throw e;
          return null;
        }),
      ),
    );
    for (const prevPage of priorPages) {
      if (!prevPage) continue;
      const prevAdf = pageAdf(prevPage);
      let prevClauses: PolicyClause[] = [];
      try {
        prevClauses = parseClauses(prevAdf) ?? [];
      } catch {
        prevClauses = [];
      }
      for (const c of prevClauses) {
        if (!curIds.has(c.id)) retiredSet.add(c.id);
      }
      if (prevPage.version.number === prevNum && prevClauses.length > 0) {
        const prevCaps = parseCapabilities(prevAdf, userNames);
        previousDigest = await computePolicyDigest({
          version: prevPage.version.number,
          publishedAt: prevPage.version.createdAt,
          clauses: prevClauses,
          capabilitySnapshot: snapshotCapabilities(prevCaps),
          destinationSnapshot: parseDestination(prevAdf),
          governance: parseGovernance(prevAdf),
        });
      }
    }
  }
  const retiredClauseIds = [...retiredSet];

  const earlyCutoff = Boolean(previousDigest && previousDigest === currentDigest);
  const semanticChanged = Boolean(previousDigest && previousDigest !== currentDigest);
  const capabilityGrants: Record<string, string[]> = {};
  for (const [cap, h] of Object.entries(caps)) {
    capabilityGrants[cap] = h.names;
  }
  const orphanedEscalations = [
    ...new Set(
      clauses
        .filter((c) => {
          if (!c.escalation) return false;
          const entry = caps[`D+:${c.escalation}`];
          return !entry || (entry.ids.length === 0 && entry.plainNames.length === 0);
        })
        .map((c) => c.escalation as string),
    ),
  ];

  return {
    pageId: current.id,
    title: current.title,
    spaceKey,
    pageUrl,
    version: current.version.number,
    previousVersion: prevNum,
    currentDigest,
    previousDigest,
    earlyCutoff,
    semanticChanged,
    clauses,
    shadowedClauseIds: findShadowedClauseIds(clauses),
    orphanedEscalations,
    retiredClauseIds,
    capabilityGrants,
    hasPolicyTable: true,
  };
}
