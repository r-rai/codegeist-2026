import { type RefObject, useEffect, useRef } from "react";

export type TourStepId = "verdict" | "melange" | "simulator" | "proof";

export interface TourStep {
  id: TourStepId;
  title: string;
  body: string;
}

export const TOUR_STORAGE_KEY = "signetgate.tour.v1";

export const TOUR_STEPS: TourStep[] = [
  {
    id: "verdict",
    title: "Live Verdict & Maker-Checker Gate",
    body: "See instantly whether a ticket is Verified, Stale, Blocked, or Unverified against its Confluence policy. Strict Maker-Checker rejects self-approvals by the ticket reporter and routes overrides to the right committee.",
  },
  {
    id: "melange",
    title: "Side-by-Side Policy vs. Ticket Check",
    body: "Broken policy rules appear directly beside the ticket values with exact dollar or day deltas and shadowed-rule diagnostics. Use Open policy to jump straight into the governing Confluence page.",
  },
  {
    id: "simulator",
    title: "Counterfactual What-If Simulator",
    body: "Drag the slider or click Test limit to preview where the deterministic verdict flips in under a millisecond—without editing Jira or invoking an LLM.",
  },
  {
    id: "proof",
    title: "Audit Trail & Technical Provenance",
    body: "Expand Verification details to review formatted ticket fields, approval authority, and policy revision history—with cryptographic digests available inside the opt-in technical provenance section.",
  },
];

export function hasCompletedTour(): boolean {
  try {
    return (
      typeof window !== "undefined" && window.localStorage.getItem(TOUR_STORAGE_KEY) === "done"
    );
  } catch {
    return false;
  }
}

export function markTourCompleted(): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(TOUR_STORAGE_KEY, "done");
    }
  } catch {
    // Ignore storage failures in restricted iframe sandboxes.
  }
}

interface GuidedTourProps {
  open: boolean;
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * First-time interactive 4-step guided tour with keyboard Esc support, safe localStorage persistence,
 * and automatic target spotlighting that works cleanly from 360px Jira sidebars to 1440px desktops.
 */
export function GuidedTour({
  open,
  stepIndex,
  onStepChange,
  onClose,
  returnFocusRef,
}: GuidedTourProps) {
  const safeIndex = Math.min(Math.max(stepIndex, 0), TOUR_STEPS.length - 1);
  const step = TOUR_STEPS[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === TOUR_STEPS.length - 1;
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
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const el = document.querySelector(`[data-tour="${step.id}"]`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: step.id === "proof" ? "start" : "center" });
    }
  }, [open, step.id]);

  if (!open) return null;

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
          Guided tour · {safeIndex + 1} / {TOUR_STEPS.length}
        </span>
        <button type="button" className="sg-tour-skip" onClick={onClose}>
          Skip tour
        </button>
      </div>

      <h3 className="sg-tour-title">{step.title}</h3>
      <p className="sg-tour-body">{step.body}</p>

      <div className="sg-tour-footer">
        <fieldset className="sg-tour-dots" aria-label="Tour steps">
          {TOUR_STEPS.map((s, i) => (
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
