import type { Verdict } from "@signet/engine";
import { type RefObject, useRef } from "react";
import type { FocusTarget } from "../lib/focus";
import { ManualCopyFallback } from "./ManualCopyFallback";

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
  /** Ref attached to the Copy button so dismissing the manual-copy fallback restores focus to it. */
  copyBriefButtonRef?: RefObject<HTMLButtonElement | null>;
  /** Focus target used when the Copy button is detached or disabled. */
  fallbackFocusTo?: FocusTarget;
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
  copyBriefButtonRef,
  fallbackFocusTo,
}: ReceiptActionBarProps) {
  const ownCopyRef = useRef<HTMLButtonElement | null>(null);
  const copyRef = copyBriefButtonRef ?? ownCopyRef;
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
              ref={copyRef}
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
        <ManualCopyFallback
          className="sg-mt-12"
          label="escalation brief"
          ariaLabel="Escalation brief for manual copy"
          text={manualCopyText}
          rows={isCompact ? 5 : 6}
          onDismiss={onDismissManualCopy}
          returnFocusTo={copyRef}
          fallbackFocusTo={fallbackFocusTo}
        />
      )}
    </>
  );
}
