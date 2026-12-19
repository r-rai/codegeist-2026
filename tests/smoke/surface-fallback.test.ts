import { describe, expect, it } from "vitest";
import {
  classifyClientError,
  detectJiraSurface,
  pickPrimaryCallout,
  resolveEffectiveFallbackKind,
} from "../../frontend/src/lib/surface";
import type { VerificationReport } from "../../src/engine/contracts";
import { inferFallbackKind, NO_PAGE_ACCESS } from "../../src/summary";

function makeReport(overrides: Partial<VerificationReport> = {}): VerificationReport {
  return {
    key: "FIN-408",
    verdict: "blocked",
    source: "live-atlassian",
    fallbackUsed: false,
    latencyMs: 1.2,
    policyDiffProof: {
      ok: false,
      witnesses: [
        {
          clauseId: "T-4.2",
          field: "amount_usd",
          op: "<=",
          expected: 7_800_000,
          actual: 12_000_000,
          endorsed: false,
          anchor: "#t-4-2",
        },
      ],
      shadowedClauseIds: [],
    },
    difcProof: {
      ok: false,
      missingPlus: ["treasury-principal-override"],
      missingMinus: [],
      eligibleGroups: ["treasury-principal-committee"],
    },
    stalenessProof: {
      stale: false,
      earlyCutoff: false,
      approvedVersion: 1,
      currentVersion: 1,
      approvedDigest: "aaaa1111bbbb2222",
      currentDigest: "aaaa1111bbbb2222",
    },
    honeyReport: {
      tripped: false,
      retiredClauseIds: [],
    },
    ...overrides,
  };
}

describe("surface detection and typed fallback classification", () => {
  it("detects jira:issueContext vs jira:issuePanel from extension.type and moduleKey", () => {
    expect(detectJiraSurface({ extension: { type: "jira:issueContext" } })).toBe("issue-context");
    expect(detectJiraSurface({ moduleKey: "signet-context" })).toBe("issue-context");
    expect(
      detectJiraSurface({ extension: { type: "jira:issuePanel" }, moduleKey: "signet-panel" }),
    ).toBe("issue-panel");
    expect(detectJiraSurface({ moduleKey: "signet-panel" })).toBe("issue-panel");
    expect(detectJiraSurface({})).toBe("issue-panel");
    expect(detectJiraSurface(undefined)).toBe("issue-panel");
  });

  it("classifies client-side timeouts and HTTP 500 errors as transient_error and auth errors as consent_required", () => {
    expect(
      classifyClientError(new Error("Forge view.getContext() timed out after 10000ms")),
    ).toEqual({
      kind: "transient_error",
      reason: "Forge view.getContext() timed out after 10000ms",
    });

    expect(classifyClientError(new Error("Resolver returned HTTP 500"))).toEqual({
      kind: "transient_error",
      reason: "Resolver returned HTTP 500",
    });

    const authErr = Object.assign(new Error("Authentication required"), {
      name: "NEEDS_AUTHENTICATION",
    });
    expect(classifyClientError(authErr).kind).toBe("consent_required");
  });

  it("resolves effective fallbackKind across Forge and demo modes", () => {
    expect(
      resolveEffectiveFallbackKind("demo", null, { report: { fallbackUsed: true } }),
    ).toBeNull();
    expect(
      resolveEffectiveFallbackKind(
        "forge",
        { kind: "transient_error", reason: "timeout" },
        { report: { fallbackUsed: true }, fallbackKind: "unlinked_policy" },
      ),
    ).toBe("transient_error");
    expect(
      resolveEffectiveFallbackKind("forge", null, {
        report: { fallbackUsed: true },
        fallbackKind: "unlinked_policy",
      }),
    ).toBe("unlinked_policy");
    expect(
      resolveEffectiveFallbackKind("forge", null, {
        report: { fallbackUsed: true },
        fallbackKind: "no_access",
      }),
    ).toBe("no_access");
    expect(
      resolveEffectiveFallbackKind("forge", null, { report: { fallbackUsed: false } }),
    ).toBeNull();
  });

  it("infers fallbackKind accurately from legacy fallbackReason strings", () => {
    expect(inferFallbackKind("no Confluence policy page linked from FIN-1")).toBe(
      "unlinked_policy",
    );
    expect(inferFallbackKind(`${NO_PAGE_ACCESS} (restricted or deleted; HTTP 403)`)).toBe(
      "no_access",
    );
    expect(inferFallbackKind("SignetGate needs your one-time permission: Allow access")).toBe(
      "consent_required",
    );
    expect(inferFallbackKind("Confluence page returned HTTP 500")).toBe("transient_error");
    expect(inferFallbackKind("live hydrate exceeded 10s")).toBe("transient_error");
  });

  it("picks a single highest-priority callout for compact jira:issueContext view", () => {
    const blocked = pickPrimaryCallout({ report: makeReport() });
    expect(blocked).toEqual({
      tone: "blocked",
      label: "Who can approve",
      detail: "Treasury Principal Committee",
    });

    const tampered = pickPrimaryCallout({
      report: makeReport(),
      receiptTampered: true,
      tamperedReceiptDetail: "Stamp modified",
    });
    expect(tampered?.label).toBe("Audit stamp tamper detected");

    const retired = pickPrimaryCallout({
      report: makeReport({
        honeyReport: { tripped: true, retiredClauseIds: ["B-2.1-r3"] },
      }),
    });
    expect(retired?.label).toBe("Retired rule cited");
    expect(retired?.detail).toContain("B-2.1-r3");

    const cleanVerified = pickPrimaryCallout({
      report: makeReport({
        verdict: "verified",
        policyDiffProof: { ok: true, witnesses: [], shadowedClauseIds: [] },
        difcProof: { ok: true, missingPlus: [], missingMinus: [], eligibleGroups: [] },
      }),
    });
    expect(cleanVerified).toBeNull();
  });
});
