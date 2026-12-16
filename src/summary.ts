// Pure text rendering of a VerificationReport for the Rovo action (tested in tests/smoke/engine.test.ts).
import type { VerificationReport } from './engine/contracts';

/** Fallback reason when the viewer cannot read the linked policy page (Confluence 403/404). */
export const NO_PAGE_ACCESS = "you can't open the linked Confluence policy page";

export interface SummaryContext {
  title: string;
  policyTitle: string;
  requestedKey?: string;
  fallbackReason?: string;
}

export function formatActionSummary(ctx: SummaryContext, report: VerificationReport): string {
  const lines: string[] = [];
  if (report.fallbackUsed) {
    // Line 1 on fallback: never let a recorded seed pass as the requested issue.
    lines.push(
      `Recorded Run of ${report.key} (live data unavailable for ${ctx.requestedKey ?? report.key}: ${ctx.fallbackReason ?? 'no live issue requested'})`,
    );
  }
  lines.push(
    `SignetGate Verdict for ${report.key} (${ctx.title}): ${report.verdict.toUpperCase()}`,
    `Source: ${report.fallbackUsed ? 'Recorded Run' : 'Live Atlassian'} | Policy: ${ctx.policyTitle} (v${report.stalenessProof.currentVersion})`,
  );
  if (report.policyDiffProof.witnesses.length > 0) {
    const wText = report.policyDiffProof.witnesses
      .map(
        (w) =>
          `${w.clauseId} (${w.field} ${w.op} ${String(w.expected)}; actual=${String(w.actual)}; anchor=#${w.anchor}; endorsed=${String(w.endorsed)})`,
      )
      .join('; ');
    lines.push(`Witnesses: ${wText}`);
  }
  const missingCaps = [
    ...report.difcProof.missingPlus.map((t) => `D+:${t}`),
    ...report.difcProof.missingMinus.map((t) => `D-:${t}`),
  ];
  if (missingCaps.length > 0) {
    lines.push(`Missing Capabilities: ${missingCaps.join(', ')}`);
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

/**
 * Link to a clause row on the policy page. Confluence gives table rows no ids and the Section
 * column is not a heading anchor, so a text fragment scrolls to and highlights the clause id.
 * `-` is escaped because text fragments use it as prefix/suffix syntax.
 */
export function clauseLink(policyPageUrl: string, clauseId: string): string {
  return `${policyPageUrl}#:~:text=${encodeURIComponent(clauseId).replace(/-/g, '%2D')}`;
}

/**
 * Bonus 4: copy-paste Escalation & Audit Proof Brief (panel "Copy Escalation Brief", read-only).
 * The action summary plus the Adapton digests and clause jump links.
 */
export function formatEscalationBrief(
  ctx: SummaryContext & { policyPageUrl?: string },
  report: VerificationReport,
): string {
  const s = report.stalenessProof;
  const lines = [
    `SignetGate Escalation & Audit Proof Brief — ${report.key}`,
    formatActionSummary(ctx, report),
    `Adapton digests (SHA-256): approved v${s.approvedVersion} ${s.approvedDigest || 'n/a'} | current v${s.currentVersion} ${s.currentDigest || 'n/a'}`,
    `Honeychecker: ${report.honeyReport.tripped ? `TRIPPED (${report.honeyReport.retiredClauseIds.join(', ')})` : 'clear'}`,
  ];
  if (ctx.policyPageUrl) {
    for (const w of report.policyDiffProof.witnesses) {
      lines.push(`${w.clauseId}: ${clauseLink(ctx.policyPageUrl, w.clauseId)}`);
    }
  }
  if (report.difcProof.eligibleGroups.length > 0) {
    lines.push(`Next step: request endorsement from ${report.difcProof.eligibleGroups.join(', ')}.`);
  }
  return lines.join('\n');
}
