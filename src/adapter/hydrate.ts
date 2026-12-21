// I/O half of the Live Adapter: fetch Jira + Confluence (Forge user context), then hand off to the pure parser.
import api, { NeedsAuthenticationError, route } from "@forge/api";
import { mapWithConcurrency } from "../concurrency";
import { withDeadline } from "../deadline";
import type { PolicyClause, PolicyVersion } from "../engine/contracts";
import { computePolicyDigest, evaluateClause, findShadowedClauseIds } from "../engine/index";
import { type FallbackKind, NO_PAGE_ACCESS } from "../summary";
import {
  type AdfNode,
  type Assembled,
  assemble,
  buildIssuePayload,
  type ConfluencePage,
  deriveCapabilityGrants,
  findOrphanedEscalations,
  findPageIds,
  type JiraComment,
  type JiraIssue,
  latestPayloadEditMs,
  NO_CLAUSE_TABLE,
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
} from "./parse";

export type { FallbackKind };

export const HYDRATE_DEADLINE_MS = 10_000; // SPEC §3 Tier A: one shared budget for the whole hydrate
const MAX_VERSIONS = 20;
const MAX_CANDIDATE_LINKS = 3;
const POLICY_VERSION_CONCURRENCY = 4;

export interface CachedPolicyHistory {
  pages: ConfluencePage[];
  versionsTruncated: boolean;
}

/** Request-scoped cache deduplicating in-flight and completed Confluence policy history fetches per pageId. */
export type PolicyCache = Map<string, Promise<CachedPolicyHistory>>;

export type Requester = Pick<ReturnType<typeof api.asUser>, "requestJira" | "requestConfluence">;
export type Hydrated = Assembled & {
  versionsTruncated?: boolean;
  commentsTruncated?: boolean;
  candidateLinkCount?: number;
  policySpaceKey?: string;
  labels?: string[];
  issueComments?: { id?: string; text: string }[];
  fallbackKind?: FallbackKind;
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
  if (!res.ok && label.startsWith("Confluence") && (res.status === 403 || res.status === 404)) {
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
    const res = await client.requestConfluence(
      route`/wiki/api/v2/pages/${pageId}?body-format=view`,
    );
    if (res.ok) {
      const data = (await res.json()) as { body?: { view?: { value?: string } } };
      const html = data.body?.view?.value ?? "";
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

interface ConfluenceVersionList {
  results: { number: number; createdAt?: string }[];
  _links?: { next?: string };
}

function fetchCurrentPolicyPage(pageId: string, client: Requester): Promise<ConfluencePage> {
  return getJson<ConfluencePage>(
    "Confluence page",
    client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`),
  );
}

function fetchPolicyVersionList(
  pageId: string,
  client: Requester,
  opts?: { tolerateErrors?: boolean },
): Promise<{ versionList: ConfluenceVersionList; ok: boolean }> {
  return getJson<ConfluenceVersionList>(
    "Confluence versions",
    client.requestConfluence(
      route`/wiki/api/v2/pages/${pageId}/versions?sort=-modified-date&limit=${String(MAX_VERSIONS)}`,
    ),
  )
    .then((versionList) => ({ versionList, ok: true }))
    .catch((e) => {
      if (!opts?.tolerateErrors || e instanceof NeedsAuthenticationError) throw e;
      return { versionList: { results: [] }, ok: false };
    });
}

async function fetchHistoricalPolicyPages(
  pageId: string,
  versionNumbers: number[],
  client: Requester,
  opts?: { tolerateErrors?: boolean },
): Promise<{ pages: ConfluencePage[]; purgedVersions: Set<number>; complete: boolean }> {
  const purgedVersions = new Set<number>();
  let complete = true;
  const results = versionNumbers.length
    ? await mapWithConcurrency(versionNumbers, POLICY_VERSION_CONCURRENCY, (n) =>
        getJson<ConfluencePage>(
          `Confluence page v${n}`,
          client.requestConfluence(
            route`/wiki/api/v2/pages/${pageId}?version=${String(n)}&body-format=atlas_doc_format`,
          ),
        ).catch((e) => {
          if (e instanceof NeedsAuthenticationError) throw e;
          if (e instanceof Error && /HTTP 404\)?$/.test(e.message)) {
            purgedVersions.add(n);
            return null;
          }
          if (!opts?.tolerateErrors) throw e;
          complete = false;
          return null;
        }),
      )
    : [];
  return {
    pages: results.filter((p): p is ConfluencePage => p !== null),
    purgedVersions,
    complete,
  };
}

async function fetchPolicyHistory(pageId: string, client: Requester): Promise<CachedPolicyHistory> {
  const [current, { versionList }] = await Promise.all([
    fetchCurrentPolicyPage(pageId, client),
    fetchPolicyVersionList(pageId, client),
  ]);

  const older = versionList.results
    .map((v) => v.number)
    .filter((n) => n !== current.version.number)
    .sort((a, b) => b - a)
    .slice(0, MAX_VERSIONS - 1);

  const { pages: history } = await fetchHistoricalPolicyPages(pageId, older, client);
  return {
    pages: [...history, current],
    versionsTruncated: Boolean(versionList._links?.next),
  };
}

function getPolicyHistory(
  pageId: string,
  client: Requester,
  policyCache: PolicyCache,
): Promise<CachedPolicyHistory> {
  const existing = policyCache.get(pageId);
  if (existing) return existing;
  const pending = fetchPolicyHistory(pageId, client);
  // Prevent unhandled rejection warnings if a caller's deadline wins before this shared fetch rejects;
  // awaiting `pending` still propagates the exact rejection to every dependent caller.
  pending.catch(() => undefined);
  policyCache.set(pageId, pending);
  return pending;
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

function settle<T>(p: Promise<T>): Promise<Settled<T>> {
  return p.then(
    (value): Settled<T> => ({ ok: true, value }),
    (error): Settled<T> => ({ ok: false, error }),
  );
}

async function hydrateSinglePolicy(
  pageId: string,
  hydratedIssue: JiraIssue,
  client: Requester,
  policyCache?: PolicyCache,
  prefetched?: CachedPolicyHistory | ConfluencePage,
): Promise<{ assembled: Assembled; versionsTruncated: boolean }> {
  // Batch audit mode: reuse the request-scoped PolicyCache so N linked issues share one history fetch.
  if (policyCache) {
    const { pages, versionsTruncated } =
      prefetched && "pages" in prefetched
        ? prefetched
        : await getPolicyHistory(pageId, client, policyCache);
    const current = pages[pages.length - 1];
    const userNames = current
      ? await resolveMentionNames(pageId, pageAdf(current), client, hydratedIssue)
      : {};
    return {
      assembled: assemble(hydratedIssue, pages, userNames),
      versionsTruncated,
    };
  }

  // Single-issue mode — Phase 1: fetch only the current Confluence page and validate its Clause table before /versions or history.
  const current =
    prefetched && !("pages" in prefetched)
      ? prefetched
      : await fetchCurrentPolicyPage(pageId, client);

  const webui = current._links?.webui ?? "";
  const spaceKey = webui.match(/\/spaces\/([^/]+)/)?.[1] ?? "";
  if (spaceKey.startsWith("~")) {
    return {
      assembled: {
        fallbackReason:
          "personal Confluence spaces (~*) cannot govern Jira approvals; move the policy to a shared governance space",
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

  // Phase 2: valid policy page — fetch /versions metadata and resolve mentions concurrently, then lazy-fetch only required history.
  const [{ versionList }, userNames] = await Promise.all([
    fetchPolicyVersionList(pageId, client),
    resolveMentionNames(pageId, currentAdf, client, hydratedIssue),
  ]);

  const seenOlder = new Set<number>();
  const olderMeta: { number: number; createdAt: string }[] = [];
  for (const v of versionList.results) {
    if (v.number < current.version.number && !seenOlder.has(v.number)) {
      seenOlder.add(v.number);
      olderMeta.push({ number: v.number, createdAt: v.createdAt ?? "" });
    }
  }
  olderMeta.sort((a, b) => b.number - a.number);
  const windowOlder = olderMeta.slice(0, MAX_VERSIONS - 1);

  let versionsToFetch: number[] = [];
  if (windowOlder.length > 0) {
    const caps = parseCapabilities(currentAdf, userNames);
    const clauseFields = new Set(currentClauses.map((c) => c.field));
    const latestEditMs = latestPayloadEditMs(hydratedIssue, clauseFields);
    const metaVersions: PolicyVersion[] = [
      ...windowOlder.map((v) => ({
        version: v.number,
        publishedAt: v.createdAt,
        clauses: [] as PolicyClause[],
      })),
      {
        version: current.version.number,
        publishedAt: current.version.createdAt,
        clauses: currentClauses,
      },
    ].sort((a, b) => a.version - b.version);

    const approvals = parseApprovals(hydratedIssue, metaVersions, caps, latestEditMs);
    const payload = buildIssuePayload(hydratedIssue, clauseFields);
    const citedClauseIds = parseCites(hydratedIssue.fields.description ?? {});

    // Escalations signed on the current policy version are guaranteed to match currentDigest without fetching history.
    const currentVersionOverridePlus = new Set(
      approvals
        .filter((a) => a.policyVersion === current.version.number)
        .flatMap((a) => a.capabilities)
        .filter((cap) => cap.startsWith("D+:"))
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

  const { pages: fetchedHistory, purgedVersions } = await fetchHistoricalPolicyPages(
    pageId,
    versionsToFetch,
    client,
  );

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

async function fetchAll(
  issueKey: string,
  client: Requester,
  seen: { labels?: string[] },
  policyCache?: PolicyCache,
): Promise<Hydrated> {
  const [issue, remotelinks] = await Promise.all([
    getJson<JiraIssue>(
      "Jira issue",
      client.requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,description,comment,labels,reporter,project,priority,issuetype,status,components,duedate,*navigable,-attachment,-issuelinks,-subtasks,-worklog,-watches,-votes,-timetracking,-aggregateprogress,-progress,-environment&expand=names,changelog`,
      ),
    ),
    getJson<unknown>(
      "Jira remote links",
      client.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`),
    ).catch((e) => {
      if (e instanceof NeedsAuthenticationError) throw e;
      return [];
    }),
  ]);
  const labels = issue.fields.labels ?? [];
  seen.labels = labels; // later failures still pick the seed by `seed:<ID>` label (SPEC §3)

  const pageIds = findPageIds(remotelinks, issue.fields.description ?? {}).slice(
    0,
    MAX_CANDIDATE_LINKS,
  );
  if (pageIds.length === 0) {
    return {
      fallbackReason: `no Confluence policy page linked from ${issueKey}`,
      fallbackKind: "unlinked_policy",
      labels,
    };
  }

  const embeddedComments = issue.fields.comment?.comments ?? [];
  const totalComments = issue.fields.comment?.total ?? embeddedComments.length;
  const needsAllComments = totalComments > embeddedComments.length;
  const commentsTruncated = totalComments > 200;

  // Start comment pagination (pages 1 & 2 concurrently when totalComments > 100) in parallel with
  // Confluence candidate page fetches (up to MAX_CANDIDATE_LINKS). Every promise is settled so sibling
  // rejections never emit unhandled rejections if an earlier check fails closed.
  const commentsPromise: Promise<Settled<JiraComment[]>> | null = needsAllComments
    ? settle(
        (async () => {
          // newest first: fetch up to 200 comments (2 pages of 100) so comment floods cannot push out recent approvals
          const page1Promise = getJson<{ comments?: JiraComment[] }>(
            "Jira comments",
            client.requestJira(
              route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=100`,
            ),
          );
          const page2Promise =
            totalComments > 100
              ? getJson<{ comments?: JiraComment[] }>(
                  "Jira comments page 2",
                  client.requestJira(
                    route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&startAt=100&maxResults=100`,
                  ),
                )
              : Promise.resolve({ comments: [] as JiraComment[] });
          const [page1, page2] = await Promise.all([page1Promise, page2Promise]);
          return [...(page1.comments ?? []), ...(page2.comments ?? [])];
        })(),
      )
    : null;

  const candidatePrefetches: Promise<Settled<CachedPolicyHistory | ConfluencePage>>[] = pageIds.map(
    (pageId) =>
      policyCache
        ? settle(getPolicyHistory(pageId, client, policyCache))
        : settle(fetchCurrentPolicyPage(pageId, client)),
  );

  let hydratedIssue = issue;
  if (commentsPromise) {
    const commentsRes = await commentsPromise;
    if (!commentsRes.ok) throw commentsRes.error;
    hydratedIssue = {
      ...issue,
      fields: {
        ...issue.fields,
        comment: {
          ...issue.fields.comment,
          comments: commentsRes.value,
        },
      },
    };
  }

  const issueComments = (hydratedIssue.fields.comment?.comments ?? []).map((c) => ({
    id: c.id,
    text: nodeText(c.body),
  }));

  // Fail closed: evaluate all candidate links in pageIds order (skipping only pages without a Clause table).
  // Any error stops here, and >=2 pages with valid Clause tables fail closed as ambiguous policy substitution.
  const validPolicies: {
    assembled: Extract<Assembled, { request: unknown }>;
    versionsTruncated: boolean;
  }[] = [];
  for (let i = 0; i < pageIds.length; i++) {
    const prefetched = await candidatePrefetches[i];
    if (!prefetched.ok) throw prefetched.error;
    const { assembled, versionsTruncated } = await hydrateSinglePolicy(
      pageIds[i],
      hydratedIssue,
      client,
      policyCache,
      prefetched.value,
    );
    if ("request" in assembled) {
      validPolicies.push({ assembled, versionsTruncated });
      continue;
    }
    if (assembled.fallbackReason !== NO_CLAUSE_TABLE) {
      return {
        ...assembled,
        fallbackKind: "unlinked_policy",
        labels,
        versionsTruncated,
        commentsTruncated,
      };
    }
  }
  if (validPolicies.length > 1) {
    const ids = validPolicies.map((p) => p.assembled.policy.pageId).join(", ");
    return {
      fallbackReason: `multiple Confluence policy pages with Clause tables are linked (${ids}); keep only one governing policy link`,
      fallbackKind: "unlinked_policy",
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
  return { fallbackReason: NO_CLAUSE_TABLE, fallbackKind: "unlinked_policy", labels };
}

/**
 * Live hydrate under one 10s deadline. Any failure becomes `{ fallbackReason, fallbackKind }`, except
 * NeedsAuthenticationError, which is rethrown so Forge can show the user-consent prompt.
 */
export async function hydrate(
  issueKey: string,
  client: Requester = api.asUser(),
  policyCache?: PolicyCache,
): Promise<Hydrated> {
  const seen: { labels?: string[] } = {};
  try {
    return await withDeadline(HYDRATE_DEADLINE_MS, "live hydrate", () =>
      fetchAll(issueKey, client, seen, policyCache),
    );
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) throw e;
    const message = e instanceof Error ? e.message : String(e);
    const fallbackKind: FallbackKind = message.startsWith(NO_PAGE_ACCESS)
      ? "no_access"
      : "transient_error";
    return { fallbackReason: message, fallbackKind, labels: seen.labels };
  }
}

/** Inspect a Confluence policy page (for Confluence byline & Rovo blast-radius audits). */
export async function hydratePolicyPage(
  pageId: string,
  client: Requester = api.asUser(),
  policyCache?: PolicyCache,
): Promise<PolicyInspection> {
  let current: ConfluencePage;
  let versionList: ConfluenceVersionList;
  let versionListOk = true;
  let preloadedPriorPages: ConfluencePage[] | null = null;

  const cachedPromise = policyCache?.get(pageId);
  if (cachedPromise) {
    const cached = await cachedPromise;
    current = cached.pages[cached.pages.length - 1];
    preloadedPriorPages = cached.pages.slice(0, -1);
    versionList = {
      results: cached.pages.map((p) => ({ number: p.version.number })),
      _links: cached.versionsTruncated ? { next: "cached" } : undefined,
    };
  } else {
    const [loadedCurrent, versionRes] = await Promise.all([
      fetchCurrentPolicyPage(pageId, client),
      fetchPolicyVersionList(pageId, client, { tolerateErrors: true }),
    ]);
    current = loadedCurrent;
    versionList = versionRes.versionList;
    versionListOk = versionRes.ok;
  }

  const adf = pageAdf(current);
  const webui = current._links?.webui ?? "";
  const spaceKey = webui.match(/\/spaces\/([^/]+)/)?.[1] ?? "";
  const pageUrl = current._links?.base && webui ? `${current._links.base}${webui}` : undefined;

  if (spaceKey.startsWith("~")) {
    return {
      pageId: current.id,
      title: current.title,
      spaceKey,
      pageUrl,
      version: current.version.number,
      currentDigest: "",
      earlyCutoff: false,
      semanticChanged: false,
      clauses: [],
      shadowedClauseIds: [],
      orphanedEscalations: [],
      retiredClauseIds: [],
      capabilityGrants: {},
      hasPolicyTable: false,
      error:
        "Personal Confluence spaces (~*) cannot govern Jira approvals; move this policy to a shared space.",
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
      currentDigest: "",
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
  let priorHistoryComplete = versionListOk;
  let history = preloadedPriorPages;
  if (!history) {
    const fetched = await fetchHistoricalPolicyPages(pageId, priorNums, client, {
      tolerateErrors: true,
    });
    history = fetched.pages;
    priorHistoryComplete = versionListOk && fetched.complete;
  }
  if (policyCache && priorHistoryComplete && !policyCache.has(pageId)) {
    policyCache.set(
      pageId,
      Promise.resolve({
        pages: [...history, current],
        versionsTruncated: Boolean(versionList._links?.next),
      }),
    );
  }
  for (const prevPage of history) {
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
  const retiredClauseIds = [...retiredSet];

  const earlyCutoff = Boolean(previousDigest && previousDigest === currentDigest);
  const semanticChanged = Boolean(previousDigest && previousDigest !== currentDigest);
  const { capabilityGrants } = deriveCapabilityGrants(caps);
  const orphanedEscalations = findOrphanedEscalations(clauses, caps);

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
