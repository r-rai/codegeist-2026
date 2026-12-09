// Pure text rendering of a VerificationReport for the Rovo action (tested in tests/smoke/engine.test.ts).
import type { VerificationReport } from './engine/contracts';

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
  if (report.difcProof.missingPlus.length > 0) {
    lines.push(`Missing Capabilities: ${report.difcProof.missingPlus.map((t) => `D+:${t}`).join(', ')}`);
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
