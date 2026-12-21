import type { Approval, Verdict, VerificationReport } from "@signet/engine";
import type { PrimaryCallout } from "../lib/surface";
import { ReceiptActionBar } from "./ReceiptActionBar";
import { SketchyFrame } from "./SketchyFrame";

interface CompactVerdictViewProps {
  report: VerificationReport;
  approvals: Approval[];
  verdictLabel: string;
  verdictHeadline: string;
  primaryCallout: PrimaryCallout | null;
  isLiveForge: boolean;
  copied: boolean;
  postingReceipt: boolean;
  receiptPosted: boolean;
  receiptError: string | null;
  manualCopyText: string | null;
  onCopyBrief: () => void;
  onPostAuditReceipt: () => void;
  onDismissManualCopy: () => void;
}

/**
 * Compact verdict summary rendered in the narrow `jira:issueContext` sidebar.
 * Intentionally excludes MelangeFold, ScentedCounterfactual, secondary callout stacks,
 * and the technical proof drawer so release checks fit without vertical scrolling.
 */
export function CompactVerdictView({
  report,
  approvals,
  verdictLabel,
  verdictHeadline,
  primaryCallout,
  isLiveForge,
  copied,
  postingReceipt,
  receiptPosted,
  receiptError,
  manualCopyText,
  onCopyBrief,
  onPostAuditReceipt,
  onDismissManualCopy,
}: CompactVerdictViewProps) {
  const verdict: Verdict = report.verdict;
  const isSketchyVerdict = verdict === "stale" || verdict === "unverified";

  return (
    <div className="sg-main-stack sg-compact-main" data-surface="jira:issueContext">
      <section aria-label="Compact verification verdict">
        <SketchyFrame
          enabled={isSketchyVerdict}
          seedKey={report.key}
          tone={verdict === "unverified" ? "unverified" : "stale"}
          className={`sg-verdict sg-verdict-compact sg-vsup-${verdict}`}
        >
          <div className="sg-compact-head">
            <span className="sg-verdict-tag">{verdictLabel}</span>
            <span className="sg-compact-meta">
              {approvals.length === 0
                ? `0 approvals · v${report.stalenessProof.currentVersion}`
                : `${approvals.length} ${approvals.length === 1 ? "approval" : "approvals"} · v${report.stalenessProof.currentVersion}`}
            </span>
          </div>

          <p className="sg-verdict-copy sg-compact-copy">{verdictHeadline}</p>

          {primaryCallout && (
            <div className={`sg-action-callout sg-compact-callout is-${primaryCallout.tone}`}>
              <strong>{primaryCallout.label}:</strong> {primaryCallout.detail}
            </div>
          )}

          <ReceiptActionBar
            layout="compact"
            verdict={verdict}
            isLiveForge={isLiveForge}
            copied={copied}
            postingReceipt={postingReceipt}
            receiptPosted={receiptPosted}
            receiptError={receiptError}
            manualCopyText={manualCopyText}
            onCopyBrief={onCopyBrief}
            onPostAuditReceipt={onPostAuditReceipt}
            onDismissManualCopy={onDismissManualCopy}
          />

          <p className="sg-compact-cue">
            Open the main <strong>SignetGate</strong> issue panel for clause diff, what-if
            simulator, and proof.
          </p>
        </SketchyFrame>
      </section>
    </div>
  );
}
