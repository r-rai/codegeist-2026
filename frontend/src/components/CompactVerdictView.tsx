import type { Approval, Verdict, VerificationReport } from "@signet/engine";
import type { PrimaryCallout } from "../lib/surface";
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
  onCopyBrief: () => void;
  onPostAuditReceipt: () => void;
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
  onCopyBrief,
  onPostAuditReceipt,
}: CompactVerdictViewProps) {
  const verdict: Verdict = report.verdict;
  const isSketchyVerdict = verdict === "stale" || verdict === "unverified";
  const showCopyBrief = verdict === "blocked" || verdict === "stale";
  const showPostReceipt = !showCopyBrief && isLiveForge;

  return (
    <main className="sg-main sg-compact-main" data-surface="jira:issueContext">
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

          {(showCopyBrief || showPostReceipt) && (
            <div className="sg-verdict-actions sg-compact-actions">
              {showCopyBrief ? (
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-compact-primary-btn"
                  onClick={onCopyBrief}
                >
                  {copied ? "Copied to clipboard" : "Copy escalation brief"}
                </button>
              ) : (
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-compact-primary-btn"
                  disabled={postingReceipt}
                  onClick={onPostAuditReceipt}
                >
                  {postingReceipt
                    ? "Posting receipt…"
                    : receiptPosted
                      ? "Audit receipt posted"
                      : "Post audit receipt"}
                </button>
              )}
            </div>
          )}

          <p className="sg-compact-cue">
            Open the main <strong>SignetGate</strong> issue panel for clause diff, what-if
            simulator, and proof.
          </p>
        </SketchyFrame>
      </section>
    </main>
  );
}
