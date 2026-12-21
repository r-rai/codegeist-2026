// Forge KVS index of Confluence policy pageId -> Jira issueKeys plus app-owned tamper-evident audit receipts.

import api, { NeedsAuthenticationError, route } from "@forge/api";
import { kvs } from "@forge/kvs";
import type { Requester } from "./adapter/hydrate";

const MAX_DEPENDENTS = 20;
const PROPERTY_KEY = "signetgate";
const keyFor = (pageId: string) => `policy-dependents:${pageId}`;
const receiptKeyFor = (issueKey: string) => `audit-receipt:${issueKey}`;

export interface AuditReceipt {
  issueKey: string;
  commentId: string;
  verdict: string;
  policyPageId: string;
  policyVersion: number;
  policyDigest: string;
  payloadDigest: string;
  receiptHash: string;
  stampedAt: string;
}

export async function recordPolicyLink(pageId: string, issueKey: string): Promise<void> {
  if (!pageId || !issueKey) return;
  try {
    const existing =
      ((await kvs.get(keyFor(pageId))) as { issueKeys?: string[] } | undefined)?.issueKeys ?? [];
    const next = [issueKey, ...existing.filter((k) => k !== issueKey)].slice(0, MAX_DEPENDENTS);
    if (!(next.length === existing.length && next[0] === existing[0])) {
      await kvs.set(keyFor(pageId), { issueKeys: next });
    }
    // KVS is per installation, so the Confluence byline can't read the Jira side's index. An indexed
    // issue property (manifest jira:entityProperty) is searchable by JQL from either product.
    const marker = `issue-policy:${issueKey}`;
    if ((await kvs.get(marker)) === pageId) return;
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, {
        method: "PUT",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ pageId }),
      });
    if (res.ok) await kvs.set(marker, pageId);
  } catch {
    // Non-fatal: offline tests and unprovisioned storage degrade gracefully.
  }
}

/** Remove stale `signetgate` issue property when a ticket no longer links a Confluence policy page. */
export async function clearPolicyLink(issueKey: string): Promise<void> {
  if (!issueKey) return;
  try {
    const marker = `issue-policy:${issueKey}`;
    const prevPageId = await kvs.get(marker);
    if (!prevPageId) return;
    await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, {
      method: "DELETE",
    });
    await kvs.delete(marker);
  } catch {
    // Non-fatal: best-effort cleanup.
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

/** Combine KVS tracked keys with a JQL search ordered open-first, returning the total matching count. */
export async function searchLinkedIssuesForPolicy(
  pageId: string,
  client: Requester,
  limit = 8,
): Promise<{ keys: string[]; total: number }> {
  if (!/^\d+$/.test(pageId)) return { keys: [], total: 0 }; // pageId goes into JQL below
  const fromKvs = await getDependentIssues(pageId);
  const jql = `issue.property[${PROPERTY_KEY}].pageId = "${pageId}" ORDER BY statusCategory ASC, updated DESC`;
  const countJql = `issue.property[${PROPERTY_KEY}].pageId = "${pageId}"`;
  let fromJql: string[] = [];
  let jqlTotal = 0;
  try {
    const res = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        jql,
        maxResults: limit,
        fields: ["key"],
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        issues?: { key?: string }[];
        total?: number;
        isLast?: boolean;
        nextPageToken?: string;
      };
      fromJql = (data.issues ?? []).map((i) => i.key).filter((k): k is string => Boolean(k));
      if (typeof data.total === "number" && Number.isFinite(data.total)) {
        jqlTotal = data.total;
      } else if (data.isLast === false || data.nextPageToken) {
        try {
          const countRes = await client.requestJira(route`/rest/api/3/search/approximate-count`, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/json" },
            body: JSON.stringify({ jql: countJql }),
          });
          if (countRes.ok) {
            const countData = (await countRes.json()) as { count?: number };
            jqlTotal =
              typeof countData.count === "number" && Number.isFinite(countData.count)
                ? countData.count
                : fromJql.length + 1;
          } else {
            jqlTotal = fromJql.length + 1;
          }
        } catch (ce) {
          if (ce instanceof NeedsAuthenticationError) throw ce;
          jqlTotal = fromJql.length + 1;
        }
      } else {
        jqlTotal = fromJql.length;
      }
    }
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) throw e;
  }
  const merged = [...new Set([...fromKvs, ...fromJql])];
  return {
    keys: merged.slice(0, limit),
    total: Math.max(merged.length, jqlTotal),
  };
}

export async function findLinkedIssuesForPolicy(
  pageId: string,
  client: Requester,
  limit = 8,
): Promise<string[]> {
  return (await searchLinkedIssuesForPolicy(pageId, client, limit)).keys;
}

/** Persist an app-private Forge KVS copy of the latest Audit Stamp for tamper detection. */
export async function saveAuditReceipt(issueKey: string, receipt: AuditReceipt): Promise<void> {
  if (!issueKey) return;
  try {
    await kvs.set(receiptKeyFor(issueKey), receipt);
  } catch (err) {
    // Non-fatal: log so receipt persistence failures are visible without breaking comment posting.
    console.warn(`Failed to save audit receipt in Forge KVS for ${issueKey}:`, err);
  }
}

export async function loadAuditReceipt(issueKey: string): Promise<AuditReceipt | null> {
  if (!issueKey) return null;
  try {
    const data = (await kvs.get(receiptKeyFor(issueKey))) as Partial<AuditReceipt> | undefined;
    if (
      data &&
      typeof data === "object" &&
      typeof data.commentId === "string" &&
      data.commentId.length > 0 &&
      typeof data.receiptHash === "string" &&
      data.receiptHash.length > 0
    ) {
      return data as AuditReceipt;
    }
    return null;
  } catch {
    return null;
  }
}
