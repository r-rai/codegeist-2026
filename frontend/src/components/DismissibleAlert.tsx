import { type ReactNode, useEffect, useRef } from "react";
import { type FocusTarget, scheduleFocusRestore } from "../lib/focus";

export interface DismissibleAlertProps {
  /** Primary alert message content rendered alongside the Dismiss button. */
  children: ReactNode;
  /** Optional content rendered below the alert header row (e.g. manual-copy textarea). */
  footer?: ReactNode;
  /** Called when the user activates the Dismiss button. */
  onDismiss: () => void;
  /** Explicit element, ref, or resolver to focus after dismissing the alert. */
  returnFocusTo?: FocusTarget;
  /** Fallback element, ref, or resolver if the primary target is detached or disabled. */
  fallbackFocusTo?: FocusTarget;
  /** Container class name (defaults to "sg-alert sg-alert-row"). */
  className?: string;
  /** Optional wrapper class around children and the Dismiss button. */
  headerClassName?: string;
  /** Label for the dismiss button (defaults to "Dismiss"). */
  dismissLabel?: string;
}

/**
 * Shared accessible dismissible alert (`role="alert"`) that captures the active element on mount
 * and restores keyboard focus after unmount via `requestAnimationFrame` / `queueMicrotask`,
 * preventing focus from dropping to `document.body` (WCAG 2.2 SC 2.4.3).
 */
export function DismissibleAlert({
  children,
  footer,
  onDismiss,
  returnFocusTo,
  fallbackFocusTo,
  className = "sg-alert sg-alert-row",
  headerClassName,
  dismissLabel = "Dismiss",
}: DismissibleAlertProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const capturedFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement &&
      !containerRef.current?.contains(active)
    ) {
      capturedFocusRef.current = active;
    }
  }, []);

  function handleDismiss() {
    const candidates: Array<FocusTarget | undefined> = [
      returnFocusTo,
      capturedFocusRef.current,
      fallbackFocusTo,
    ];
    onDismiss();
    scheduleFocusRestore(candidates);
  }

  const dismissButton = (
    <button
      type="button"
      className="sg-btn sg-btn-secondary sg-btn-compact"
      onClick={handleDismiss}
    >
      {dismissLabel}
    </button>
  );

  return (
    <div ref={containerRef} className={className} role="alert">
      {headerClassName ? (
        <div className={headerClassName}>
          {children}
          {dismissButton}
        </div>
      ) : (
        <>
          {children}
          {dismissButton}
        </>
      )}
      {footer}
    </div>
  );
}
