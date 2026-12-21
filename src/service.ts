// Shared deterministic verification, fallback, and audit-stamp service for panel resolvers and Rovo actions.
import api, { NeedsAuthenticationError, route } from "@forge/api";
import {
  hydrate,
  hydratePolicyPage,
  type PolicyCache,
  type PolicyInspection,
  type Requester,
} from "./adapter/hydrate";
import { mapWithConcurrency } from "./concurrency";
import { withDeadline } from "./deadline";
import type {
  ApprovalRequest,
  PolicyDoc,
  Scenario,
  SeedFile,
  VerificationReport,
} from "./engine/contracts";
import { computePayloadDigest, verify } from "./engine/index";
import { type FallbackKind, formatAuditStampAdf, inferFallbackKind } from "./summary";

export type { FallbackKind };

import rawSeed from "../seed/demo-data.json";
import {
  type AuditReceipt,
  clearPolicyLink,
  loadAuditReceipt,
  recordPolicyLink,
  recordPolicyLinks,
  saveAuditReceipt,
  searchLinkedIssuesForPolicy,
} from "./store";

export { withDeadline } from "./deadline";

const seed = rawSeed as unknown as SeedFile;
const DEFAULT_SEED_ID = "FIN-408";
const POLICY_AUDIT_DEADLINE_MS = 12_000;
const POLICY_AUDIT_ISSUE_LIMIT = 8;
const POLICY_AUDIT_CONCURRENCY = 4;

export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
export const PAGE_ID_RE = /^\d+$/;
export const CONSENT_PROMPT =
  "SignetGate needs your one-time permission: open the SignetGate issue panel once and accept its Allow access prompt";

export { mapWithConcurrency };

/** SPEC §3 Tier A fallback: `seed:<ID>` label -> same key -> FIN-408, always by id. */
export function findSeed(labels: string[] = [], issueKey?: string): Scenario {
  const labelled = labels.find((l) => l.startsWith("seed:"))?.slice(5);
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
  fallbackKind?: FallbackKind;
  policyPageUrl?: string;
  versionsTruncated?: boolean;
  commentsTruncated?: boolean;
  candidateLinkCount?: number;
  policySpaceKey?: string;
  selfOverrideSuppressed?: boolean;
  selfApprovalBlocked?: boolean;
  tamperedApprovers?: string[];
  payloadDigest?: string;
  receiptTampered?: boolean;
  tamperedReceiptDetail?: string;
  orphanedEscalations?: string[];
  input: { request: ApprovalRequest; policy: PolicyDoc };
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface VerifyLiveOptions {
  deferPolicyLink?: boolean;
}

/** One path for panel and Rovo: hydrate -> verify, else the labelled Recorded Run with its reason. */
export async function verifyLiveOrRecorded(
  requestedKey: string | undefined,
  consentFallback = false,
  policyCache?: PolicyCache,
  options?: VerifyLiveOptions,
): Promise<VerifyServiceResult> {
  let h: Awaited<ReturnType<typeof hydrate>>;
  let receiptPromise: Promise<AuditReceipt | null> | null = null;
  if (!requestedKey) {
    h = { fallbackReason: "no issue key in context", fallbackKind: "transient_error" };
  } else {
    // Start receipt lookup concurrently with hydrate; attach catch so background failure never emits unhandled rejection.
    receiptPromise = loadAuditReceipt(requestedKey).catch(() => null);
    try {
      h = policyCache
        ? await hydrate(requestedKey, undefined, policyCache)
        : await hydrate(requestedKey);
    } catch (e) {
      if (!(consentFallback && e instanceof NeedsAuthenticationError)) throw e;
      h = {
        fallbackReason: CONSENT_PROMPT,
        fallbackKind: "consent_required",
      };
    }
  }
  if ("request" in h) {
    const savedReceiptPromise =
      receiptPromise && h.request.key === requestedKey
        ? receiptPromise
        : loadAuditReceipt(h.request.key).catch(() => null);
    const [report, payloadDigest, savedReceipt] = await Promise.all([
      verify(h.request, h.policy),
      computePayloadDigest(h.request.payload, h.request.citedClauseIds, h.request.labels),
      savedReceiptPromise,
      options?.deferPolicyLink
        ? Promise.resolve()
        : recordPolicyLink(h.policy.pageId, h.request.key),
    ]);

    let receiptTampered = false;
    let tamperedReceiptDetail: string | undefined;
    if (savedReceipt && h.issueComments) {
      const target = h.issueComments.find((c) => c.id === savedReceipt.commentId);
      const expectedHeader = `SignetGate Audit Stamp — ${savedReceipt.verdict.toUpperCase()}`;
      const expectedHash = savedReceipt.receiptHash.slice(0, 16);
      const expectedPolicyDigest = savedReceipt.policyDigest.slice(0, 12);
      const expectedPayloadDigest = savedReceipt.payloadDigest.slice(0, 12);
      if (!target) {
        if (!h.commentsTruncated) {
          receiptTampered = true;
          tamperedReceiptDetail = `Audit stamp comment ${savedReceipt.commentId} was deleted or is missing.`;
        }
      } else if (
        !target.text.includes(expectedHeader) ||
        !target.text.includes(expectedHash) ||
        (expectedPolicyDigest && !target.text.includes(expectedPolicyDigest)) ||
        (expectedPayloadDigest && !target.text.includes(expectedPayloadDigest))
      ) {
        receiptTampered = true;
        tamperedReceiptDetail = `Audit stamp comment ${savedReceipt.commentId} no longer matches the app-stored ${savedReceipt.verdict.toUpperCase()} receipt (${expectedHash}).`;
      }
    }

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
      candidateLinkCount: h.candidateLinkCount,
      policySpaceKey: h.policySpaceKey,
      selfOverrideSuppressed: h.selfOverrideSuppressed,
      selfApprovalBlocked: h.selfApprovalBlocked,
      tamperedApprovers: h.tamperedApprovers,
      payloadDigest,
      receiptTampered,
      tamperedReceiptDetail,
      orphanedEscalations: h.orphanedEscalations,
      input: { request: h.request, policy: h.policy },
    };
  }
  if (requestedKey && /^no Confluence policy page linked/i.test(h.fallbackReason ?? "")) {
    await clearPolicyLink(requestedKey);
  }
  const s = findSeed(h.labels, requestedKey);
  const [report, payloadDigest] = await Promise.all([
    verify(s.request, s.policy, { fallbackUsed: true }),
    computePayloadDigest(s.request.payload, s.request.citedClauseIds, s.request.labels),
  ]);
  const fallbackKind = h.fallbackKind ?? inferFallbackKind(h.fallbackReason);
  return {
    report,
    scenario: buildView(s.id, s.narrative, s.request, s.policy),
    requestedKey,
    fallbackReason: h.fallbackReason,
    fallbackKind,
    payloadDigest,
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
  if (!ISSUE_KEY_RE.test(cleanKey)) return { ok: false, error: "Invalid or missing issueKey" };

  const result = await verifyLiveOrRecorded(cleanKey, true);
  if (result.report.fallbackUsed) {
    return {
      ok: false,
      error: `Cannot post an audit stamp on Recorded Run fallback (${result.fallbackReason ?? "no live policy linked"}).`,
    };
  }

  const safeNote = note
    ? note
        .replace(/\p{Cc}+/gu, " ")
        .trim()
        .slice(0, 280)
    : undefined;
  const payloadDigest =
    result.payloadDigest ??
    (await computePayloadDigest(
      result.input.request.payload,
      result.input.request.citedClauseIds,
      result.input.request.labels,
    ));
  const stampedAt = new Date().toISOString();
  const receiptHash = await sha256Hex(
    JSON.stringify({
      issueKey: cleanKey,
      verdict: result.report.verdict,
      policyPageId: result.input.policy.pageId,
      policyVersion: result.report.stalenessProof.currentVersion,
      policyDigest: result.report.stalenessProof.currentDigest,
      payloadDigest,
      stampedAt,
    }),
  );

  const body = formatAuditStampAdf(
    {
      title: result.scenario.title,
      policyTitle: result.scenario.policyTitle,
      requestedKey: cleanKey,
      policyPageUrl: result.policyPageUrl,
      payloadDigest,
      receiptHash,
    },
    result.report,
    safeNote,
  );

  const res = await client.requestJira(route`/rest/api/3/issue/${cleanKey}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) {
    return { ok: false, error: `Jira comment failed with HTTP ${res.status}` };
  }
  const data = (await res.json()) as { id?: string };
  if (data.id) {
    await saveAuditReceipt(cleanKey, {
      issueKey: cleanKey,
      commentId: data.id,
      verdict: result.report.verdict,
      policyPageId: result.input.policy.pageId,
      policyVersion: result.report.stalenessProof.currentVersion,
      policyDigest: result.report.stalenessProof.currentDigest,
      payloadDigest,
      receiptHash,
      stampedAt,
    });
  }
  return {
    ok: true,
    commentId: data.id,
    verdict: result.report.verdict,
  };
}

export interface PolicyBlastRadiusResult {
  inspection: PolicyInspection;
  liveReports: VerifyServiceResult[];
  totalLinkedCount: number;
}

/** Shared Confluence policy inspection + linked Jira blast-radius verification for byline and Rovo. */
export async function auditPolicyBlastRadius(
  pageId: string,
  client: Requester = api.asUser(),
  label = "policy audit",
  policyCache?: PolicyCache,
): Promise<PolicyBlastRadiusResult> {
  return withDeadline(POLICY_AUDIT_DEADLINE_MS, label, async () => {
    const cache: PolicyCache = policyCache ?? new Map();
    const inspection = await hydratePolicyPage(pageId, client, cache);
    if (!inspection.hasPolicyTable) {
      return { inspection, liveReports: [], totalLinkedCount: 0 };
    }

    const { keys, total: totalLinkedCount } = await searchLinkedIssuesForPolicy(
      pageId,
      client,
      POLICY_AUDIT_ISSUE_LIMIT,
    );
    const verifications = await mapWithConcurrency(keys, POLICY_AUDIT_CONCURRENCY, (k) =>
      verifyLiveOrRecorded(k, true, cache, { deferPolicyLink: true }),
    );
    const verifiedLinks = verifications
      .filter((r) => !r.report.fallbackUsed)
      .map((r) => ({ pageId: r.input.policy.pageId, issueKey: r.input.request.key }));
    await recordPolicyLinks(verifiedLinks);
    // only issues verified against this page: loose JQL text matches and re-linked issues are dropped
    const liveReports = verifications.filter(
      (r) => !r.report.fallbackUsed && r.input.policy.pageId === pageId,
    );
    return { inspection, liveReports, totalLinkedCount };
  });
}
