import { makeResolver } from '@forge/resolver';
import api, { route } from '@forge/api';
import { verify } from './engine/index';
import type { Scenario, SeedFile } from './engine/contracts';
import rawSeed from '../seed/demo-data.json';

const seed = rawSeed as unknown as SeedFile;
const REST_TIMEOUT_MS = 10_000;

function findScenario(issueKey?: string): Scenario {
  if (issueKey) {
    const match = seed.scenarios.find((s) => s.id === issueKey);
    if (match) return match;
  }
  return seed.scenarios[0];
}

function formatActionSummary(
  scenario: Scenario,
  report: Awaited<ReturnType<typeof verify>>,
): string {
  const lines = [
    `SignetGate Verdict for ${report.key} (${scenario.request.title}): ${report.verdict.toUpperCase()}`,
    `Source: ${report.fallbackUsed ? 'Recorded Run' : 'Live Atlassian'} | Policy: ${scenario.policy.title} (v${report.stalenessProof.currentVersion})`,
  ];
  if (report.policyDiffProof.witnesses.length > 0) {
    const wText = report.policyDiffProof.witnesses
      .map(
        (w) =>
          `${w.clauseId} (${w.field} ${w.op} ${String(w.expected)}; actual=${String(w.actual)}; anchor=#${w.anchor}; endorsed=${String(w.endorsed)})`,
      )
      .join('; ');
    lines.push(`Witnesses: ${wText}`);
  }
  if (report.difcProof.missingPlus.length > 0) {
    lines.push(
      `Missing Capabilities: ${report.difcProof.missingPlus.map((t) => `D+:${t}`).join(', ')}`,
    );
  }
  if (report.difcProof.eligibleGroups.length > 0) {
    lines.push(`Eligible Approver Groups: ${report.difcProof.eligibleGroups.join(', ')}`);
  }
  if (report.honeyReport.tripped) {
    lines.push(`Honeychecker Retired Clauses Cited: ${report.honeyReport.retiredClauseIds.join(', ')}`);
  }
  if (report.stalenessProof.stale) {
    lines.push(
      `Stale Policy: approved on v${report.stalenessProof.approvedVersion}, current is v${report.stalenessProof.currentVersion}`,
    );
  } else if (report.stalenessProof.earlyCutoff) {
    lines.push(
      `Adapton Early-Cutoff: v${report.stalenessProof.approvedVersion} -> v${report.stalenessProof.currentVersion} digest unchanged`,
    );
  }
  return lines.join('\n');
}

async function timedFetchJson<T = unknown>(
  label: string,
  fn: () => Promise<{ status: number; ok: boolean; json: () => Promise<T>; text: () => Promise<string> }>,
): Promise<{ ok: boolean; status: number | null; elapsedMs: number; body?: T; error?: string }> {
  const t0 = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${label} timed out after ${REST_TIMEOUT_MS}ms`)),
        REST_TIMEOUT_MS,
      );
    });
    const res = await Promise.race([fn(), timeoutPromise]);
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const rawText = await res.text();
    let body: T | undefined;
    try {
      body = rawText ? (JSON.parse(rawText) as T) : undefined;
    } catch {
      body = rawText as unknown as T;
    }
    return { ok: res.ok, status: res.status, elapsedMs, body };
  } catch (err) {
    return {
      ok: false,
      status: null,
      elapsedMs: Number((performance.now() - t0).toFixed(1)),
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function matchPageIdFromUrl(url: string): string | null {
  const pathMatch = url.match(/\/pages\/(\d+)/);
  if (pathMatch) return pathMatch[1];
  const queryMatch = url.match(/[?&]pageId=(\d+)/);
  if (queryMatch) return queryMatch[1];
  return null;
}

function extractConfluencePageId(remotelinks: unknown, description: unknown): string | null {
  if (Array.isArray(remotelinks)) {
    for (const link of remotelinks) {
      if (link && typeof link === 'object') {
        const obj = (link as { object?: { url?: string }; globalId?: string }).object;
        const globalId = (link as { globalId?: string }).globalId;
        if (obj?.url) {
          const id = matchPageIdFromUrl(obj.url);
          if (id) return id;
        }
        if (globalId) {
          const id = matchPageIdFromUrl(globalId);
          if (id) return id;
        }
      }
    }
  }
  const stack: unknown[] = [description];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push(item);
      continue;
    }
    const rec = cur as Record<string, unknown>;
    if (typeof rec.url === 'string') {
      const id = matchPageIdFromUrl(rec.url);
      if (id) return id;
    }
    if (typeof rec.href === 'string') {
      const id = matchPageIdFromUrl(rec.href);
      if (id) return id;
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }
  return null;
}

function extractMentionsFromAdf(adf: unknown): Array<{ id: string | null; text: string | null; accessLevel: string | null; userType: string | null }> {
  const mentions: Array<{ id: string | null; text: string | null; accessLevel: string | null; userType: string | null }> = [];
  const stack: unknown[] = [adf];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push(item);
      continue;
    }
    const rec = cur as Record<string, unknown>;
    if (rec.type === 'mention' && rec.attrs && typeof rec.attrs === 'object') {
      const attrs = rec.attrs as Record<string, unknown>;
      mentions.push({
        id: typeof attrs.id === 'string' ? attrs.id : null,
        text: typeof attrs.text === 'string' ? attrs.text : null,
        accessLevel: typeof attrs.accessLevel === 'string' ? attrs.accessLevel : null,
        userType: typeof attrs.userType === 'string' ? attrs.userType : null,
      });
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }
  return mentions;
}

export const handler = makeResolver({
  verifyIssue: async (req) => {
    const payload = (req.payload ?? {}) as { issueKey?: string };
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    const requestedKey = payload.issueKey ?? ext.issue?.key;
    const scenario = findScenario(requestedKey);
    const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
    const versions = [...scenario.policy.versions].sort((a, b) => a.version - b.version);
    const currentClauses = versions.length > 0 ? versions[versions.length - 1].clauses : [];
    return {
      report,
      scenario: {
        id: scenario.id,
        narrative: scenario.narrative,
        title: scenario.request.title,
        policyTitle: scenario.policy.title,
        payload: scenario.request.payload,
        approvals: scenario.request.approvals,
        clauses: currentClauses,
      },
    };
  },

  probeCapabilities: async (req) => {
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    const issueKey = ext.issue?.key;

    // Step 1(a): Call api.asUser() WITHOUT catching NeedsAuthenticationError so it bubbles to @forge/bridge
    const tUserJira0 = performance.now();
    const userJiraRes = await api.asUser().requestJira(
      issueKey
        ? route`/rest/api/3/issue/${issueKey}?fields=summary`
        : route`/rest/api/3/project/search?maxResults=1`,
    );
    const asUserJira = {
      ok: userJiraRes.ok,
      status: userJiraRes.status,
      elapsedMs: Number((performance.now() - tUserJira0).toFixed(1)),
    };

    const tUserConf0 = performance.now();
    const userConfRes = await api.asUser().requestConfluence(route`/wiki/api/v2/pages?limit=1`);
    const asUserConfluence = {
      ok: userConfRes.ok,
      status: userConfRes.status,
      elapsedMs: Number((performance.now() - tUserConf0).toFixed(1)),
    };

    // Step 1(e): Jira issue + remotelink reads (via asUser since asUser succeeded above)
    const jiraIssue = issueKey
      ? await timedFetchJson<Record<string, unknown>>('jiraIssue', () =>
          api.asUser().requestJira(
            route`/rest/api/3/issue/${issueKey}?fields=summary,description,comment,labels,reporter,issuetype`,
          ),
        )
      : { ok: false, status: null, elapsedMs: 0, error: 'No issueKey in extension context' };

    const jiraRemotelinks = issueKey
      ? await timedFetchJson<unknown[]>('jiraRemotelinks', () =>
          api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`),
        )
      : { ok: false, status: null, elapsedMs: 0, error: 'No issueKey in extension context' };

    const jiraDescription =
      jiraIssue.body && typeof jiraIssue.body === 'object'
        ? (jiraIssue.body.fields as { description?: unknown } | undefined)?.description
        : undefined;
    const pageId = extractConfluencePageId(jiraRemotelinks.body, jiraDescription);

    let confluencePageCurrent: Record<string, unknown> | null = null;
    let confluencePageVersions: Record<string, unknown> | null = null;
    let confluencePageV1: Record<string, unknown> | null = null;
    let confluenceSpaceById: Record<string, unknown> | null = null;
    let confluenceContentExpandSpace: Record<string, unknown> | null = null;
    let mentions: Array<{ id: string | null; text: string | null; accessLevel: string | null; userType: string | null }> = [];
    let hasSpaceKeyOnPage = false;
    let spaceId: string | null = null;

    if (pageId) {
      // Step 1(b): Page ADF + mention nodes
      const pageRes = await timedFetchJson<Record<string, unknown>>('confluencePageCurrent', () =>
        api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`),
      );
      confluencePageCurrent = pageRes;
      if (pageRes.body && typeof pageRes.body === 'object') {
        hasSpaceKeyOnPage = 'spaceKey' in pageRes.body;
        spaceId = typeof pageRes.body.spaceId === 'string' ? pageRes.body.spaceId : null;
        const adfRaw = (pageRes.body.body as { atlas_doc_format?: { value?: string | unknown } } | undefined)
          ?.atlas_doc_format?.value;
        if (typeof adfRaw === 'string') {
          try {
            mentions = extractMentionsFromAdf(JSON.parse(adfRaw));
          } catch {
            mentions = [];
          }
        } else if (adfRaw && typeof adfRaw === 'object') {
          mentions = extractMentionsFromAdf(adfRaw);
        }
      }

      // Step 1(c): Version endpoints
      confluencePageVersions = await timedFetchJson<Record<string, unknown>>('confluencePageVersions', () =>
        api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/versions`),
      );
      confluencePageV1 = await timedFetchJson<Record<string, unknown>>('confluencePageV1', () =>
        api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}?version=1&body-format=atlas_doc_format`),
      );

      // Step 1(d): Space key lookups
      if (spaceId) {
        const resolvedSpaceId = spaceId;
        confluenceSpaceById = await timedFetchJson<Record<string, unknown>>('confluenceSpaceById', () =>
          api.asUser().requestConfluence(route`/wiki/api/v2/spaces/${resolvedSpaceId}`),
        );
      }
      confluenceContentExpandSpace = await timedFetchJson<Record<string, unknown>>(
        'confluenceContentExpandSpace',
        () => api.asUser().requestConfluence(route`/wiki/rest/api/content/${pageId}?expand=space`),
      );
    }

    const summaryPayload = {
      probedAt: new Date().toISOString(),
      authMode: 'asUser',
      issueKey: issueKey ?? null,
      pageId,
      asUserJira,
      asUserConfluence,
      jiraIssueStatus: jiraIssue.status,
      jiraIssueElapsedMs: jiraIssue.elapsedMs,
      jiraRemotelinksStatus: jiraRemotelinks.status,
      jiraRemotelinksElapsedMs: jiraRemotelinks.elapsedMs,
      hasSpaceKeyOnPage,
      spaceId,
      mentions,
      confluencePageCurrentStatus: confluencePageCurrent?.status ?? null,
      confluencePageCurrentElapsedMs: confluencePageCurrent?.elapsedMs ?? null,
      confluencePageVersionsStatus: confluencePageVersions?.status ?? null,
      confluencePageVersionsElapsedMs: confluencePageVersions?.elapsedMs ?? null,
      confluencePageV1Status: confluencePageV1?.status ?? null,
      confluencePageV1ElapsedMs: confluencePageV1?.elapsedMs ?? null,
      confluenceSpaceByIdStatus: confluenceSpaceById?.status ?? null,
      confluenceContentExpandSpaceStatus: confluenceContentExpandSpace?.status ?? null,
    };

    console.log('CP2_PROBE_SUMMARY ' + JSON.stringify(summaryPayload));
    if (jiraIssue.body) console.log('CP2_ADF_JIRA_ISSUE ' + JSON.stringify(jiraIssue.body));
    if (jiraRemotelinks.body) console.log('CP2_ADF_JIRA_REMOTELINKS ' + JSON.stringify(jiraRemotelinks.body));
    if (confluencePageCurrent && 'body' in confluencePageCurrent) {
      console.log('CP2_ADF_CONF_CURRENT ' + JSON.stringify(confluencePageCurrent.body));
    }
    if (confluencePageVersions && 'body' in confluencePageVersions) {
      console.log('CP2_ADF_CONF_VERSIONS ' + JSON.stringify(confluencePageVersions.body));
    }
    if (confluencePageV1 && 'body' in confluencePageV1) {
      console.log('CP2_ADF_CONF_V1 ' + JSON.stringify(confluencePageV1.body));
    }

    return {
      ...summaryPayload,
      raw: {
        jiraIssue: jiraIssue.body ?? null,
        jiraRemotelinks: jiraRemotelinks.body ?? null,
        confluencePageCurrent: (confluencePageCurrent as { body?: unknown } | null)?.body ?? null,
        confluencePageVersions: (confluencePageVersions as { body?: unknown } | null)?.body ?? null,
        confluencePageV1: (confluencePageV1 as { body?: unknown } | null)?.body ?? null,
        confluenceSpaceById: (confluenceSpaceById as { body?: unknown } | null)?.body ?? null,
        confluenceContentExpandSpace: (confluenceContentExpandSpace as { body?: unknown } | null)?.body ?? null,
      },
    };
  },
});

export async function verifyApprovalAction(payload: { issueKey?: string }) {
  const requestedKey = payload?.issueKey;
  const isSeedKey = seed.scenarios.some((s) => s.id === requestedKey);
  if (requestedKey && !isSeedKey) {
    // Step 1(a) Rovo asUser probe: let NeedsAuthenticationError bubble without catching
    const t0 = performance.now();
    const res = await api.asUser().requestJira(
      route`/rest/api/3/issue/${requestedKey}?fields=summary`,
    );
    const elapsedMs = Number((performance.now() - t0).toFixed(1));
    const data = (await res.json()) as { key?: string; fields?: { summary?: string } };
    const scenario = findScenario(requestedKey);
    const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
    return {
      summary: `CP2 Step 1 Rovo asUser probe for ${requestedKey}: status=${res.status} ok=${res.ok} elapsedMs=${elapsedMs} summary="${data.fields?.summary ?? ''}"`,
      asUserProbe: {
        ok: res.ok,
        status: res.status,
        elapsedMs,
        key: data.key ?? requestedKey,
        summary: data.fields?.summary ?? null,
      },
      report,
    };
  }
  const scenario = findScenario(requestedKey);
  const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
  return {
    summary: formatActionSummary(scenario, report),
    report,
  };
}
