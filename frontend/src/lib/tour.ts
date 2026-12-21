import type { ApprovalRequest, PolicyDoc } from "../../../src/engine/contracts";

export type TourStepId = "verdict" | "melange" | "simulator" | "proof";

export interface TourStep {
  id: TourStepId;
  title: string;
  body: string;
}

export const TOUR_STORAGE_KEY = "signetgate.tour.v1";

const ORDERING_OPS = new Set(["<", "<=", ">", ">="]);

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

let inMemoryTourCompleted = false;

export function resetInMemoryTourState(): void {
  inMemoryTourCompleted = false;
}

function readStorageFlag(storageGetter: () => Storage | undefined): boolean | null {
  try {
    const storage = storageGetter();
    if (!storage) return null;
    return storage.getItem(TOUR_STORAGE_KEY) === "done";
  } catch {
    return null;
  }
}

function writeStorageFlag(storageGetter: () => Storage | undefined): boolean {
  try {
    const storage = storageGetter();
    if (!storage) return false;
    storage.setItem(TOUR_STORAGE_KEY, "done");
    return true;
  } catch {
    return false;
  }
}

/**
 * Check whether the user has completed the guided tour, falling back safely from
 * localStorage to sessionStorage to in-memory state when sandboxed iframes block storage.
 */
export function hasCompletedTour(): boolean {
  if (inMemoryTourCompleted) return true;
  if (typeof window === "undefined") return false;
  if (readStorageFlag(() => window.localStorage) === true) return true;
  if (readStorageFlag(() => window.sessionStorage) === true) return true;
  return false;
}

/**
 * Record tour completion using localStorage -> sessionStorage -> in-memory fallback.
 */
export function markTourCompleted(): void {
  inMemoryTourCompleted = true;
  if (typeof window === "undefined") return;
  if (writeStorageFlag(() => window.localStorage)) return;
  writeStorageFlag(() => window.sessionStorage);
}

/**
 * Determine whether the issue payload and latest policy version contain at least one
 * numeric ordering clause matching a numeric ticket field (matching ScentedCounterfactual).
 */
export function hasSimulatableNumericField(
  input?: { request: ApprovalRequest; policy: PolicyDoc } | null,
): boolean {
  if (!input) return false;
  const sortedVersions = [...input.policy.versions].sort((a, b) => a.version - b.version);
  const latestClauses =
    sortedVersions.length > 0 ? sortedVersions[sortedVersions.length - 1].clauses : [];
  return latestClauses.some(
    (clause) =>
      ORDERING_OPS.has(clause.op) &&
      typeof clause.value === "number" &&
      typeof input.request.payload[clause.field] === "number",
  );
}

/**
 * Filter TOUR_STEPS to only include steps whose targets can render for the current payload.
 */
export function getActiveTourSteps(hasSimulator: boolean): TourStep[] {
  return hasSimulator ? TOUR_STEPS : TOUR_STEPS.filter((step) => step.id !== "simulator");
}

/**
 * Return true only when the DOM element exists, is not inside a closed ancestor <details>,
 * is not hidden via CSS/attributes, and occupies non-zero layout dimensions.
 */
export function isElementVisible(el: Element | null): boolean {
  if (!el) return false;
  if ("hidden" in el && (el as HTMLElement).hidden) return false;
  const closedAncestor = el.parentElement?.closest("details:not([open])");
  if (closedAncestor) {
    const summary = closedAncestor.querySelector(":scope > summary");
    if (!summary?.contains(el)) return false;
  }
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) {
    return false;
  }
  if (typeof el.getBoundingClientRect === "function") {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
  }
  return true;
}
