import type { Verdict } from "@signet/engine";

export type ReceiptActionBarLayout = "full" | "compact";

export interface ReceiptActionBarProps {
  layout: ReceiptActionBarLayout;
  verdict: Verdict;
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
 * Shared verdict action buttons, audit receipt error recovery banner,
 * and manual-copy clipboard fallback used across both jira:issuePanel
 * ("full") and jira:issueContext ("compact").
 */
export function ReceiptActionBar({
  layout,
  verdict,
  isLiveForge,
  copied,
  postingReceipt,
  receiptPosted,
  receiptError,
  manualCopyText,
  onCopyBrief,
  onPostAuditReceipt,
  onDismissManualCopy,
}: ReceiptActionBarProps) {
  const isCompact = layout === "compact";
  const showCopyBrief = verdict === "blocked" || verdict === "stale";
  const showPostReceipt = isCompact ? !showCopyBrief && isLiveForge : isLiveForge;
  const showActions = showCopyBrief || showPostReceipt;

  if (!showActions && !receiptError && manualCopyText === null) {
    return null;
  }

  const receiptLabel = postingReceipt
    ? "Posting receipt…"
    : receiptPosted
      ? "Audit receipt posted"
      : "Post audit receipt";

  return (
    <>
      {showActions && (
        <div className={isCompact ? "sg-verdict-actions sg-compact-actions" : "sg-verdict-actions"}>
          {showCopyBrief && (
            <button
              type="button"
              className={
                isCompact ? "sg-btn sg-btn-primary sg-compact-primary-btn" : "sg-btn sg-btn-primary"
              }
              onClick={onCopyBrief}
            >
              {copied ? "Copied to clipboard" : "Copy escalation brief"}
            </button>
          )}
          {showPostReceipt && (
            <button
              type="button"
              className={
                isCompact
                  ? "sg-btn sg-btn-primary sg-compact-primary-btn"
                  : "sg-btn sg-btn-secondary"
              }
              disabled={postingReceipt || receiptPosted}
              onClick={onPostAuditReceipt}
            >
              {receiptLabel}
            </button>
          )}
        </div>
      )}

      {receiptError && (
        <div className="sg-alert sg-alert-row sg-mt-12" role="alert">
          <span>{receiptError}</span>
          <button
            type="button"
            className="sg-btn sg-btn-secondary sg-btn-compact"
            disabled={postingReceipt}
            onClick={onPostAuditReceipt}
          >
            Retry
          </button>
        </div>
      )}

      {manualCopyText !== null && (
        <div className="sg-manual-copy-box sg-mt-12" role="alert">
          <div className="sg-manual-copy-head">
            <span>
              Automatic copying is blocked in this browser frame. Select the escalation brief below
              and press Ctrl+C / Cmd+C to copy manually.
            </span>
            <button
              type="button"
              className="sg-btn sg-btn-secondary sg-btn-compact"
              onClick={onDismissManualCopy}
            >
              Dismiss
            </button>
          </div>
          <textarea
            readOnly
            className="sg-manual-copy-textarea"
            aria-label="Escalation brief for manual copy"
            value={manualCopyText}
            rows={isCompact ? 5 : 6}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </>
  );
}
