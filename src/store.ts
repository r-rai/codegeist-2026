// Forge KVS index of Confluence policy pageId -> Jira issueKeys (non-sensitive keys only, no payload data).
import { kvs } from '@forge/kvs';
import api, { NeedsAuthenticationError, route } from '@forge/api';
import type { Requester } from './adapter/hydrate';

const MAX_DEPENDENTS = 20;
const PROPERTY_KEY = 'signetgate';
const keyFor = (pageId: string) => `policy-dependents:${pageId}`;

export async function recordPolicyLink(pageId: string, issueKey: string): Promise<void> {
  if (!pageId || !issueKey) return;
  try {
    const existing = ((await kvs.get(keyFor(pageId))) as { issueKeys?: string[] } | undefined)?.issueKeys ?? [];
    const next = [issueKey, ...existing.filter((k) => k !== issueKey)].slice(0, MAX_DEPENDENTS);
    if (!(next.length === existing.length && next[0] === existing[0])) {
      await kvs.set(keyFor(pageId), { issueKeys: next });
    }
    // KVS is per installation, so the Confluence byline can't read the Jira side's index. An indexed
    // issue property (manifest jira:entityProperty) is searchable by JQL from either product.
    const marker = `issue-policy:${issueKey}`;
    if ((await kvs.get(marker)) === pageId) return;
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageId }),
    });
    if (res.ok) await kvs.set(marker, pageId);
  } catch {
    // Non-fatal: offline tests and unprovisioned storage degrade gracefully.
  }
}

export async function getDependentIssues(pageId: string): Promise<string[]> {
  if (!pageId) return [];
  try {
    const rec = (await kvs.get(keyFor(pageId))) as { issueKeys?: string[] } | undefined;
    return Array.isArray(rec?.issueKeys) ? rec.issueKeys : [];
  } catch {
    return [];
  }
}

/** Combine KVS tracked keys with a JQL search on the indexed `signetgate.pageId` issue property. */
export async function findLinkedIssuesForPolicy(
  pageId: string,
  client: Requester,
  limit = 8,
): Promise<string[]> {
  if (!/^\d+$/.test(pageId)) return []; // pageId goes into JQL below
  const fromKvs = await getDependentIssues(pageId);
  let fromJql: string[] = [];
  try {
    const res = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql: `issue.property[${PROPERTY_KEY}].pageId = "${pageId}" ORDER BY updated DESC`,
        maxResults: limit,
        fields: ['key'],
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { issues?: { key?: string }[] };
      fromJql = (data.issues ?? []).map((i) => i.key).filter((k): k is string => Boolean(k));
    }
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) throw e;
  }
  return [...new Set([...fromKvs, ...fromJql])].slice(0, limit);
}
