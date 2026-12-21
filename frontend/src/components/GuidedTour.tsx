import { type RefObject, useEffect, useRef } from "react";
import {
  hasCompletedTour,
  isElementVisible,
  markTourCompleted,
  TOUR_STEPS,
  TOUR_STORAGE_KEY,
  type TourStep,
  type TourStepId,
} from "../lib/tour";

export {
  hasCompletedTour,
  markTourCompleted,
  TOUR_STEPS,
  TOUR_STORAGE_KEY,
  type TourStep,
  type TourStepId,
};

interface GuidedTourProps {
  open: boolean;
  steps?: TourStep[];
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Opt-in interactive guided tour with keyboard Esc support, resilient storage persistence,
 * dynamic step filtering, and visibility-checked target spotlighting.
 */
export function GuidedTour({
  open,
  steps = TOUR_STEPS,
  stepIndex,
  onStepChange,
  onClose,
  returnFocusRef,
}: GuidedTourProps) {
  const safeIndex = steps.length > 0 ? Math.min(Math.max(stepIndex, 0), steps.length - 1) : 0;
  const step = steps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;
  const dialogRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.classList.toggle("sg-tour-open", open);
    return () => {
      root.classList.remove("sg-tour-open");
    };
  }, [open]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (open) {
      if (!wasOpenRef.current) {
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          active !== document.body &&
          active !== document.documentElement &&
          active !== dialogRef.current &&
          !dialogRef.current?.contains(active)
        ) {
          previousFocusRef.current = active;
        } else {
          previousFocusRef.current = null;
        }
        wasOpenRef.current = true;
        dialogRef.current?.focus({ preventScroll: true });
      }
      return;
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      const fallback = returnFocusRef?.current ?? null;
      const restoreTarget = previous?.isConnected
        ? previous
        : fallback?.isConnected
          ? fallback
          : null;
      restoreTarget?.focus();
    }
  }, [open, returnFocusRef]);

  useEffect(() => {
    if (!open || !step) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, step, onClose]);

  useEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector(`[data-tour="${step.id}"]`);
    if (el && isElementVisible(el) && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: step.id === "proof" ? "start" : "center" });
    }
  }, [open, step]);

  if (!open || !step) return null;

  return (
    <aside
      ref={dialogRef}
      className="sg-tour-card"
      role="dialog"
      aria-modal="false"
      aria-label="SignetGate guided tour"
      tabIndex={-1}
    >
      <div className="sg-tour-top">
        <span className="sg-tour-badge">
          Guided tour · {safeIndex + 1} / {steps.length}
        </span>
        <button type="button" className="sg-tour-skip" onClick={onClose}>
          Skip tour
        </button>
      </div>

      <h3 className="sg-tour-title">{step.title}</h3>
      <p className="sg-tour-body">{step.body}</p>

      <div className="sg-tour-footer">
        <fieldset className="sg-tour-dots" aria-label="Tour steps">
          {steps.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={`sg-tour-dot ${i === safeIndex ? "is-active" : ""}`}
              aria-label={`Step ${i + 1}: ${s.title}`}
              aria-current={i === safeIndex ? "step" : undefined}
              onClick={() => onStepChange(i)}
            />
          ))}
        </fieldset>

        <div className="sg-tour-actions">
          {!isFirst && (
            <button
              type="button"
              className="sg-btn sg-btn-secondary sg-btn-compact"
              onClick={() => onStepChange(safeIndex - 1)}
            >
              Back
            </button>
          )}
          <button
            type="button"
            className="sg-btn sg-btn-primary sg-btn-compact"
            onClick={() => (isLast ? onClose() : onStepChange(safeIndex + 1))}
          >
            {isLast ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </aside>
  );
}
