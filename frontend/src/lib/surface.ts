import type { VerificationReport } from "../../../src/engine/contracts";
import {
  type FallbackKind,
  fmtValue,
  formatCapabilityLabel,
  formatFieldLabel,
  formatGroupDisplay,
  formatOperatorPhrase,
  inferFallbackKind,
} from "../../../src/summary";

export type JiraSurface = "issue-context" | "issue-panel";

export interface ForgeContextLike {
  moduleKey?: string;
  extension?: {
    type?: string;
    issue?: { key?: string };
    content?: { id?: string };
  };
}

export interface LiveClientError {
  kind: "transient_error" | "consent_required";
  reason: string;
}

export interface PrimaryCallout {
  tone: "blocked" | "stale" | "verified";
  label: string;
  detail: string;
}

export interface CalloutContext {
  report: VerificationReport;
  receiptTampered?: boolean;
  tamperedReceiptDetail?: string;
  tamperedApprovers?: string[];
  selfApprovalBlocked?: boolean;
  selfOverrideSuppressed?: boolean;
}

/**
 * Detect whether Forge mounted SignetGate in the narrow jira:issueContext sidebar
 * (`signet-context`) or the wide jira:issuePanel (`signet-panel`).
 */
export function detectJiraSurface(ctx: ForgeContextLike | null | undefined): JiraSurface {
  const extType = ctx?.extension?.type?.trim();
  const moduleKey = ctx?.moduleKey?.trim();
  if (extType === "jira:issueContext" || moduleKey === "signet-context") {
    return "issue-context";
  }
  if (extType === "jira:issuePanel" || moduleKey === "signet-panel") {
    return "issue-panel";
  }
  return "issue-panel";
}

/**
 * Classify client-side view.getContext() timeouts and bridge.invoke() failures
 * as either `consent_required` or `transient_error`.
 */
export function classifyClientError(err: unknown): LiveClientError {
  const rec =
    err && typeof err === "object" ? (err as { name?: unknown; message?: unknown }) : null;
  const rawName = typeof rec?.name === "string" ? rec.name : "";
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof rec?.message === "string"
        ? rec.message
        : String(err);
  const combined = `${rawName} ${rawMsg}`.trim();
  if (/authenticat|consent|allow access|NEEDS_AUTHENTICATION/i.test(combined)) {
    return {
      kind: "consent_required",
      reason:
        "SignetGate needs your one-time permission to read Jira and Confluence as you: reload the issue and accept the Allow access prompt if Jira shows one, then click Refresh",
    };
  }
  return {
    kind: "transient_error",
    reason: rawMsg || "Live verification temporarily unavailable",
  };
}

/**
 * Resolve the effective FallbackKind for Forge mode from either a client-side error
 * or a backend fallback payload.
 */
export function resolveEffectiveFallbackKind(
  mode: "detecting" | "forge" | "confluence" | "demo",
  liveError: LiveClientError | null,
  payload: {
    report?: { fallbackUsed?: boolean };
    fallbackKind?: FallbackKind;
    fallbackReason?: string;
  } | null,
): FallbackKind | null {
  if (mode !== "forge") return null;
  if (liveError) return liveError.kind;
  if (payload?.report?.fallbackUsed) {
    return payload.fallbackKind ?? inferFallbackKind(payload.fallbackReason);
  }
  return null;
}

/**
 * Select the single highest-priority blocker or approver callout for the compact
 * jira:issueContext sidebar so users see what to do without vertical scrolling.
 */
export function pickPrimaryCallout(ctx: CalloutContext): PrimaryCallout | null {
  const { report } = ctx;
  const { verdict } = report;

  if (ctx.receiptTampered) {
    return {
      tone: "blocked",
      label: "Audit stamp tamper detected",
      detail:
        ctx.tamperedReceiptDetail ||
        "The Jira Audit Stamp comment no longer matches the app-stored receipt.",
    };
  }

  if (ctx.tamperedApprovers && ctx.tamperedApprovers.length > 0) {
    return {
      tone: "blocked",
      label: "Post-approval ticket edit",
      detail: `Sign-off by ${ctx.tamperedApprovers.join(", ")} predates a ticket edit; re-approval required.`,
    };
  }

  if (report.honeyReport.tripped) {
    return {
      tone: "blocked",
      label: "Retired rule cited",
      detail: `${report.honeyReport.retiredClauseIds.join(", ")} superseded in policy v${report.stalenessProof.currentVersion}.`,
    };
  }

  if (report.difcProof.unassignedPlus?.length) {
    return {
      tone: verdict === "blocked" ? "blocked" : "stale",
      label: "Policy discrepancy",
      detail: `No override approver set on the policy for ${report.difcProof.unassignedPlus.map(formatCapabilityLabel).join(", ")}`,
    };
  }

  if (
    (verdict === "blocked" || verdict === "unverified") &&
    report.difcProof.eligibleGroups.length > 0
  ) {
    return {
      tone: verdict === "blocked" ? "blocked" : "stale",
      label: "Who can approve",
      detail: report.difcProof.eligibleGroups.map(formatGroupDisplay).join(", "),
    };
  }

  const firstUnendorsed = report.policyDiffProof.witnesses.find((w) => !w.endorsed);
  if (firstUnendorsed) {
    return {
      tone: "blocked",
      label: `Rule broken (${firstUnendorsed.clauseId})`,
      detail: `${formatFieldLabel(firstUnendorsed.field)} is ${fmtValue(firstUnendorsed.field, firstUnendorsed.actual)} (requires ${formatOperatorPhrase(firstUnendorsed.op)} ${fmtValue(firstUnendorsed.field, firstUnendorsed.expected)}).`,
    };
  }

  if (report.quorumProof && !report.quorumProof.ok) {
    return {
      tone: "blocked",
      label: "Dual-control quorum unmet",
      detail: `${report.quorumProof.satisfied} of ${report.quorumProof.required} independent approvers have signed.`,
    };
  }

  if (ctx.selfApprovalBlocked) {
    return {
      tone: "stale",
      label: "Maker-Checker required",
      detail:
        "The ticket reporter cannot approve their own request — another authorized approver must sign.",
    };
  }

  if (report.stalenessProof.stale) {
    return {
      tone: "stale",
      label: "Policy rules changed",
      detail:
        report.stalenessProof.approvedVersion > 0
          ? `Approved on v${report.stalenessProof.approvedVersion} → current v${report.stalenessProof.currentVersion}.`
          : `Approved before loaded history → current v${report.stalenessProof.currentVersion}.`,
    };
  }

  if (report.stalenessProof.earlyCutoff) {
    return {
      tone: "verified",
      label: "Typo-safe re-check",
      detail: `Policy v${report.stalenessProof.approvedVersion} → v${report.stalenessProof.currentVersion} prose edit only; approval holds.`,
    };
  }

  return null;
}
