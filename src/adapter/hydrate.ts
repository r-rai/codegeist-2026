// I/O half of the Live Adapter: fetch Jira + Confluence (Forge user context), then hand off to the pure parser.
import api, { NeedsAuthenticationError, route } from '@forge/api';
import { assemble, findPageId, type Assembled, type ConfluencePage, type JiraComment, type JiraIssue } from './parse';
import { NO_PAGE_ACCESS } from '../summary';

export const HYDRATE_DEADLINE_MS = 10_000; // SPEC §3 Tier A: one shared budget for the whole hydrate
const MAX_VERSIONS = 20;

type Requester = ReturnType<typeof api.asUser>;
export type Hydrated = Assembled & { versionsTruncated?: boolean; labels?: string[] };

async function getJson<T>(label: string, p: Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>): Promise<T> {
  const res = await p;
  // asUser: Confluence hides pages the viewer may not read behind 403/404
  if (!res.ok && label.startsWith('Confluence') && (res.status === 403 || res.status === 404)) {
    throw new Error(`${NO_PAGE_ACCESS} (restricted or deleted; HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(`${label} returned HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function fetchAll(issueKey: string, client: Requester, seen: { labels?: string[] }): Promise<Hydrated> {
  const [issue, remotelinks] = await Promise.all([
    getJson<JiraIssue>(
      'Jira issue',
      client.requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,description,comment,labels,reporter,project`,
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
  const pageId = findPageId(remotelinks, issue.fields.description ?? {});
  const labels = issue.fields.labels ?? [];
  seen.labels = labels; // later failures still pick the seed by `seed:<ID>` label (SPEC §3)
  if (!pageId) return { fallbackReason: `no Confluence policy page linked from ${issueKey}`, labels };

  const embeddedComments = issue.fields.comment?.comments ?? [];
  const needsAllComments =
    typeof issue.fields.comment?.total === 'number' &&
    issue.fields.comment.total > embeddedComments.length;

  const [current, versionList, extraComments] = await Promise.all([
    getJson<ConfluencePage>(
      'Confluence page',
      client.requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`),
    ),
    getJson<{ results: { number: number }[]; _links?: { next?: string } }>(
      'Confluence versions',
      client.requestConfluence(route`/wiki/api/v2/pages/${pageId}/versions?limit=${String(MAX_VERSIONS)}`),
    ),
    needsAllComments
      ? getJson<{ comments?: JiraComment[] }>(
          'Jira comments',
          // newest first: if an issue has >100 comments, the oldest ones are dropped, not the latest approvals
          client.requestJira(route`/rest/api/3/issue/${issueKey}/comment?orderBy=-created&maxResults=100`),
        ).catch((e) => {
          if (e instanceof NeedsAuthenticationError) throw e;
          return undefined; // keep the embedded comments rather than lose the whole live check
        })
      : Promise.resolve(undefined),
  ]);
  const older = versionList.results
    .map((v) => v.number)
    .filter((n) => n !== current.version.number)
    .sort((a, b) => b - a)
    .slice(0, MAX_VERSIONS - 1);
  const history = await Promise.all(
    older.map((n) =>
      getJson<ConfluencePage>(
        `Confluence page v${n}`,
        client.requestConfluence(
          route`/wiki/api/v2/pages/${pageId}?version=${String(n)}&body-format=atlas_doc_format`,
        ),
      ),
    ),
  );
  const hydratedIssue: JiraIssue = extraComments
    ? {
        ...issue,
        fields: {
          ...issue.fields,
          comment: { ...issue.fields.comment, comments: extraComments.comments ?? embeddedComments },
        },
      }
    : issue;
  return {
    ...assemble(hydratedIssue, [...history, current]),
    labels,
    versionsTruncated: Boolean(versionList._links?.next),
  };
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
