// Shared deterministic verification, fallback, and audit-stamp service for panel resolvers and Rovo actions.
import api, { NeedsAuthenticationError, route } from '@forge/api';
import { verify } from './engine/index';
import type { ApprovalRequest, PolicyDoc, Scenario, SeedFile, VerificationReport } from './engine/contracts';
import { hydrate, type Requester } from './adapter/hydrate';
import { formatAuditStampAdf } from './summary';
import { recordPolicyLink } from './store';
import rawSeed from '../seed/demo-data.json';

const seed = rawSeed as unknown as SeedFile;
const DEFAULT_SEED_ID = 'FIN-408';

/** SPEC §3 Tier A fallback: `seed:<ID>` label -> same key -> FIN-408, always by id. */
export function findSeed(labels: string[] = [], issueKey?: string): Scenario {
  const labelled = labels.find((l) => l.startsWith('seed:'))?.slice(5);
  for (const id of [labelled, issueKey, DEFAULT_SEED_ID]) {
    const match = seed.scenarios.find((s) => s.id === id);
    if (match) return match;
  }
  throw new Error(`seed scenario ${DEFAULT_SEED_ID} missing from seed/demo-data.json`);
}

function buildView(id: string, narrative: string, request: ApprovalRequest, policy: PolicyDoc) {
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

export interface VerifyServiceResult {
  report: VerificationReport;
  scenario: ReturnType<typeof buildView>;
  requestedKey?: string;
  fallbackReason?: string;
  policyPageUrl?: string;
  versionsTruncated?: boolean;
  commentsTruncated?: boolean;
  selfOverrideSuppressed?: boolean;
  orphanedEscalations?: string[];
  input: { request: ApprovalRequest; policy: PolicyDoc };
}

/** One path for panel and Rovo: hydrate -> verify, else the labelled Recorded Run with its reason. */
export async function verifyLiveOrRecorded(
  requestedKey: string | undefined,
  consentFallback = false,
): Promise<VerifyServiceResult> {
  let h: Awaited<ReturnType<typeof hydrate>>;
  if (!requestedKey) {
    h = { fallbackReason: 'no issue key in context' };
  } else {
    try {
      h = await hydrate(requestedKey);
    } catch (e) {
      if (!(consentFallback && e instanceof NeedsAuthenticationError)) throw e;
      h = {
        fallbackReason:
          'SignetGate needs your one-time permission: open the SignetGate issue panel once and accept its Allow access prompt',
      };
    }
  }
  if ('request' in h) {
    const report = await verify(h.request, h.policy);
    await recordPolicyLink(h.policy.pageId, h.request.key);
    const scenario = buildView(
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
      commentsTruncated: h.commentsTruncated,
      selfOverrideSuppressed: h.selfOverrideSuppressed,
      orphanedEscalations: h.orphanedEscalations,
      input: { request: h.request, policy: h.policy },
    };
  }
  const s = findSeed(h.labels, requestedKey);
  const report = await verify(s.request, s.policy, { fallbackUsed: true });
  return {
    report,
    scenario: buildView(s.id, s.narrative, s.request, s.policy),
    requestedKey,
    fallbackReason: h.fallbackReason,
    input: { request: s.request, policy: s.policy },
  };
}

/** Post a deterministic SignetGate Audit Stamp comment onto a live Jira issue. */
export async function postAuditComment(
  issueKey: string,
  note?: string,
  client: Requester = api.asUser(),
): Promise<{ ok: boolean; commentId?: string; verdict?: string; error?: string }> {
  const cleanKey = issueKey.trim().toUpperCase();
  if (!cleanKey) return { ok: false, error: 'Missing issueKey' };

  const result = await verifyLiveOrRecorded(cleanKey, true);
  if (result.report.fallbackUsed) {
    return {
      ok: false,
      error: `Cannot post an audit stamp on Recorded Run fallback (${result.fallbackReason ?? 'no live policy linked'}).`,
    };
  }

  const body = formatAuditStampAdf(
    {
      title: result.scenario.title,
      policyTitle: result.scenario.policyTitle,
      requestedKey: cleanKey,
      policyPageUrl: result.policyPageUrl,
    },
    result.report,
    note,
  );

  const res = await client.requestJira(route`/rest/api/3/issue/${cleanKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) {
    return { ok: false, error: `Jira comment failed with HTTP ${res.status}` };
  }
  const data = (await res.json()) as { id?: string };
  return {
    ok: true,
    commentId: data.id,
    verdict: result.report.verdict,
  };
}
