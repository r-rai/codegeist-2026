import { useEffect } from "react";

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
    title: "Cryptographic Proof & Zero Egress",
    body: "Every verdict pins SHA-256 digests of both the active policy rules (including approver capabilities) and the Jira payload inside Atlassian Forge with zero external servers and $0 LLM cost.",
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
}

/**
 * First-time interactive 4-step guided tour with keyboard Esc support, safe localStorage persistence,
 * and automatic target spotlighting that works cleanly from 360px Jira sidebars to 1440px desktops.
 */
export function GuidedTour({ open, stepIndex, onStepChange, onClose }: GuidedTourProps) {
  const safeIndex = Math.min(Math.max(stepIndex, 0), TOUR_STEPS.length - 1);
  const step = TOUR_STEPS[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === TOUR_STEPS.length - 1;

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
      className="sg-tour-card"
      role="dialog"
      aria-modal="false"
      aria-label="SignetGate guided tour"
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
        <fieldset
          className="sg-tour-dots"
          aria-label="Tour steps"
          style={{ border: 0, padding: 0, margin: 0 }}
        >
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
