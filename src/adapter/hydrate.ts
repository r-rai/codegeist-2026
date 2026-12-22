// I/O half of the Live Adapter: fetch Jira + Confluence (Forge user context), then hand off to the pure parser.
import api, { NeedsAuthenticationError, route } from "@forge/api";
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

export type PolicyStage1Result =
  | {
      kind: "valid";
      current: ConfluencePage;
      spaceKey: string;
      pageUrl?: string;
      currentAdf: AdfNode;
      currentClauses: PolicyClause[];
    }
  | {
      kind: "personal_space";
      current: ConfluencePage;
      spaceKey: string;
      pageUrl?: string;
    }
  | {
      kind: "no_clause_table";
      current: ConfluencePage;
      spaceKey: string;
      pageUrl?: string;
    }
  | {
      kind: "parse_error";
      current: ConfluencePage;
      spaceKey: string;
      pageUrl?: string;
      error: string;
    };

export interface CachedVersionMeta {
  windowOlder: { number: number; createdAt: string }[];
  versionsTruncated: boolean;
}

export interface PolicyCacheEntry {
  /** Stage 1: shared in-flight/resolved current-page fetch and validation. */
  stage1: Promise<PolicyStage1Result>;
  /** Optional shared in-flight/resolved `?body-format=view` mention lookup. */
  viewMentionNames?: Promise<Record<string, string>>;
  /** Stage 2a: lazy `/versions` metadata promise (populated only for valid policy pages). */
  versions?: Promise<CachedVersionMeta>;
  /** Stage 2b: per-version body cache (`null` ONLY for confirmed HTTP 404 purged versions). */
  versionPages: Map<number, Promise<ConfluencePage | null>>;
  /** Per-page concurrency gate bounding concurrent Confluence fetches at POLICY_VERSION_CONCURRENCY. */
  runLimited: <T>(fn: () => Promise<T>) => Promise<T>;
}

/** Request-scoped two-stage lazy cache deduplicating Confluence policy fetches per pageId. */
export type PolicyCache = Map<string, PolicyCacheEntry>;

function createConcurrencyLimiter(limit: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiters: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiters.shift()?.();
    }
  };
}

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

function fetchViewMentionNames(pageId: string, client: Requester): Promise<Record<string, string>> {
  return (async () => {
    try {
      const res = await client.requestConfluence(
        route`/wiki/api/v2/pages/${pageId}?body-format=view`,
      );
      if (res.ok) {
        const data = (await res.json()) as { body?: { view?: { value?: string } } };
        return parseViewMentionNames(data.body?.view?.value ?? "");
      }
    } catch (e) {
      if (e instanceof NeedsAuthenticationError) throw e;
      // Best-effort only: fall back to "Unknown user" in parse.ts rather than leaking raw accountIds.
    }
    return {};
  })();
}

function getViewMentionNames(
  pageId: string,
  client: Requester,
  cacheEntry: PolicyCacheEntry,
): Promise<Record<string, string>> {
  if (!cacheEntry.viewMentionNames) {
    const pending = cacheEntry.runLimited(() => fetchViewMentionNames(pageId, client));
    // Prevent unhandled rejection warnings if a caller's deadline wins before this shared fetch rejects;
    // awaiting `pending` still propagates NeedsAuthenticationError to every dependent caller.
    pending.catch(() => undefined);
    cacheEntry.viewMentionNames = pending;
  }
  return cacheEntry.viewMentionNames;
}

/**
 * Best-effort resolution of mention `accountId -> displayName` for Capability-table mentions that omit `attrs.text`.
 * Zero extra calls when `attrs.text` is already populated. Uses existing `read:page:confluence` scope via `?body-format=view`.
 */
async function resolveMentionNames(
  pageId: string,
  adf: AdfNode,
  client: Requester,
  cacheEntry: PolicyCacheEntry,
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

  const parsed = await getViewMentionNames(pageId, client, cacheEntry);
  for (const id of missing) {
    if (!names[id] && parsed[id]) names[id] = parsed[id];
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

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

function settle<T>(p: Promise<T>): Promise<Settled<T>> {
  return p.then(
    (value): Settled<T> => ({ ok: true, value }),
    (error): Settled<T> => ({ ok: false, error }),
  );
}

async function loadPolicyStage1(pageId: string, client: Requester): Promise<PolicyStage1Result> {
  const current = await fetchCurrentPolicyPage(pageId, client);
  const webui = current._links?.webui ?? "";
  const spaceKey = webui.match(/\/spaces\/([^/]+)/)?.[1] ?? "";
  const pageUrl = current._links?.base && webui ? `${current._links.base}${webui}` : undefined;

  if (spaceKey.startsWith("~")) {
    return { kind: "personal_space", current, spaceKey, pageUrl };
  }

  let currentAdf: AdfNode;
  let currentClauses: PolicyClause[] | null;
  try {
    currentAdf = pageAdf(current);
    currentClauses = parseClauses(currentAdf);
  } catch (e) {
    return {
      kind: "parse_error",
      current,
      spaceKey,
      pageUrl,
      error: e instanceof Error ? e.message : String(e),
    };
  }
  if (currentClauses === null) {
    return { kind: "no_clause_table", current, spaceKey, pageUrl };
  }
  return { kind: "valid", current, spaceKey, pageUrl, currentAdf, currentClauses };
}

function getOrCreatePolicyEntry(
  pageId: string,
  client: Requester,
  policyCache?: PolicyCache,
): PolicyCacheEntry {
  const existing = policyCache?.get(pageId);
  if (existing) return existing;

  const stage1 = loadPolicyStage1(pageId, client);
  // Prevent unhandled rejection warnings if a caller's deadline wins before this shared fetch rejects;
  // awaiting `stage1` still propagates the exact rejection to every dependent caller.
  stage1.catch(() => undefined);

  const entry: PolicyCacheEntry = {
    stage1,
    versionPages: new Map(),
    runLimited: createConcurrencyLimiter(POLICY_VERSION_CONCURRENCY),
  };
  policyCache?.set(pageId, entry);
  return entry;
}

function getPolicyVersionMeta(
  pageId: string,
  currentVersion: number,
  entry: PolicyCacheEntry,
  client: Requester,
): Promise<CachedVersionMeta> {
  if (!entry.versions) {
    const pending = getJson<ConfluenceVersionList>(
      "Confluence versions",
      client.requestConfluence(
        route`/wiki/api/v2/pages/${pageId}/versions?sort=-modified-date&limit=${String(MAX_VERSIONS)}`,
      ),
    ).then((versionList) => {
      const seenOlder = new Set<number>();
      const olderMeta: { number: number; createdAt: string }[] = [];
      for (const v of versionList.results) {
        if (v.number < currentVersion && !seenOlder.has(v.number)) {
          seenOlder.add(v.number);
          olderMeta.push({ number: v.number, createdAt: v.createdAt ?? "" });
        }
      }
      olderMeta.sort((a, b) => b.number - a.number);
      return {
        windowOlder: olderMeta.slice(0, MAX_VERSIONS - 1),
        versionsTruncated: Boolean(versionList._links?.next),
      };
    });
    pending.catch(() => undefined);
    entry.versions = pending;
  }
  return entry.versions;
}

function getOrFetchVersionPage(
  entry: PolicyCacheEntry,
  pageId: string,
  versionNumber: number,
  client: Requester,
): Promise<ConfluencePage | null> {
  const existing = entry.versionPages.get(versionNumber);
  if (existing) return existing;

  const pending = entry.runLimited(() =>
    getJson<ConfluencePage>(
      `Confluence page v${versionNumber}`,
      client.requestConfluence(
        route`/wiki/api/v2/pages/${pageId}?version=${String(versionNumber)}&body-format=atlas_doc_format`,
      ),
    ).catch((e) => {
      if (e instanceof NeedsAuthenticationError) throw e;
      // Only confirmed HTTP 404 purged versions may be cached as missing (null);
      // HTTP 429 and 5xx errors stay rejected so fail-closed callers never treat them as missing.
      if (e instanceof Error && /HTTP 404\)?$/.test(e.message)) {
        return null;
      }
      throw e;
    }),
  );
  pending.catch(() => undefined);
  entry.versionPages.set(versionNumber, pending);
  return pending;
}

async function fetchCachedHistoricalPages(
  entry: PolicyCacheEntry,
  pageId: string,
  versionNumbers: number[],
  client: Requester,
  opts?: { tolerateErrors?: boolean },
): Promise<{ pages: ConfluencePage[]; purgedVersions: Set<number> }> {
  const purgedVersions = new Set<number>();
  const results = await Promise.all(
    versionNumbers.map(async (n) => {
      try {
        const page = await getOrFetchVersionPage(entry, pageId, n, client);
        if (page === null) purgedVersions.add(n);
        return page;
      } catch (e) {
        if (e instanceof NeedsAuthenticationError) throw e;
        if (!opts?.tolerateErrors) throw e;
        return null;
      }
    }),
  );
  return {
    pages: results.filter((p): p is ConfluencePage => p !== null),
    purgedVersions,
  };
}

async function hydrateSinglePolicy(
  pageId: string,
  hydratedIssue: JiraIssue,
  client: Requester,
  policyCache?: PolicyCache,
  prefetched?: { entry: PolicyCacheEntry; stage1: PolicyStage1Result },
): Promise<{ assembled: Assembled; versionsTruncated: boolean }> {
  // Stage 1: fetch only the current Confluence page and validate its Clause table before /versions or history.
  const entry = prefetched?.entry ?? getOrCreatePolicyEntry(pageId, client, policyCache);
  const stage1 = prefetched?.stage1 ?? (await entry.stage1);

  if (stage1.kind === "personal_space") {
    return {
      assembled: {
        fallbackReason:
          "personal Confluence spaces (~*) cannot govern Jira approvals; move the policy to a shared governance space",
      },
      versionsTruncated: false,
    };
  }
  if (stage1.kind === "parse_error") {
    return {
      assembled: { fallbackReason: stage1.error },
      versionsTruncated: false,
    };
  }
  if (stage1.kind === "no_clause_table") {
    return { assembled: { fallbackReason: NO_CLAUSE_TABLE }, versionsTruncated: false };
  }

  const { current, currentAdf, currentClauses } = stage1;

  // Stage 2: valid policy page — fetch /versions metadata and resolve mentions concurrently, then lazy-fetch only required history.
  const [{ windowOlder, versionsTruncated }, userNames] = await Promise.all([
    getPolicyVersionMeta(pageId, current.version.number, entry, client),
    resolveMentionNames(pageId, currentAdf, client, entry, hydratedIssue),
  ]);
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

  const { pages: fetchedHistory, purgedVersions } = await fetchCachedHistoricalPages(
    entry,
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
    versionsTruncated,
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

  const candidateEntries = pageIds.map((pageId) =>
    getOrCreatePolicyEntry(pageId, client, policyCache),
  );
  const candidatePrefetches: Promise<Settled<PolicyStage1Result>>[] = candidateEntries.map(
    (entry) => settle(entry.stage1),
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
      { entry: candidateEntries[i], stage1: prefetched.value },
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
  const entry = getOrCreatePolicyEntry(pageId, client, policyCache);
  const stage1 = await entry.stage1;
  const { current, spaceKey, pageUrl } = stage1;

  if (stage1.kind === "personal_space") {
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

  if (stage1.kind !== "valid") {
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
      error: stage1.kind === "parse_error" ? stage1.error : undefined,
    };
  }

  const { currentAdf: adf, currentClauses: clauses } = stage1;

  const userNames = await resolveMentionNames(pageId, adf, client, entry);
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

  let windowOlder: { number: number; createdAt: string }[] = [];
  try {
    const versionMeta = await getPolicyVersionMeta(pageId, current.version.number, entry, client);
    windowOlder = versionMeta.windowOlder;
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) throw e;
    windowOlder = [];
  }

  const priorNums = windowOlder.map((v) => v.number);
  const prevNum = priorNums[0];

  let previousDigest: string | undefined;
  const retiredSet = new Set<string>();
  const curIds = new Set(clauses.map((c) => c.id));
  const { pages: history } = await fetchCachedHistoricalPages(entry, pageId, priorNums, client, {
    tolerateErrors: true,
  });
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
