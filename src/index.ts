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

async function timedFetch(
  label: string,
  fn: () => Promise<{ status: number; ok: boolean }>,
): Promise<{ ok: boolean; status: number | null; elapsedMs: number; error?: string }> {
  const t0 = performance.now();
  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${REST_TIMEOUT_MS}ms`)), REST_TIMEOUT_MS),
    );
    const res = await Promise.race([fn(), timeoutPromise]);
    return {
      ok: res.ok,
      status: res.status,
      elapsedMs: Number((performance.now() - t0).toFixed(1)),
    };
  } catch (err) {
    return {
      ok: false,
      status: null,
      elapsedMs: Number((performance.now() - t0).toFixed(1)),
      error: err instanceof Error ? err.message : String(err),
    };
  }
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
    const [jiraMyself, jiraIssue, confluenceSpaces, confluencePages] = await Promise.all([
      timedFetch('jiraMyself', () => api.asApp().requestJira(route`/rest/api/3/myself`)),
      timedFetch('jiraIssue', () =>
        issueKey
          ? api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`)
          : api.asApp().requestJira(route`/rest/api/3/project/search?maxResults=1`),
      ),
      timedFetch('confluenceSpaces', () =>
        api.asApp().requestConfluence(route`/wiki/api/v2/spaces?limit=1`),
      ),
      timedFetch('confluencePages', () =>
        api.asApp().requestConfluence(route`/wiki/api/v2/pages?limit=1`),
      ),
    ]);
    return {
      probedAt: new Date().toISOString(),
      authMode: 'asApp',
      issueKey: issueKey ?? null,
      jiraMyself,
      jiraIssue,
      confluenceSpaces,
      confluencePages,
    };
  },
});

export async function verifyApprovalAction(payload: { issueKey?: string }) {
  const scenario = findScenario(payload?.issueKey);
  const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
  return {
    summary: formatActionSummary(scenario, report),
    report,
  };
}
