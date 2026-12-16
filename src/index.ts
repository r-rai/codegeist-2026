import { makeResolver } from '@forge/resolver';
import { NeedsAuthenticationError } from '@forge/api';
import { verify } from './engine/index';
import type { ApprovalRequest, PolicyDoc, Scenario, SeedFile } from './engine/contracts';
import { hydrate } from './adapter/hydrate';
import { formatActionSummary } from './summary';
import rawSeed from '../seed/demo-data.json';

const seed = rawSeed as unknown as SeedFile;
const DEFAULT_SEED_ID = 'FIN-408';

/** SPEC §3 Tier A fallback: `seed:<ID>` label -> same key -> FIN-408, always by id. */
function findSeed(labels: string[] = [], issueKey?: string): Scenario {
  const labelled = labels.find((l) => l.startsWith('seed:'))?.slice(5);
  for (const id of [labelled, issueKey, DEFAULT_SEED_ID]) {
    const match = seed.scenarios.find((s) => s.id === id);
    if (match) return match;
  }
  throw new Error(`seed scenario ${DEFAULT_SEED_ID} missing from seed/demo-data.json`);
}

function view(id: string, narrative: string, request: ApprovalRequest, policy: PolicyDoc) {
  const versions = [...policy.versions].sort((a, b) => a.version - b.version);
  return {
    id,
    narrative,
    title: request.title,
    policyTitle: policy.title,
    payload: request.payload,
    approvals: request.approvals,
    clauses: versions.length > 0 ? versions[versions.length - 1].clauses : [],
  };
}

/** One path for panel and Rovo: hydrate -> verify, else the labelled Recorded Run with its reason. */
async function verifyLiveOrRecorded(requestedKey: string | undefined, consentFallback = false) {
  let h: Awaited<ReturnType<typeof hydrate>>;
  if (!requestedKey) {
    h = { fallbackReason: 'no issue key in context' };
  } else {
    try {
      h = await hydrate(requestedKey);
    } catch (e) {
      if (!(consentFallback && e instanceof NeedsAuthenticationError)) throw e;
      h = { fallbackReason: 'SignetGate needs your one-time permission: open the SignetGate issue panel once and accept its Allow access prompt' };
    }
  }
  if ('request' in h) {
    const report = await verify(h.request, h.policy);
    const scenario = view(
      h.request.key,
      `Live verification of ${h.request.key} against "${h.policy.title}" v${report.stalenessProof.currentVersion}.`,
      h.request,
      h.policy,
    );
    return {
      report,
      scenario,
      requestedKey,
      policyPageUrl: h.policyPageUrl,
      versionsTruncated: h.versionsTruncated,
      input: { request: h.request, policy: h.policy }, // counterfactual slider re-runs verify() in the panel
    };
  }
  const s = findSeed(h.labels, requestedKey);
  const report = await verify(s.request, s.policy, { fallbackUsed: true });
  return {
    report,
    scenario: view(s.id, s.narrative, s.request, s.policy),
    requestedKey,
    fallbackReason: h.fallbackReason,
    input: { request: s.request, policy: s.policy },
  };
}

export const handler = makeResolver({
  verifyIssue: async (req) => {
    const payload = (req.payload ?? {}) as { issueKey?: string };
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    // NeedsAuthenticationError is rethrown so the Forge host can show its consent prompt (first-time-user flow not yet observed: HANDOFF).
    return verifyLiveOrRecorded(payload.issueKey ?? ext.issue?.key);
  },
});

export async function verifyApprovalAction(payload: { issueKey?: string }) {
  const result = await verifyLiveOrRecorded(payload?.issueKey?.trim().toUpperCase(), true);
  return {
    summary: formatActionSummary(
      {
        title: result.scenario.title,
        policyTitle: result.scenario.policyTitle,
        requestedKey: result.requestedKey,
        fallbackReason: result.fallbackReason,
      },
      result.report,
    ),
    report: result.report,
    requestedKey: result.requestedKey,
    fallbackReason: result.fallbackReason,
    policyPageUrl: result.policyPageUrl,
  };
}
