import { afterEach, describe, expect, it } from "vitest";
import {
  getActiveTourSteps,
  hasCompletedTour,
  hasSimulatableNumericField,
  isElementVisible,
  markTourCompleted,
  resetInMemoryTourState,
  TOUR_STEPS,
  TOUR_STORAGE_KEY,
} from "../../frontend/src/lib/tour";
import type { ApprovalRequest, PolicyClause, PolicyDoc } from "../../src/engine/contracts";

function makeClause(partial: Pick<PolicyClause, "id" | "field" | "op" | "value">): PolicyClause {
  return {
    ...partial,
    anchor: `#${partial.id.toLowerCase()}`,
    text: `${partial.field} ${partial.op} ${partial.value}`,
  };
}

function makeInput(
  clauses: PolicyClause[],
  payload: ApprovalRequest["payload"],
  olderClauses?: PolicyClause[],
): { request: ApprovalRequest; policy: PolicyDoc } {
  const versions: PolicyDoc["versions"] = olderClauses
    ? [
        { version: 1, publishedAt: "2026-01-01T00:00:00Z", clauses: olderClauses },
        { version: 2, publishedAt: "2026-02-01T00:00:00Z", clauses },
      ]
    : [{ version: 1, publishedAt: "2026-01-01T00:00:00Z", clauses }];

  return {
    request: {
      key: "TEST-1",
      title: "Test request",
      product: "jira",
      requester: { displayName: "Alex", team: "Finance" },
      payload,
      citedClauseIds: [],
      labels: { secrecy: [], integrity: [] },
      destination: { secrecy: [], integrity: [] },
      approvals: [],
    },
    policy: {
      pageId: "pol-1",
      title: "Test Policy",
      spaceKey: "FIN",
      versions,
      capabilityGrants: {},
    },
  };
}

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

const originalWindow = globalThis.window;

afterEach(() => {
  resetInMemoryTourState();
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, "window");
  } else {
    Object.defineProperty(globalThis, "window", {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  }
});

describe("tour step filtering and simulator detection", () => {
  it("detects simulatable numeric ordering clauses matching numeric payload fields", () => {
    const numericInput = makeInput(
      [makeClause({ id: "C-1", field: "amount_usd", op: "<=", value: 50000 })],
      {
        amount_usd: 12000,
      },
    );
    expect(hasSimulatableNumericField(numericInput)).toBe(true);
    expect(getActiveTourSteps(true).map((s) => s.id)).toEqual([
      "verdict",
      "melange",
      "simulator",
      "proof",
    ]);
    expect(getActiveTourSteps(true)).toEqual(TOUR_STEPS);
  });

  it("omits the simulator step when no numeric ordering clauses match numeric ticket fields", () => {
    const equalityOnly = makeInput(
      [makeClause({ id: "C-1", field: "region", op: "==", value: "US" })],
      {
        region: "US",
      },
    );
    expect(hasSimulatableNumericField(equalityOnly)).toBe(false);

    const mismatchedType = makeInput(
      [makeClause({ id: "C-1", field: "amount_usd", op: "<=", value: 50000 })],
      {
        amount_usd: "pending",
      },
    );
    expect(hasSimulatableNumericField(mismatchedType)).toBe(false);

    const missingPayloadField = makeInput(
      [makeClause({ id: "C-1", field: "amount_usd", op: "<=", value: 50000 })],
      { other_field: 100 },
    );
    expect(hasSimulatableNumericField(missingPayloadField)).toBe(false);

    expect(hasSimulatableNumericField(undefined)).toBe(false);

    const filtered = getActiveTourSteps(false);
    expect(filtered.map((s) => s.id)).toEqual(["verdict", "melange", "proof"]);
    expect(filtered).toHaveLength(3);
  });

  it("evaluates the latest policy version when older versions had numeric clauses", () => {
    const retiredNumeric = makeInput(
      [makeClause({ id: "C-2", field: "tier", op: "==", value: "standard" })],
      { amount_usd: 1000, tier: "standard" },
      [makeClause({ id: "C-1", field: "amount_usd", op: "<=", value: 5000 })],
    );
    expect(hasSimulatableNumericField(retiredNumeric)).toBe(false);
  });
});

describe("resilient tour completion storage", () => {
  it("persists to localStorage when available", () => {
    const localStorage = makeMemoryStorage();
    const sessionStorage = makeMemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage, sessionStorage },
      configurable: true,
      writable: true,
    });

    expect(hasCompletedTour()).toBe(false);
    markTourCompleted();
    expect(localStorage.getItem(TOUR_STORAGE_KEY)).toBe("done");
    expect(sessionStorage.getItem(TOUR_STORAGE_KEY)).toBeNull();
    expect(hasCompletedTour()).toBe(true);
  });

  it("falls back to sessionStorage without throwing when localStorage throws SecurityError", () => {
    const sessionStorage = makeMemoryStorage();
    const blockedWindow = {};
    Object.defineProperty(blockedWindow, "localStorage", {
      get() {
        const err = new Error("The operation is insecure.");
        err.name = "SecurityError";
        throw err;
      },
      configurable: true,
    });
    Object.defineProperty(blockedWindow, "sessionStorage", {
      value: sessionStorage,
      configurable: true,
    });
    Object.defineProperty(globalThis, "window", {
      value: blockedWindow,
      configurable: true,
      writable: true,
    });

    expect(hasCompletedTour()).toBe(false);
    expect(() => markTourCompleted()).not.toThrow();
    expect(sessionStorage.getItem(TOUR_STORAGE_KEY)).toBe("done");

    resetInMemoryTourState();
    expect(hasCompletedTour()).toBe(true);
  });

  it("falls back to in-memory state when both localStorage and sessionStorage throw SecurityError", () => {
    const blockedWindow = {};
    const throwSecurity = () => {
      const err = new Error("Storage disabled in sandboxed iframe.");
      err.name = "SecurityError";
      throw err;
    };
    Object.defineProperty(blockedWindow, "localStorage", {
      get: throwSecurity,
      configurable: true,
    });
    Object.defineProperty(blockedWindow, "sessionStorage", {
      get: throwSecurity,
      configurable: true,
    });
    Object.defineProperty(globalThis, "window", {
      value: blockedWindow,
      configurable: true,
      writable: true,
    });

    expect(hasCompletedTour()).toBe(false);
    expect(() => markTourCompleted()).not.toThrow();
    expect(hasCompletedTour()).toBe(true);
  });
});

describe("isElementVisible", () => {
  function makeMockElement(opts: {
    hidden?: boolean;
    closedDetails?: boolean;
    inSummary?: boolean;
    display?: string;
    visibility?: string;
    rects?: number;
    width?: number;
    height?: number;
  }): Element {
    const el = {
      hidden: opts.hidden ?? false,
      parentElement: {
        closest: (selector: string) => {
          if (selector === "details:not([open])" && opts.closedDetails) {
            return {
              querySelector: () =>
                opts.inSummary ? { contains: (target: unknown) => target === el } : null,
            };
          }
          return null;
        },
      },
      getClientRects: () => Array.from({ length: opts.rects ?? 1 }),
      getBoundingClientRect: () => ({
        width: opts.width ?? 200,
        height: opts.height ?? 100,
      }),
    };

    Object.defineProperty(globalThis, "window", {
      value: {
        getComputedStyle: () => ({
          display: opts.display ?? "block",
          visibility: opts.visibility ?? "visible",
        }),
      },
      configurable: true,
      writable: true,
    });

    return el as unknown as Element;
  }

  it("returns true for visible elements with layout dimensions", () => {
    expect(isElementVisible(makeMockElement({}))).toBe(true);
  });

  it("returns false for null, hidden, zero-size, CSS-hidden, or closed-details descendants", () => {
    expect(isElementVisible(null)).toBe(false);
    expect(isElementVisible(makeMockElement({ hidden: true }))).toBe(false);
    expect(isElementVisible(makeMockElement({ closedDetails: true }))).toBe(false);
    expect(isElementVisible(makeMockElement({ closedDetails: true, inSummary: true }))).toBe(true);
    expect(isElementVisible(makeMockElement({ display: "none" }))).toBe(false);
    expect(isElementVisible(makeMockElement({ visibility: "hidden" }))).toBe(false);
    expect(isElementVisible(makeMockElement({ rects: 0 }))).toBe(false);
    expect(isElementVisible(makeMockElement({ width: 200, height: 0 }))).toBe(false);
  });
});
