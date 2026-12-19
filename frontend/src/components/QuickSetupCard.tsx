import { useEffect, useRef, useState } from "react";
import { type FallbackKind, inferFallbackKind, NO_PAGE_ACCESS } from "../../../src/summary";
import { copyTextSafely, markdownTablesToHtml } from "../lib/clipboard";
import { isConsentError as isConsentErrorCheck, toUserError } from "../lib/errorRecovery";
import type { Politeness } from "./LiveAnnouncer";

const CONFLUENCE_POLICY_TEMPLATE = `| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T-4.1 | payment_type | == | interest | — | 4-1-payment-classification |
| T-4.2 | amount_usd | <= | $7,800,000 | treasury-principal-override | 4-2-interest-wire-ceiling |

| Capability | Holders |
| :--- | :--- |
| D+:treasury-principal-override | Treasury Principal Committee |`;

// Confluence pastes text/html tables as native tables; the markdown stays as the text/plain fallback.
const POLICY_TEMPLATE_HTML = markdownTablesToHtml(CONFLUENCE_POLICY_TEMPLATE);

const JIRA_FIELDS_TEMPLATE = `amount_usd: $12,000,000
payment_type: interest
currency: USD
Cites: T-4.2`;

export type SamplePreset = "finance" | "support" | "hr";

const PRESET_META: { id: SamplePreset; label: string; hint: string }[] = [
  {
    id: "finance",
    label: "Finance: Wire Cap",
    hint: "Creates a $7.8M Treasury cap vs. a $12M ticket so commenting Approved from a second Jira account (strict Maker-Checker rejects reporter self-approvals) triggers Blocked + override routing.",
  },
  {
    id: "support",
    label: "Support: Retired Rule (v1→v2)",
    hint: "Publishes v1 then v2 retiring clause B-2.1-r3 so commenting Approved from a second Jira account (strict Maker-Checker rejects reporter self-approvals) trips the retired-rule check live.",
  },
  {
    id: "hr",
    label: "HR: Typo-Safe Edit",
    hint: "Publishes v1 PTO rules with prose typos: approve from a second Jira account (strict Maker-Checker rejects reporter self-approvals) for Verified, then fix a typo in Confluence to verify zero false alarms.",
  },
];

export interface PolicySearchHit {
  id: string;
  title: string;
  url: string;
}

interface QuickSetupCardProps {
  requestedKey?: string;
  fallbackReason?: string;
  fallbackKind?: FallbackKind;
  defaultOpen?: boolean;
  isForgeMode?: boolean;
  onCreateLivePolicy?: (preset: SamplePreset) => Promise<void>;
  onSearchPolicies?: (query: string) => Promise<PolicySearchHit[]>;
  onLinkExistingPolicy?: (hit: PolicySearchHit) => Promise<void>;
  onAnnounce?: (message: string, politeness?: Politeness) => void;
}

/**
 * 20-second Fresh-Judge Onboarding Launchpad: supports 1-click live policy creation & linking,
 * CQL search for existing policies, dedicated consent/access guidance, and copy-paste fallback.
 */
export function QuickSetupCard({
  requestedKey,
  fallbackReason,
  fallbackKind,
  defaultOpen = false,
  isForgeMode = false,
  onCreateLivePolicy,
  onSearchPolicies,
  onLinkExistingPolicy,
  onAnnounce,
}: QuickSetupCardProps) {
  const [copiedWhich, setCopiedWhich] = useState<"policy" | "fields" | null>(null);
  const [manualCopy, setManualCopy] = useState<{
    which: "policy" | "fields";
    label: string;
    text: string;
  } | null>(null);
  const [preset, setPreset] = useState<SamplePreset>("finance");
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PolicySearchHit[] | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const resolvedKind: FallbackKind | undefined = isForgeMode
    ? (fallbackKind ?? inferFallbackKind(fallbackReason))
    : fallbackKind;
  const isConsentError =
    resolvedKind === "consent_required" ||
    Boolean(fallbackReason && isConsentErrorCheck(fallbackReason));
  const isNoAccessError =
    resolvedKind === "no_access" || Boolean(fallbackReason?.startsWith(NO_PAGE_ACCESS));
  const isUnlinkedPolicy = resolvedKind === "unlinked_policy";
  const canCreateOrLink = isForgeMode && isUnlinkedPolicy && Boolean(onCreateLivePolicy);

  async function handleCopy(which: "policy" | "fields", text: string, html?: string) {
    const ok = await copyTextSafely(text, html);
    if (!ok) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setCopiedWhich(null);
      setManualCopy({
        which,
        label: which === "policy" ? "Confluence policy table" : "Jira fields",
        text,
      });
      onAnnounce?.("Unable to copy template to clipboard.", "assertive");
      return;
    }
    setManualCopy(null);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    setCopiedWhich(which);
    onAnnounce?.(
      which === "policy"
        ? "Confluence policy table copied to clipboard."
        : "Jira fields template copied to clipboard.",
    );
    timerRef.current = setTimeout(() => {
      setCopiedWhich(null);
      timerRef.current = null;
    }, 1800);
  }

  async function handleCreate() {
    if (!onCreateLivePolicy) return;
    setCreating(true);
    setActionError(null);
    try {
      await onCreateLivePolicy(preset);
    } catch (e) {
      setActionError(toUserError(e, "policy_setup").message);
    } finally {
      setCreating(false);
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!onSearchPolicies) return;
    setSearching(true);
    setActionError(null);
    try {
      const res = await onSearchPolicies(query);
      setHits(res);
      onAnnounce?.(
        res.length === 0
          ? "No matching Confluence policy pages found."
          : `Found ${res.length} matching Confluence policy ${res.length === 1 ? "page" : "pages"}.`,
      );
    } catch (err) {
      setActionError(toUserError(err, "policy_setup").message);
    } finally {
      setSearching(false);
    }
  }

  async function handlePick(hit: PolicySearchHit) {
    if (!onLinkExistingPolicy) return;
    setLinkingId(hit.id);
    setActionError(null);
    try {
      await onLinkExistingPolicy(hit);
    } catch (err) {
      setActionError(toUserError(err, "policy_setup").message);
    } finally {
      setLinkingId(null);
    }
  }

  const manualCopyFallback = manualCopy && (
    <div className="sg-manual-copy-box sg-mt-8" role="alert">
      <div className="sg-manual-copy-head">
        <span>
          Automatic copying is blocked in this browser frame. Select the {manualCopy.label} below
          and press Ctrl+C / Cmd+C to copy manually.
        </span>
        <button
          type="button"
          className="sg-btn sg-btn-secondary sg-btn-compact"
          onClick={() => setManualCopy(null)}
        >
          Dismiss
        </button>
      </div>
      <textarea
        readOnly
        className="sg-manual-copy-textarea"
        aria-label={`${manualCopy.label} for manual copy`}
        value={manualCopy.text}
        rows={6}
        onFocus={(e) => e.currentTarget.select()}
        onClick={(e) => e.currentTarget.select()}
      />
    </div>
  );

  return (
    <details className="sg-setup-card" open={defaultOpen}>
      <summary className="sg-setup-summary">
        <span>
          {isConsentError
            ? "One-time Jira & Confluence permission needed"
            : isNoAccessError
              ? `Policy page restricted for ${requestedKey ?? "this ticket"}`
              : requestedKey
                ? `Link a policy to verify ${requestedKey} live`
                : "Live setup template"}
        </span>
        <span className="sg-setup-cta">
          {isConsentError
            ? "Allow access"
            : isNoAccessError
              ? "Access required"
              : isForgeMode
                ? "Live setup"
                : "Test live in <60s"}
        </span>
      </summary>
      <div className="sg-setup-body">
        {fallbackReason && <p className="sg-setup-reason">{fallbackReason}</p>}
        {actionError && (
          <p className="sg-setup-reason" role="alert">
            {actionError}
          </p>
        )}

        {isConsentError ? (
          <ol className="sg-setup-steps">
            <li>
              Reload this Jira issue once and click <strong>Allow access</strong> on the Forge
              consent prompt.
            </li>
            <li>
              Then click <strong>Refresh</strong> above to verify against your live Confluence
              policy.
            </li>
          </ol>
        ) : isNoAccessError ? (
          <ol className="sg-setup-steps">
            <li>
              Ask the Confluence page owner for view access to the linked policy page, then click{" "}
              <strong>Refresh</strong> above.
            </li>
            <li>
              SignetGate fails closed on restricted policy pages and will not create a replacement
              policy.
            </li>
          </ol>
        ) : canCreateOrLink ? (
          <>
            <fieldset className="sg-field-tabs" aria-label="Sample policy team preset">
              {PRESET_META.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={preset === p.id}
                  className={`sg-field-tab ${preset === p.id ? "is-active" : ""}`}
                  disabled={creating || linkingId !== null}
                  onClick={() => setPreset(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </fieldset>
            <p className="sg-muted sg-mb-8">{PRESET_META.find((p) => p.id === preset)?.hint}</p>
            <div className="sg-setup-actions">
              <button
                type="button"
                className="sg-btn sg-btn-primary"
                onClick={() => void handleCreate()}
                disabled={creating || linkingId !== null}
              >
                {creating ? "Creating & linking policy…" : "Create & link live policy"}
              </button>
            </div>

            {onSearchPolicies && (
              <form className="sg-policy-search" onSubmit={(e) => void handleSearch(e)}>
                <input
                  type="text"
                  className="sg-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Or search existing Confluence policy…"
                  aria-label="Search Confluence policy pages"
                />
                <button
                  type="submit"
                  className="sg-btn sg-btn-secondary sg-btn-compact"
                  disabled={searching}
                >
                  {searching ? "Searching…" : "Find"}
                </button>
              </form>
            )}

            {hits && (
              <ul className="sg-policy-hits">
                {hits.length === 0 ? (
                  <li className="sg-muted">No matching Confluence pages found.</li>
                ) : (
                  hits.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        className="sg-policy-hit-btn"
                        disabled={linkingId !== null || creating}
                        onClick={() => void handlePick(h)}
                      >
                        <span>{h.title}</span>
                        <span className="sg-setup-cta">
                          {linkingId === h.id ? "Linking…" : "Link"}
                        </span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}

            <details className="sg-manual-copy">
              <summary className="sg-muted">Or copy manual templates</summary>
              <div className="sg-setup-actions sg-mt-8">
                <button
                  type="button"
                  className="sg-btn sg-btn-secondary"
                  onClick={() =>
                    void handleCopy("policy", CONFLUENCE_POLICY_TEMPLATE, POLICY_TEMPLATE_HTML)
                  }
                >
                  {copiedWhich === "policy"
                    ? "Copied policy table"
                    : "Copy Confluence policy table"}
                </button>
                <button
                  type="button"
                  className="sg-btn sg-btn-secondary"
                  onClick={() => void handleCopy("fields", JIRA_FIELDS_TEMPLATE)}
                >
                  {copiedWhich === "fields" ? "Copied Jira fields" : "Copy Jira fields"}
                </button>
              </div>
              {manualCopyFallback}
            </details>
          </>
        ) : (
          <>
            <ol className="sg-setup-steps">
              <li>Paste the sample table into any Confluence page and publish.</li>
              <li>
                Paste the fields + Confluence page URL into this Jira issue, comment{" "}
                <code>Approved</code> from a second Jira account (strict Maker-Checker rejects
                reporter self-approvals), and click <strong>Refresh</strong>.
              </li>
            </ol>
            <div className="sg-setup-actions">
              <button
                type="button"
                className="sg-btn sg-btn-secondary"
                onClick={() =>
                  void handleCopy("policy", CONFLUENCE_POLICY_TEMPLATE, POLICY_TEMPLATE_HTML)
                }
              >
                {copiedWhich === "policy" ? "Copied policy table" : "Copy Confluence policy table"}
              </button>
              <button
                type="button"
                className="sg-btn sg-btn-secondary"
                onClick={() => void handleCopy("fields", JIRA_FIELDS_TEMPLATE)}
              >
                {copiedWhich === "fields" ? "Copied Jira fields" : "Copy Jira fields"}
              </button>
            </div>
            {manualCopyFallback}
          </>
        )}
      </div>
    </details>
  );
}
