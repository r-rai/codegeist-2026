// Pure text & ADF rendering of a VerificationReport for Rovo actions, clipboard brief, and Jira audit stamps.
import type { Scalar, VerificationReport } from "./engine/contracts";
import {
  formatCapabilityLabel,
  formatFieldLabel,
  formatGroupDisplay,
  formatOperatorPhrase,
  formatScalar,
} from "./presentation";

export {
  formatCapabilityLabel,
  formatFieldLabel,
  formatGroupDisplay,
  formatOperatorPhrase,
  formatScalar,
};

/** Fallback reason when the viewer cannot read the linked policy page (Confluence 403/404). */
export const NO_PAGE_ACCESS = "you can't open the linked Confluence policy page";

export type FallbackKind = "unlinked_policy" | "no_access" | "consent_required" | "transient_error";

/** Classify an untyped fallback reason string into a typed FallbackKind. */
export function inferFallbackKind(reason?: string): FallbackKind {
  if (!reason) return "transient_error";
  if (/authenticat|consent|allow access|NEEDS_AUTHENTICATION/i.test(reason)) {
    return "consent_required";
  }
  if (reason.startsWith(NO_PAGE_ACCESS)) {
    return "no_access";
  }
  if (
    /^no Confluence policy page linked|^no linked Confluence policy|^no policy\b|^no linked policy|^policy page has no "Clause/i.test(
      reason,
    )
  ) {
    return "unlinked_policy";
  }
  return "transient_error";
}

export interface SummaryContext {
  title: string;
  policyTitle: string;
  requestedKey?: string;
  fallbackReason?: string;
  payloadDigest?: string;
  receiptHash?: string;
  tamperedApprovers?: string[];
  selfApprovalBlocked?: boolean;
  receiptTampered?: boolean;
}

export function fmtValue(field: string, value: Scalar | null): string {
  return formatScalar(field, value);
}

function cleanSingleLine(s: string, maxLen = 160): string {
  const flat = s
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > maxLen ? `${flat.slice(0, maxLen - 1)}…` : flat;
}

export function formatActionSummary(ctx: SummaryContext, report: VerificationReport): string {
  const lines: string[] = [];
  if (report.fallbackUsed) {
    // Line 1 on fallback: never let a recorded seed pass as the requested issue.
    lines.push(
      `Recorded Run of ${report.key} (live data unavailable for ${ctx.requestedKey ?? report.key}: ${cleanSingleLine(ctx.fallbackReason ?? "no live issue requested")})`,
    );
  }
  lines.push(
    `SignetGate Verdict for ${report.key} (${cleanSingleLine(ctx.title)}): ${report.verdict.toUpperCase()}`,
    `Source: ${report.fallbackUsed ? "Recorded Run" : "Live Atlassian"} | Policy: ${cleanSingleLine(ctx.policyTitle)} (v${report.stalenessProof.currentVersion})`,
  );
  if (report.policyDiffProof.witnesses.length > 0) {
    const wText = report.policyDiffProof.witnesses
      .map(
        (w) =>
          `${w.clauseId} (${formatFieldLabel(w.field)} is ${formatScalar(w.field, w.actual)}, requires ${formatOperatorPhrase(w.op)} ${formatScalar(w.field, w.expected)}; ${w.endorsed ? "override signed" : "override required"})`,
      )
      .join("; ");
    lines.push(`Rule checks failed: ${wText}`);
  }
  if (report.difcProof.missingPlus.length > 0) {
    lines.push(
      `Missing Override Approvals: ${report.difcProof.missingPlus.map(formatCapabilityLabel).join(", ")}`,
    );
  }
  if (report.difcProof.unassignedPlus?.length) {
    lines.push(
      `Policy discrepancy: no override approver set on the policy for ${report.difcProof.unassignedPlus.map(formatCapabilityLabel).join(", ")}`,
    );
  }
  if (report.difcProof.missingMinus.length > 0) {
    lines.push(
      `Missing Data-Access Clearances: ${report.difcProof.missingMinus.map(formatCapabilityLabel).join(", ")}`,
    );
  }
  if (report.difcProof.eligibleGroups.length > 0) {
    lines.push(
      `Eligible Approver Groups: ${report.difcProof.eligibleGroups.map(formatGroupDisplay).join(", ")}`,
    );
  }
  if (report.honeyReport.tripped) {
    lines.push(`Retired Policy Rules Cited: ${report.honeyReport.retiredClauseIds.join(", ")}`);
  }
  if (report.stalenessProof.stale) {
    const fromVer =
      report.stalenessProof.approvedVersion > 0
        ? `approved on v${report.stalenessProof.approvedVersion}`
        : "approved before loaded policy history";
    lines.push(`Stale Policy: ${fromVer}, current is v${report.stalenessProof.currentVersion}`);
  } else if (report.stalenessProof.earlyCutoff) {
    lines.push(
      `Policy Text Edit Only: v${report.stalenessProof.approvedVersion} -> v${report.stalenessProof.currentVersion} (rules unchanged, approval stays valid)`,
    );
  }
  if (report.quorumProof && !report.quorumProof.ok) {
    lines.push(
      `Quorum Unmet: ${report.quorumProof.satisfied}/${report.quorumProof.required} independent approvers`,
    );
  }
  if (ctx.selfApprovalBlocked) {
    lines.push("Maker-Checker: ticket reporter self-approval was rejected");
  }
  if (ctx.tamperedApprovers && ctx.tamperedApprovers.length > 0) {
    lines.push(
      `Post-Approval Edit Detected: invalidated approval(s) from ${ctx.tamperedApprovers.join(", ")}`,
    );
  }
  if (ctx.receiptTampered) {
    lines.push(
      "Audit Stamp Tamper Detected: Jira stamp comment no longer matches app-stored receipt",
    );
  }
  return lines.join("\n");
}

/**
 * Link to a clause row on the policy page. Confluence gives table rows no ids and the Section
 * column is not a heading anchor, so a text fragment scrolls to and highlights the clause id.
 * `-` is escaped because text fragments use it as prefix/suffix syntax.
 */
export function clauseLink(policyPageUrl: string, clauseId: string): string {
  return `${policyPageUrl}#:~:text=${encodeURIComponent(clauseId).replace(/-/g, "%2D")}`;
}

/**
 * Executive-ready escalation memo for Slack, email, or Jira comments (no internal compiler jargon).
 */
export function formatEscalationBrief(
  ctx: SummaryContext & { policyPageUrl?: string },
  report: VerificationReport,
): string {
  const s = report.stalenessProof;
  const sourceLabel = report.fallbackUsed ? "Recorded Run" : "Live Atlassian";
  const lines = [
    `SignetGate Escalation — ${report.key}: ${ctx.title} (${report.verdict.toUpperCase()})`,
    `Policy: ${ctx.policyTitle} (v${s.currentVersion}) · Source: ${sourceLabel}`,
  ];
  if (report.policyDiffProof.witnesses.length > 0) {
    for (const w of report.policyDiffProof.witnesses) {
      const link = ctx.policyPageUrl ? ` (${clauseLink(ctx.policyPageUrl, w.clauseId)})` : "";
      lines.push(
        `- Rule broken (${w.clauseId}): ${formatFieldLabel(w.field)} is ${formatScalar(w.field, w.actual)} (policy requires ${formatOperatorPhrase(w.op)} ${formatScalar(w.field, w.expected)})${link}`,
      );
    }
  }
  if (report.honeyReport.tripped) {
    lines.push(`- Retired policy rule cited: ${report.honeyReport.retiredClauseIds.join(", ")}`);
  }
  if (s.stale) {
    const signedLabel =
      s.approvedVersion > 0 ? `Policy v${s.approvedVersion}` : "an earlier policy version";
    lines.push(
      `- Why sign-off is stale: approved on ${signedLabel}; policy rules changed in v${s.currentVersion}.`,
    );
  }
  if (report.difcProof.unassignedPlus?.length) {
    lines.push(
      `Next step: the policy owner must name an override approver for ${report.difcProof.unassignedPlus.map(formatCapabilityLabel).join(", ")} (no override approver set on the policy).`,
    );
  }
  if (report.difcProof.eligibleGroups.length > 0) {
    lines.push(
      `Next step: request override sign-off from ${report.difcProof.eligibleGroups.map(formatGroupDisplay).join(", ")}.`,
    );
  }
  lines.push(
    s.approvedVersion > 0
      ? `Policy version: approved on v${s.approvedVersion}, verified against v${s.currentVersion}.`
      : `Policy version: verified against v${s.currentVersion}.`,
  );
  return lines.join("\n");
}

/** Structured Jira ADF comment body for deterministic Rovo / panel audit stamps. */
export function formatAuditStampAdf(
  ctx: SummaryContext & { policyPageUrl?: string },
  report: VerificationReport,
  note?: string,
) {
  const s = report.stalenessProof;
  const bullets: string[] = [];
  for (const w of report.policyDiffProof.witnesses) {
    bullets.push(
      `${w.clauseId}: ${formatFieldLabel(w.field)} is ${formatScalar(w.field, w.actual)} (policy requires ${formatOperatorPhrase(w.op)} ${formatScalar(w.field, w.expected)}; ${w.endorsed ? "override signed" : "needs override"})`,
    );
  }
  if (report.honeyReport.tripped) {
    bullets.push(`Retired rule cited: ${report.honeyReport.retiredClauseIds.join(", ")}`);
  }
  if (s.stale) {
    bullets.push(
      s.approvedVersion > 0
        ? `Stale sign-off: approved on Policy v${s.approvedVersion}, current Policy v${s.currentVersion}`
        : `Stale sign-off: approved before loaded policy history, current Policy v${s.currentVersion}`,
    );
  } else if (s.earlyCutoff) {
    bullets.push(
      `Text edit only: Policy v${s.approvedVersion} -> v${s.currentVersion} (rules unchanged)`,
    );
  }
  if (report.difcProof.unassignedPlus?.length) {
    bullets.push(
      `No override approver set on the policy for: ${report.difcProof.unassignedPlus.map(formatCapabilityLabel).join(", ")}`,
    );
  }
  if (report.difcProof.eligibleGroups.length > 0) {
    bullets.push(
      `Override sign-off required from: ${report.difcProof.eligibleGroups.map(formatGroupDisplay).join(", ")}`,
    );
  }
  if (note && note.trim()) {
    bullets.push(`Note: ${note.trim()}`);
  }

  const content: Record<string, unknown>[] = [
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: `SignetGate Audit Stamp — ${report.verdict.toUpperCase()}`,
          marks: [{ type: "strong" }],
        },
        { type: "text", text: ` · ${ctx.policyTitle} (v${s.currentVersion})` },
      ],
    },
  ];
  if (bullets.length > 0) {
    content.push({
      type: "bulletList",
      content: bullets.map((b) => ({
        type: "listItem",
        content: [{ type: "paragraph", content: [{ type: "text", text: b }] }],
      })),
    });
  }
  const proofParts = [
    `Verification codes: Policy ${s.currentDigest.slice(0, 12) || "n/a"} (v${s.currentVersion})`,
    ctx.payloadDigest ? `Ticket ${ctx.payloadDigest.slice(0, 12)}` : null,
    ctx.receiptHash ? `Receipt ${ctx.receiptHash.slice(0, 16)}` : null,
    "Re-verify after policy or ticket edits",
  ].filter(Boolean);
  const proofNodes: Record<string, unknown>[] = [
    {
      type: "text",
      text: proofParts.join(" · "),
    },
  ];
  if (ctx.policyPageUrl && /^https:\/\//i.test(ctx.policyPageUrl)) {
    proofNodes.push({ type: "text", text: " · " });
    proofNodes.push({
      type: "text",
      text: "View policy",
      marks: [{ type: "link", attrs: { href: ctx.policyPageUrl } }],
    });
  }
  content.push({ type: "paragraph", content: proofNodes });

  return {
    type: "doc",
    version: 1,
    content,
  };
}
