export type ErrorKind =
  "consent" | "timeout" | "permission" | "not_found" | "http" | "network" | "unknown";

export type ErrorContext =
  | "jira_verify"
  | "confluence_inspect"
  | "confluence_insert"
  | "audit_receipt"
  | "policy_setup"
  | "policy_link";

export interface UserErrorInfo {
  kind: ErrorKind;
  title: string;
  message: string;
  steps?: string[];
}

export interface UrlValidationOk {
  ok: true;
  url: string;
}

export interface UrlValidationError {
  ok: false;
  message: string;
  url: string;
}

export type UrlValidationResult = UrlValidationOk | UrlValidationError;

const CONSENT_RE = /authenticat|consent|allow access|NEEDS_AUTHENTICATION/i;
const TIMEOUT_RE = /timed?\s*out|timeout|deadline|exceeded.*time|AbortError/i;
const PERMISSION_RE =
  /forbidden|permission|not authorized|unauthorized|access denied|cannot access|no access|restricted|\b401\b|\b403\b/i;
const NOT_FOUND_RE = /not found|\b404\b/i;
const RATE_LIMIT_RE = /rate limit|too many requests|\b429\b/i;
const HTTP_RE = /\bhttp\s*\d{3}\b|\bstatus\s*\d{3}\b|\b5\d\d\b|\b400\b|jira comment failed/i;
const NETWORK_RE =
  /network|failed to fetch|load failed|offline|econnrefused|enotfound|fetch failed/i;

function extractRawError(err: unknown): { name: string; message: string; combined: string } {
  if (typeof err === "string") {
    const trimmed = err.trim();
    return { name: "", message: trimmed, combined: trimmed };
  }
  const rec =
    err && typeof err === "object" ? (err as { name?: unknown; message?: unknown }) : null;
  const name = typeof rec?.name === "string" ? rec.name.trim() : "";
  const message =
    err instanceof Error
      ? err.message.trim()
      : typeof rec?.message === "string"
        ? rec.message.trim()
        : err != null
          ? String(err).trim()
          : "";
  return { name, message, combined: `${name} ${message}`.trim() };
}

/**
 * Reuses the Forge consent/authentication classification logic across Jira and Confluence views.
 */
export function isConsentError(errOrMessage: unknown): boolean {
  const { combined } = extractRawError(errOrMessage);
  return CONSENT_RE.test(combined);
}

function consentStepsFor(context: ErrorContext): string[] {
  if (context === "confluence_inspect" || context === "confluence_insert") {
    return [
      "Reload this Confluence page and click Allow access when Forge prompts for permission.",
      "Reopen the SignetGate byline and click Retry below.",
    ];
  }
  return [
    "Reload this Jira issue once and click Allow access on the Forge consent prompt.",
    "Then click Refresh above to verify against your live Confluence policy.",
  ];
}

function defaultMessageFor(context: ErrorContext): string {
  switch (context) {
    case "confluence_inspect":
      return "SignetGate could not load policy diagnostics for this Confluence page right now. Try again in a moment.";
    case "confluence_insert":
      return "SignetGate could not add sample policy tables to this Confluence page right now. Try again in a moment.";
    case "audit_receipt":
      return "SignetGate could not post the audit receipt to this Jira issue right now. Please try again.";
    case "policy_setup":
      return "SignetGate could not complete the policy setup action right now. Please try again.";
    case "policy_link":
      return "SignetGate could not open this policy link automatically. You can open it manually using the URL below.";
    case "jira_verify":
    default:
      return "Live verification is temporarily unavailable. Click Refresh to try again.";
  }
}

/**
 * Translates Forge authentication, timeout, permission, network, and HTTP errors into
 * plain user-facing copy free of raw exception names, stack traces, or HTTP status codes.
 */
export function toUserError(err: unknown, context: ErrorContext = "jira_verify"): UserErrorInfo {
  const { combined } = extractRawError(err);

  if (CONSENT_RE.test(combined)) {
    return {
      kind: "consent",
      title: "One-time permission needed",
      message:
        context === "confluence_inspect" || context === "confluence_insert"
          ? "SignetGate needs your one-time Forge permission to read Confluence and Jira as you. Reload this page, accept the Allow access prompt, and click Retry."
          : "SignetGate needs your one-time permission to read Jira and Confluence as you: reload the issue and accept the Allow access prompt if Jira shows one, then click Refresh.",
      steps: consentStepsFor(context),
    };
  }

  if (TIMEOUT_RE.test(combined)) {
    return {
      kind: "timeout",
      title: "Request timed out",
      message:
        context === "confluence_inspect"
          ? "Loading policy rules and linked Jira issues took longer than expected. Click Retry to check again."
          : context === "audit_receipt"
            ? "Posting the audit receipt took longer than expected. Please try again."
            : "SignetGate took too long to hear back from Jira or Confluence. This is usually temporary — try again in a moment.",
    };
  }

  if (PERMISSION_RE.test(combined)) {
    return {
      kind: "permission",
      title: "Access restricted",
      message:
        context === "audit_receipt"
          ? "Your account does not have permission to post comments on this Jira issue. Ask a project administrator for access, then try again."
          : context === "confluence_inspect" || context === "confluence_insert"
            ? "Your account does not have permission to access or update this Confluence page. Check your space permissions and try again."
            : "Your account does not have permission to access the linked Jira or Confluence content. Ask the owner for access, then try again.",
    };
  }

  if (NOT_FOUND_RE.test(combined)) {
    return {
      kind: "not_found",
      title: "Page or issue not found",
      message:
        context === "confluence_inspect"
          ? "SignetGate could not find this Confluence page or its linked Jira issues. Reload the page and try again."
          : "The linked Jira issue or Confluence page could not be found. Check that it still exists and try again.",
    };
  }

  if (RATE_LIMIT_RE.test(combined)) {
    return {
      kind: "http",
      title: "Service temporarily busy",
      message:
        "Jira or Confluence is temporarily rate-limiting requests. Wait a few seconds and try again.",
    };
  }

  if (HTTP_RE.test(combined)) {
    return {
      kind: "http",
      title:
        context === "audit_receipt"
          ? "Could not post audit receipt"
          : "Service temporarily unavailable",
      message: defaultMessageFor(context),
    };
  }

  if (NETWORK_RE.test(combined)) {
    return {
      kind: "network",
      title: "Connection interrupted",
      message:
        "SignetGate could not reach Jira or Confluence. Check your connection and try again.",
    };
  }

  return {
    kind: "unknown",
    title:
      context === "confluence_inspect"
        ? "Could not load policy diagnostics"
        : context === "audit_receipt"
          ? "Could not post audit receipt"
          : "Action could not be completed",
    message: defaultMessageFor(context),
  };
}

/**
 * Shared plain-language fallback reason for Jira panel verification errors.
 */
export function fallbackReasonOf(err: unknown): string {
  return toUserError(err, "jira_verify").message;
}

/**
 * Validates that a policy or Jira URL is a well-formed HTTPS link before navigation.
 */
export function validateHttpsUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      url: rawUrl,
      message: "This policy link is empty and cannot be opened.",
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname) {
      return {
        ok: false,
        url: trimmed,
        message:
          "This link cannot be opened automatically because it is not a secure HTTPS address.",
      };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return {
      ok: false,
      url: trimmed,
      message: "This policy link is not a valid HTTPS URL and cannot be opened automatically.",
    };
  }
}

export interface VerificationStateSnapshot {
  report: {
    key: string;
    verdict: string;
    fallbackUsed?: boolean;
    stalenessProof: {
      currentVersion: number;
      currentDigest: string;
      approvedVersion: number;
      approvedDigest: string;
      stale: boolean;
    };
    policyDiffProof: {
      witnesses: unknown[];
    };
  };
  payloadDigest?: string;
  receiptTampered?: boolean;
  scenario: {
    approvals: unknown[];
  };
}

/**
 * Deterministic fingerprint of the active verification state, used to keep the
 * "Audit receipt posted" button locked until a refresh loads a different state.
 */
export function verificationStateKey(
  data: VerificationStateSnapshot | null | undefined,
): string | null {
  if (!data || data.report.fallbackUsed) return null;
  const r = data.report;
  return [
    r.key,
    r.verdict,
    r.stalenessProof.currentVersion,
    r.stalenessProof.currentDigest,
    r.stalenessProof.approvedVersion,
    r.stalenessProof.approvedDigest,
    r.stalenessProof.stale ? "1" : "0",
    data.payloadDigest ?? "",
    data.receiptTampered ? "1" : "0",
    data.scenario.approvals.length,
    r.policyDiffProof.witnesses.length,
  ].join("|");
}
