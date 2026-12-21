import type { PolicyClause, Scalar, Verdict } from "@signet/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PolicyInspection } from "../../../src/adapter/hydrate";
import {
  formatCapabilityLabel,
  formatFieldLabel,
  formatOperatorPhrase,
  formatScalar,
} from "../../../src/presentation";
import { toUserError, type UserErrorInfo, validateHttpsUrl } from "../lib/errorRecovery";
import { DismissibleAlert } from "./DismissibleAlert";
import { LiveAnnouncer, useLiveAnnouncer } from "./LiveAnnouncer";

type ForgeBridge = typeof import("@forge/bridge");

interface AffectedIssue {
  key: string;
  title: string;
  verdict: Verdict;
  witnesses: {
    clauseId: string;
    field: string;
    op: string;
    expected: Scalar;
    actual: Scalar | null;
  }[];
  eligibleGroups: string[];
}

interface InspectResponse {
  inspection: PolicyInspection;
  affectedIssues: AffectedIssue[];
  totalLinkedCount?: number;
}

interface Props {
  pageId: string;
  bridge: ForgeBridge;
}

const VERDICT_LABEL: Record<Verdict, string> = {
  verified: "Verified",
  blocked: "Blocked",
  stale: "Stale",
  unverified: "Unverified",
};

export function ConfluencePolicyView({ pageId, bridge }: Props) {
  const [data, setData] = useState<InspectResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [inserting, setInserting] = useState(false);
  const [error, setError] = useState<UserErrorInfo | null>(null);
  const [linkError, setLinkError] = useState<{ message: string; url: string } | null>(null);
  const linkErrorTriggerRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const { polite, assertive, announce } = useLiveAnnouncer();

  useEffect(() => {
    if (loading) {
      announce("Analyzing Confluence policy rules and Jira blast radius…");
    }
  }, [loading, announce]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLinkError(null);
    try {
      const res = (await bridge.invoke("inspectPolicyPage", { pageId })) as InspectResponse;
      setData(res);
      announce(
        res.inspection.hasPolicyTable
          ? `Policy ${res.inspection.title} loaded. ${res.affectedIssues.length} linked Jira ${res.affectedIssues.length === 1 ? "issue" : "issues"}.`
          : "No SignetGate policy table found on this page.",
      );
    } catch (e) {
      const info = toUserError(e, "confluence_inspect");
      setError(info);
      announce(info.message, "assertive");
    } finally {
      setLoading(false);
    }
  }, [bridge, pageId, announce]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleInsertTables() {
    setInserting(true);
    setError(null);
    try {
      const res = (await bridge.invoke("insertSamplePolicyTables", { pageId })) as InspectResponse;
      setData(res);
      announce("Sample policy tables inserted.");
    } catch (e) {
      const info = toUserError(e, "confluence_insert");
      setError(info);
      announce(info.message, "assertive");
    } finally {
      setInserting(false);
    }
  }

  const ins = data?.inspection;
  const siteOrigin = ins?.pageUrl?.match(/^https:\/\/[^/]+/i)?.[0];

  async function openJiraIssue(issueKey: string, trigger?: HTMLElement | null) {
    if (!siteOrigin) return;
    linkErrorTriggerRef.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const rawUrl = `${siteOrigin}/browse/${encodeURIComponent(issueKey)}`;
    const validated = validateHttpsUrl(rawUrl);
    if (!validated.ok) {
      setLinkError({ message: validated.message, url: validated.url });
      return;
    }
    setLinkError(null);
    try {
      await bridge.router.open(validated.url);
    } catch {
      setLinkError({
        message: toUserError("router.open failed", "policy_link").message,
        url: validated.url,
      });
    }
  }

  return (
    <div className="sg-shell">
      <header className="sg-topbar">
        <div className="sg-brand">
          <svg className="sg-mark-svg" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 2L4 5.5v6c0 5.1 3.4 9.7 8 11 4.6-1.3 8-5.9 8-11v-6L12 2zm0 5a3 3 0 0 1 1.5 5.6V16h-3v-3.4A3 3 0 0 1 12 7z"
              fill="currentColor"
            />
          </svg>
          <div>
            <h1>SignetGate Policy</h1>
            {ins && (
              <p className="sg-subtitle">
                {ins.title} · v{ins.version}
              </p>
            )}
          </div>
        </div>
        <div className="sg-header-actions">
          {ins?.hasPolicyTable && (
            <span className={`sg-status-badge ${ins.semanticChanged ? "is-recorded" : "is-live"}`}>
              {ins.earlyCutoff
                ? `v${ins.previousVersion}→v${ins.version}: prose edit only`
                : ins.semanticChanged
                  ? `Rules changed in v${ins.version}`
                  : `Policy v${ins.version}`}
            </span>
          )}
          <button
            type="button"
            className="sg-btn sg-btn-secondary sg-btn-compact"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? "Checking…" : "Refresh"}
          </button>
        </div>
      </header>

      {error && data && (
        <div className="sg-alert sg-alert-row" role="alert">
          <span>{error.message}</span>
          <button
            type="button"
            className="sg-btn sg-btn-secondary sg-btn-compact"
            onClick={() => void load()}
            disabled={loading}
          >
            Retry
          </button>
        </div>
      )}

      {linkError && (
        <DismissibleAlert
          onDismiss={() => setLinkError(null)}
          returnFocusTo={linkErrorTriggerRef}
          fallbackFocusTo={mainRef}
        >
          <div className="sg-alert-body">
            <span>{linkError.message}</span>
            {linkError.url && <code className="sg-link-error-url">{linkError.url}</code>}
          </div>
        </DismissibleAlert>
      )}

      <main ref={mainRef} tabIndex={-1} className="sg-main">
        {loading && !data ? (
          <div className="sg-loading" role="status" aria-live="polite">
            Analyzing Confluence policy rules and Jira blast radius…
          </div>
        ) : error && !data ? (
          <section className="sg-card sg-recovery-card" role="alert">
            <h2>{error.title}</h2>
            <p className="sg-muted">{error.message}</p>
            {error.kind === "consent" && error.steps && error.steps.length > 0 && (
              <ol className="sg-setup-steps sg-mt-12">
                {error.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
            <div className="sg-setup-actions sg-mt-12">
              <button
                type="button"
                className="sg-btn sg-btn-primary"
                onClick={() => void load()}
                disabled={loading}
              >
                Retry
              </button>
            </div>
          </section>
        ) : ins && !ins.hasPolicyTable ? (
          (() => {
            const isPersonalSpace =
              ins.spaceKey.startsWith("~") || /personal Confluence space/i.test(ins.error ?? "");
            return (
              <section className="sg-card">
                <h2>
                  {isPersonalSpace
                    ? "Personal space cannot govern approvals"
                    : "No SignetGate policy table on this page"}
                </h2>
                <p className="sg-muted">
                  {isPersonalSpace
                    ? ins.error
                    : ins.error
                      ? `Could not parse policy table: ${ins.error}`
                      : "Add a Clause | Field | Operator | Value table to enforce this page across Jira approvals."}
                </p>
                {!isPersonalSpace && (
                  <div className="sg-setup-actions sg-mt-12">
                    <button
                      type="button"
                      className="sg-btn sg-btn-primary"
                      onClick={() => void handleInsertTables()}
                      disabled={inserting}
                    >
                      {inserting ? "Adding policy tables…" : "Insert sample policy tables"}
                    </button>
                  </div>
                )}
              </section>
            );
          })()
        ) : ins ? (
          <>
            <section className="sg-card">
              <div className="sg-melange-header">
                <div>
                  <h2>Linked Jira blast radius</h2>
                  <p className="sg-melange-caption">
                    Live check of Jira issues governed by this policy
                  </p>
                </div>
                <span className="sg-readonly-note">
                  {data?.totalLinkedCount && data.totalLinkedCount > data.affectedIssues.length
                    ? `Showing ${data.affectedIssues.length} of ${data.totalLinkedCount} linked`
                    : `${data?.affectedIssues.length ?? 0} linked`}
                </span>
              </div>

              {data && data.affectedIssues.length > 0 ? (
                <ul className="sg-blast-list">
                  {data.affectedIssues.map((item) => (
                    <li key={item.key} className={`sg-blast-row is-${item.verdict}`}>
                      <div className="sg-blast-top">
                        {siteOrigin ? (
                          <a
                            className="sg-anchor sg-blast-key"
                            href={`${siteOrigin}/browse/${encodeURIComponent(item.key)}`}
                            onClick={(e) => {
                              e.preventDefault();
                              void openJiraIssue(item.key, e.currentTarget);
                            }}
                          >
                            {item.key} ↗
                          </a>
                        ) : (
                          <strong>{item.key}</strong>
                        )}
                        <span className={`sg-scent-verdict sg-scent-${item.verdict}`}>
                          {VERDICT_LABEL[item.verdict]}
                        </span>
                      </div>
                      <div className="sg-blast-title">{item.title}</div>
                      {item.witnesses.length > 0 && (
                        <div className="sg-blast-detail">
                          {item.witnesses
                            .map(
                              (w) =>
                                `${w.clauseId}: ${formatFieldLabel(w.field)} is ${formatScalar(w.field, w.actual)} (requires ${formatOperatorPhrase(w.op)} ${formatScalar(w.field, w.expected)})`,
                            )
                            .join(" · ")}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sg-muted">
                  No linked Jira tickets found yet. Link this page from a Jira issue to track live
                  impact here.
                </p>
              )}
            </section>

            <section className="sg-card">
              <h2>Policy rule diagnostics</h2>
              {ins.shadowedClauseIds.length > 0 && (
                <div className="sg-action-callout is-stale">
                  <strong>Superseded rules:</strong> {ins.shadowedClauseIds.join(", ")} — already
                  covered by a stricter rule on the same field.
                </div>
              )}
              {ins.orphanedEscalations.length > 0 && (
                <div className="sg-action-callout is-blocked">
                  <strong>Missing approver assignment:</strong>{" "}
                  {ins.orphanedEscalations.map(formatCapabilityLabel).join(", ")} has no assigned
                  approver group in the policy.
                </div>
              )}
              {ins.retiredClauseIds.length > 0 && (
                <div className="sg-action-callout is-stale">
                  <strong>Retired rules from prior versions:</strong>{" "}
                  {ins.retiredClauseIds.join(", ")} (references on tickets are flagged
                  automatically).
                </div>
              )}
              <ul className="sg-clause-mini-list">
                {ins.clauses.map((c: PolicyClause) => (
                  <li key={c.id} className="sg-clause-mini-row">
                    <strong>{c.id}</strong>
                    <span>
                      {formatFieldLabel(c.field)} {formatOperatorPhrase(c.op)}{" "}
                      {formatScalar(c.field, c.value)}
                    </span>
                    {c.escalation && (
                      <span className="sg-escalation-tag">
                        {formatCapabilityLabel(c.escalation)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <details className="sg-proof-drawer">
              <summary className="sg-proof-summary">
                <span>Technical provenance (for auditors) · Policy v{ins.version}</span>
                <span className="sg-proof-latency">Show details</span>
              </summary>
              <dl className="sg-kv sg-mt-12">
                <dt>Policy rules digest (SHA-256)</dt>
                <dd>
                  <code>{ins.currentDigest.slice(0, 16) || "n/a"}</code>
                </dd>
                {ins.previousDigest && (
                  <>
                    <dt>Previous version digest (v{ins.previousVersion})</dt>
                    <dd>
                      <code>{ins.previousDigest.slice(0, 16)}</code>
                    </dd>
                  </>
                )}
                <dt>Raw clause field keys</dt>
                <dd>
                  <code>
                    {ins.clauses.map((c: PolicyClause) => `${c.id}:${c.field}`).join(", ") ||
                      "none"}
                  </code>
                </dd>
              </dl>
            </details>
          </>
        ) : null}
      </main>

      <LiveAnnouncer polite={polite} assertive={assertive} />
    </div>
  );
}
