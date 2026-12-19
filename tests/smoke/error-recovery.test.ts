import { describe, expect, it } from "vitest";
import {
  fallbackReasonOf,
  isConsentError,
  toUserError,
  type VerificationStateSnapshot,
  validateHttpsUrl,
  verificationStateKey,
} from "../../frontend/src/lib/errorRecovery";

describe("shared frontend error recovery helper", () => {
  it("translates Forge consent errors with Allow access steps for both Jira and Confluence", () => {
    const authErr = Object.assign(new Error("NEEDS_AUTHENTICATION: user consent required"), {
      name: "NeedsAuthenticationError",
    });

    expect(isConsentError(authErr)).toBe(true);

    const confInfo = toUserError(authErr, "confluence_inspect");
    expect(confInfo.kind).toBe("consent");
    expect(confInfo.message).toMatch(/Allow access/i);
    expect(confInfo.message).not.toMatch(/NeedsAuthenticationError|NEEDS_AUTHENTICATION/i);
    expect(confInfo.steps?.length).toBeGreaterThanOrEqual(2);
    expect(confInfo.steps?.join(" ")).toMatch(/Allow access/i);

    const jiraReason = fallbackReasonOf(authErr);
    expect(jiraReason).toMatch(/Allow access/i);
    expect(jiraReason).not.toMatch(/NeedsAuthenticationError|NEEDS_AUTHENTICATION/i);
    expect(isConsentError(jiraReason)).toBe(true);
  });

  it("translates timeouts, permissions, and raw HTTP errors without leaking status codes or stack traces", () => {
    const timeoutInfo = toUserError(
      new Error(
        "Forge view.getContext() timed out after 10000ms\n    at getForgeContext (App.tsx:120:10)",
      ),
      "confluence_inspect",
    );
    expect(timeoutInfo.kind).toBe("timeout");
    expect(timeoutInfo.message).not.toMatch(/view\.getContext|10000ms|App\.tsx/);

    const httpCommentErr = toUserError("Jira comment failed with HTTP 500", "audit_receipt");
    expect(httpCommentErr.kind).toBe("http");
    expect(httpCommentErr.message).not.toMatch(/HTTP\s*500|500/i);

    const forbiddenCommentErr = toUserError("Jira comment failed with HTTP 403", "audit_receipt");
    expect(forbiddenCommentErr.kind).toBe("permission");
    expect(forbiddenCommentErr.message).toMatch(/permission/i);
    expect(forbiddenCommentErr.message).not.toMatch(/HTTP\s*403|403/i);

    const unknownErr = toUserError(
      new TypeError('Cannot read properties of undefined (reading "id")'),
      "jira_verify",
    );
    expect(unknownErr.kind).toBe("unknown");
    expect(unknownErr.message).not.toMatch(/TypeError|Cannot read properties/);
  });

  it("validates HTTPS policy URLs and rejects non-HTTPS or malformed links", () => {
    expect(validateHttpsUrl("https://acme.atlassian.net/wiki/spaces/FIN/pages/123")).toEqual({
      ok: true,
      url: "https://acme.atlassian.net/wiki/spaces/FIN/pages/123",
    });

    const httpRes = validateHttpsUrl("http://acme.atlassian.net/wiki/pages/123");
    expect(httpRes.ok).toBe(false);
    if (!httpRes.ok) {
      expect(httpRes.url).toBe("http://acme.atlassian.net/wiki/pages/123");
      expect(httpRes.message).toMatch(/HTTPS/i);
    }

    const jsRes = validateHttpsUrl("javascript:alert(1)");
    expect(jsRes.ok).toBe(false);

    const emptyRes = validateHttpsUrl("   ");
    expect(emptyRes.ok).toBe(false);
  });

  it("computes stable verificationStateKey and changes when verification state changes", () => {
    const base: VerificationStateSnapshot = {
      report: {
        key: "FIN-408",
        verdict: "blocked",
        fallbackUsed: false,
        stalenessProof: {
          currentVersion: 2,
          currentDigest: "abc123",
          approvedVersion: 1,
          approvedDigest: "def456",
          stale: false,
        },
        policyDiffProof: { witnesses: [{ clauseId: "T-4.2" }] },
      },
      payloadDigest: "pay789",
      receiptTampered: false,
      scenario: { approvals: [{ approver: "alice" }] },
    };

    const key1 = verificationStateKey(base);
    expect(key1).toBeTruthy();
    expect(verificationStateKey(structuredClone(base))).toBe(key1);

    const updatedVerdict = structuredClone(base);
    updatedVerdict.report.verdict = "verified";
    expect(verificationStateKey(updatedVerdict)).not.toBe(key1);

    const updatedVersion = structuredClone(base);
    updatedVersion.report.stalenessProof.currentVersion = 3;
    expect(verificationStateKey(updatedVersion)).not.toBe(key1);

    const fallbackState = structuredClone(base);
    fallbackState.report.fallbackUsed = true;
    expect(verificationStateKey(fallbackState)).toBeNull();
  });
});
