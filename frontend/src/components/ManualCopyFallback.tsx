import type { FocusTarget } from "../lib/focus";
import { DismissibleAlert } from "./DismissibleAlert";

export interface ManualCopyFallbackProps {
  /** Human-readable name of the copied artifact (e.g. "escalation brief", "Jira fields"). */
  label: string;
  /** Accessible aria-label for the read-only textarea. */
  ariaLabel: string;
  /** Text content to display for manual copying. */
  text: string;
  /** Called when the user dismisses the manual copy fallback. */
  onDismiss: () => void;
  /** Triggering Copy button ref/resolver to restore focus to on dismiss. */
  returnFocusTo?: FocusTarget;
  /** Fallback focus target if the Copy button is detached or disabled. */
  fallbackFocusTo?: FocusTarget;
  /** Additional margin/layout classes appended to `.sg-manual-copy-box`. */
  className?: string;
  /** Number of visible rows for the textarea (defaults to 6). */
  rows?: number;
}

/**
 * Shared manual-copy fallback alert composing `DismissibleAlert` with an auto-selecting
 * read-only textarea for restricted iframe environments where clipboard writes are blocked.
 */
export function ManualCopyFallback({
  label,
  ariaLabel,
  text,
  onDismiss,
  returnFocusTo,
  fallbackFocusTo,
  className,
  rows = 6,
}: ManualCopyFallbackProps) {
  const boxClassName = className ? `sg-manual-copy-box ${className}` : "sg-manual-copy-box";

  return (
    <DismissibleAlert
      className={boxClassName}
      headerClassName="sg-manual-copy-head"
      onDismiss={onDismiss}
      returnFocusTo={returnFocusTo}
      fallbackFocusTo={fallbackFocusTo}
      footer={
        <textarea
          readOnly
          className="sg-manual-copy-textarea"
          aria-label={ariaLabel}
          value={text}
          rows={rows}
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      }
    >
      <span>
        Automatic copying is blocked in this browser frame. Select the {label} below and press
        Ctrl+C / Cmd+C to copy manually.
      </span>
    </DismissibleAlert>
  );
}
