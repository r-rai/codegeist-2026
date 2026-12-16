import { useEffect, useMemo, useRef, useState } from 'react';
import {
  verify,
  type Approval,
  type ApprovalRequest,
  type PolicyDoc,
  type PolicyClause,
  type Scalar,
  type Scenario,
  type SeedFile,
  type VerificationReport,
  type Verdict,
} from '@signet/engine';
import rawSeed from '../../seed/demo-data.json';
import { MelangeFold } from './components/MelangeFold';
import { SketchyFrame } from './components/SketchyFrame';
import { ScentedCounterfactual } from './components/ScentedCounterfactual';
import { QuickSetupCard } from './components/QuickSetupCard';
import { copyTextSafely } from './lib/clipboard';
import { formatEscalationBrief } from '../../src/summary';

type ForgeBridge = typeof import('@forge/bridge');

const seed = rawSeed as unknown as SeedFile;

const FORGE_CONTEXT_TIMEOUT_MS = 10_000;
const FALLBACK_SCENARIO_ID = 'FIN-408';

export interface PanelPayload {
  report: VerificationReport;
  requestedKey?: string;
  fallbackReason?: string;
  versionsTruncated?: boolean;
  policyPageUrl?: string;
  input?: { request: ApprovalRequest; policy: PolicyDoc };
  scenario: {
    id: string;
    narrative: string;
    title: string;
    policyTitle: string;
    payload: Record<string, Scalar>;
    approvals: Approval[];
    clauses: PolicyClause[];
  };
}

const VERDICT_META: Record<Verdict, { label: string; headline: string }> = {
  verified: {
    label: 'Verified',
    headline: 'All policy rules and approvals hold',
  },
  stale: {
    label: 'Stale',
    headline: 'Policy rules changed after sign-off; re-approval required',
  },
  blocked: {
    label: 'Blocked',
    headline: 'Hold release: breaks an active policy rule or lacks required override',
  },
  unverified: {
    label: 'Unverified',
    headline: 'No recorded approval on this ticket yet',
  },
};

const UPPER_ACRONYMS = new Set(['cfo', 'dpo', 'hr', 'eu', 'pto', 'sop', 'pii']);

function formatGroupName(name: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)+$/.test(name)) return name;
  return name
    .split('-')
    .map((word) => (UPPER_ACRONYMS.has(word) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
    .join(' ');
}

function formatPayloadValue(value: Scalar): string {
  return typeof value === 'number' ? value.toLocaleString('en-US') : value;
}

function currentClausesFor(scenario: Scenario): PolicyClause[] {
  const sorted = [...scenario.policy.versions].sort((a, b) => a.version - b.version);
  return sorted.length > 0 ? sorted[sorted.length - 1].clauses : [];
}

function findFallbackScenario(id = FALLBACK_SCENARIO_ID): Scenario {
  const s = seed.scenarios.find((x) => x.id === id);
  if (!s) throw new Error(`seed scenario ${id} missing from seed/demo-data.json`);
  return s;
}

function fallbackReasonOf(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return /authenticat|consent|allow access/i.test(msg)
    ? 'SignetGate needs your one-time permission to read Jira and Confluence as you: reload the issue and accept the Allow access prompt if Jira shows one, then click Refresh'
    : msg;
}

function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function getForgeContextWithTimeout(
  bridge: ForgeBridge,
  timeoutMs = FORGE_CONTEXT_TIMEOUT_MS,
): Promise<{ issueKey?: string }> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    const ctx = await Promise.race([
      bridge.view.getContext(),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`Forge view.getContext() timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
    if (!ctx || typeof ctx !== 'object') {
      throw new Error('Forge view.getContext() returned an empty context');
    }
    const ext = (ctx as { extension?: { issue?: { key?: string } } }).extension;
    return { issueKey: ext?.issue?.key };
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

async function buildSeedPayload(
  scenario: Scenario,
  opts?: { requestedKey?: string; fallbackReason?: string },
): Promise<PanelPayload> {
  const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
  return {
    report,
    requestedKey: opts?.requestedKey,
    fallbackReason: opts?.fallbackReason,
    input: { request: scenario.request, policy: scenario.policy },
    scenario: {
      id: scenario.id,
      narrative: scenario.narrative,
      title: scenario.request.title,
      policyTitle: scenario.policy.title,
      payload: scenario.request.payload,
      approvals: scenario.request.approvals,
      clauses: currentClausesFor(scenario),
    },
  };
}

export default function App() {
  const [mode, setMode] = useState<'detecting' | 'forge' | 'demo'>('detecting');
  const [selectedId, setSelectedId] = useState<string>(seed.scenarios[0].id);
  const [liveIssueKey, setLiveIssueKey] = useState<string | undefined>(undefined);
  const [panelData, setPanelData] = useState<PanelPayload | null>(null);
  const [loadingLive, setLoadingLive] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bridgeRef = useRef<ForgeBridge | null>(null);
  const reqSeqRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const activeSeedScenario = useMemo(
    () => seed.scenarios.find((s) => s.id === selectedId) ?? seed.scenarios[0],
    [selectedId],
  );

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const seq = ++reqSeqRef.current;
      setLoadingLive(true);
      if (isEmbeddedIframe()) {
        setMode('forge');
        let detectedKey: string | undefined;
        try {
          const bridge = await import('@forge/bridge');
          if (cancelled || seq !== reqSeqRef.current) return;
          bridgeRef.current = bridge;

          const ctx = await getForgeContextWithTimeout(bridge, FORGE_CONTEXT_TIMEOUT_MS);
          if (cancelled || seq !== reqSeqRef.current) return;
          detectedKey = ctx.issueKey;
          setLiveIssueKey(detectedKey);

          const res = (await bridge.invoke('verifyIssue', {
            issueKey: detectedKey,
          })) as PanelPayload;
          if (!cancelled && seq === reqSeqRef.current) {
            setPanelData(res);
          }
        } catch (err) {
          if (cancelled || seq !== reqSeqRef.current) return;
          const reason = fallbackReasonOf(err);
          setErrorMsg(reason);
          const fallbackPayload = await buildSeedPayload(findFallbackScenario(), {
            requestedKey: detectedKey,
            fallbackReason: reason,
          });
          if (!cancelled && seq === reqSeqRef.current) {
            setPanelData(fallbackPayload);
          }
        } finally {
          if (!cancelled && seq === reqSeqRef.current) setLoadingLive(false);
        }
        return;
      }

      setMode('demo');
      const demoPayload = await buildSeedPayload(activeSeedScenario);
      if (!cancelled && seq === reqSeqRef.current) {
        setPanelData(demoPayload);
        setLoadingLive(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshLiveIssue() {
    if (mode !== 'forge') return;
    const seq = ++reqSeqRef.current;
    setRefreshing(true);
    setErrorMsg(null);

    let targetKey = liveIssueKey ?? panelData?.requestedKey;
    try {
      const bridge = bridgeRef.current ?? (await import('@forge/bridge'));
      if (seq !== reqSeqRef.current) return;
      bridgeRef.current = bridge;

      if (!targetKey) {
        const ctx = await getForgeContextWithTimeout(bridge, FORGE_CONTEXT_TIMEOUT_MS);
        if (seq !== reqSeqRef.current) return;
        targetKey = ctx.issueKey;
        setLiveIssueKey(targetKey);
      }

      const res = (await bridge.invoke('verifyIssue', {
        issueKey: targetKey,
      })) as PanelPayload;
      if (seq !== reqSeqRef.current) return;
      setPanelData(res);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      const reason = fallbackReasonOf(err);
      setErrorMsg(reason);
      const fallbackPayload = await buildSeedPayload(findFallbackScenario(), {
        requestedKey: targetKey,
        fallbackReason: reason,
      });
      if (seq !== reqSeqRef.current) return;
      setPanelData(fallbackPayload);
    } finally {
      if (seq === reqSeqRef.current) setRefreshing(false);
    }
  }

  async function selectScenario(scenario: Scenario) {
    if (mode === 'forge' && !panelData?.report.fallbackUsed) return;
    const seq = ++reqSeqRef.current;
    setSelectedId(scenario.id);

    const payload = await buildSeedPayload(
      scenario,
      mode === 'forge'
        ? { requestedKey: panelData?.requestedKey, fallbackReason: panelData?.fallbackReason }
        : undefined,
    );
    if (seq !== reqSeqRef.current) return;
    setPanelData(payload);
  }

  function openPolicy(url: string) {
    if (bridgeRef.current) void bridgeRef.current.router.open(url);
    else window.open(url, '_blank', 'noopener');
  }

  async function copyBrief() {
    if (!panelData) return;
    const text = formatEscalationBrief(
      {
        title: panelData.scenario.title,
        policyTitle: panelData.scenario.policyTitle,
        requestedKey: panelData.requestedKey,
        fallbackReason: panelData.fallbackReason,
        policyPageUrl: panelData.policyPageUrl,
      },
      panelData.report,
    );
    const ok = await copyTextSafely(text);
    if (!ok) return;
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    setCopied(true);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  }

  const report = panelData?.report;
  const scenario = panelData?.scenario;
  const verdict: Verdict = report?.verdict ?? 'unverified';
  const verdictMeta = VERDICT_META[verdict];
  const isSketchyVerdict = verdict === 'stale' || verdict === 'unverified';
  const isSketchyStaleness = Boolean(report?.stalenessProof.stale) || verdict === 'unverified';
  const showSwitcher = mode === 'demo' || (mode === 'forge' && Boolean(report?.fallbackUsed));
  const showRequestedKey = Boolean(
    report && panelData?.requestedKey && panelData.requestedKey !== report.key,
  );
  const currentDigest = report?.stalenessProof.currentDigest ?? '';
  const approvedDigest = report?.stalenessProof.approvedDigest ?? '';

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
            <h1>SignetGate</h1>
            {mode !== 'forge' && (
              <p className="sg-subtitle">Live Confluence policy gate for Jira approvals</p>
            )}
          </div>
        </div>
        <div className="sg-header-actions">
          {report && (
            <span
              className={`sg-status-badge ${report.fallbackUsed ? 'is-recorded' : 'is-live'}`}
              title={
                showRequestedKey
                  ? `Requested ${panelData?.requestedKey} → ${report.key}${panelData?.fallbackReason ? ` · ${panelData.fallbackReason}` : ''}`
                  : panelData?.fallbackReason
              }
            >
              {report.fallbackUsed
                ? 'Recorded Run'
                : `Live · Policy v${report.stalenessProof.currentVersion}`}
            </span>
          )}
          {mode === 'forge' && (
            <button
              type="button"
              className="sg-btn sg-btn-secondary sg-btn-compact"
              onClick={() => void refreshLiveIssue()}
              disabled={refreshing || !panelData}
            >
              {refreshing ? 'Checking…' : 'Refresh'}
            </button>
          )}
        </div>
      </header>

      {(loadingLive || refreshing) && (
        <div className="sg-loading-bar" role="status" aria-live="polite">
          <span className="sg-loading-dot" aria-hidden="true" />
          <span>Checking Jira issue against linked Confluence policy…</span>
        </div>
      )}

      {mode === 'forge' && report?.fallbackUsed && (
        <QuickSetupCard
          requestedKey={panelData?.requestedKey}
          fallbackReason={panelData?.fallbackReason}
          defaultOpen
        />
      )}

      {showSwitcher && (
        <nav
          className="sg-switcher"
          aria-label={mode === 'demo' ? 'Demo scenarios' : 'Recorded Run reference scenarios'}
        >
          {seed.scenarios.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={panelData?.scenario.id === s.id}
              className={`sg-tab ${panelData?.scenario.id === s.id ? 'is-active' : ''}`}
              onClick={() => void selectScenario(s)}
            >
              <span className="sg-tab-key">{s.id}</span>
              <span className={`sg-dot sg-dot-${s.expectedVerdict}`} />
            </button>
          ))}
        </nav>
      )}

      {errorMsg && (
        <div className="sg-alert" role="alert">
          Notice: {errorMsg}
        </div>
      )}

      {report && scenario ? (
        <main className="sg-main">
          <section aria-label="Verification verdict">
            <SketchyFrame
              enabled={isSketchyVerdict}
              seedKey={report.key}
              tone={verdict === 'unverified' ? 'unverified' : 'stale'}
              className={`sg-verdict sg-vsup-${verdict}`}
            >
              <div className="sg-verdict-head">
                <div>
                  <span className="sg-verdict-tag">{verdictMeta.label}</span>
                  <h2>
                    {report.key}: {scenario.title}
                  </h2>
                </div>
                <div className="sg-before-after">
                  <div className="sg-ba-box">
                    <span className="sg-ba-label">Before</span>
                    <strong>{scenario.approvals.length} Approved</strong>
                  </div>
                  <span className="sg-ba-arrow" aria-hidden="true">
                    →
                  </span>
                  <div className="sg-ba-box">
                    <span className="sg-ba-label">SignetGate</span>
                    <strong>{verdictMeta.label}</strong>
                  </div>
                </div>
              </div>

              <p className="sg-verdict-copy">{verdictMeta.headline}</p>
              <p className="sg-narrative">{scenario.narrative}</p>

              {verdict === 'blocked' && report.difcProof.eligibleGroups.length > 0 && (
                <div className="sg-action-callout is-blocked">
                  <strong>Who can approve:</strong> {report.difcProof.eligibleGroups.map(formatGroupName).join(', ')}
                </div>
              )}

              {report.honeyReport.tripped && (
                <div className="sg-action-callout is-blocked">
                  <strong>Retired policy rule cited:</strong>{' '}
                  {report.honeyReport.retiredClauseIds.join(', ')} (superseded in policy v
                  {report.stalenessProof.currentVersion})
                </div>
              )}

              {report.stalenessProof.stale && (
                <div className="sg-action-callout is-stale">
                  <strong>Policy rules changed after sign-off:</strong> approved on v
                  {report.stalenessProof.approvedVersion} → current v
                  {report.stalenessProof.currentVersion}
                </div>
              )}

              {report.stalenessProof.earlyCutoff && (
                <div className="sg-action-callout is-verified">
                  <strong>Policy v{report.stalenessProof.approvedVersion} → v{report.stalenessProof.currentVersion} text edit only:</strong>{' '}
                  rules unchanged, approval stays valid
                </div>
              )}

              {scenario.approvals.length > 0 && (
                <ul className="sg-approvals" aria-label="Recorded approvals">
                  {scenario.approvals.map((a, i) => (
                    <li key={`${a.approver}-${i}`} className="sg-approval-chip">
                      <svg className="sg-check-icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path
                          d="M3.5 8.5l3 3 6-6.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>
                        {a.approver} ·{' '}
                        {a.policyVersion > 0
                          ? `Policy v${a.policyVersion}`
                          : 'Approved before policy history'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {(verdict === 'blocked' || verdict === 'stale') && (
                <button
                  type="button"
                  className="sg-btn sg-btn-primary sg-btn-brief"
                  onClick={() => void copyBrief()}
                >
                  {copied ? 'Copied to clipboard' : 'Copy escalation brief'}
                </button>
              )}
            </SketchyFrame>
          </section>

          <div className="sg-workspace-grid">
            <MelangeFold
              witnesses={report.policyDiffProof.witnesses}
              clauses={scenario.clauses}
              shadowedClauseIds={report.policyDiffProof.shadowedClauseIds}
              policyTitle={scenario.policyTitle}
              payload={scenario.payload}
              policyPageUrl={panelData?.policyPageUrl}
              onOpenAnchor={openPolicy}
            />

            {panelData?.input && (
              <ScentedCounterfactual
                request={panelData.input.request}
                policy={panelData.input.policy}
                report={report}
              />
            )}
          </div>

          <details className="sg-proof-drawer">
            <summary className="sg-proof-summary">
              <span>
                Technical proof · Policy v{report.stalenessProof.currentVersion} · SHA-256{' '}
                <code>{currentDigest.slice(0, 10) || 'n/a'}</code>
              </span>
              <span className="sg-proof-latency">{report.latencyMs.toFixed(2)} ms</span>
            </summary>

            <div className="sg-proof-grid">
              <section className="sg-card">
                <h3>Request payload</h3>
                <dl className="sg-kv sg-kv-payload">
                  {Object.entries(scenario.payload).map(([k, v]) => (
                    <div key={k} className="sg-kv-payload-item">
                      <dt>{k}</dt>
                      <dd>
                        <code>{formatPayloadValue(v)}</code>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="sg-card">
                <h3>Authority &amp; retired-rule check</h3>
                <dl className="sg-kv">
                  <dt>Endorsement status</dt>
                  <dd>{report.difcProof.ok ? 'Valid' : 'Missing override'}</dd>
                  <dt>Missing D+ capabilities</dt>
                  <dd>
                    {report.difcProof.missingPlus.length > 0
                      ? report.difcProof.missingPlus.map((c) => `D+:${c}`).join(', ')
                      : 'None'}
                  </dd>
                  <dt>Missing D- capabilities</dt>
                  <dd>
                    {report.difcProof.missingMinus.length > 0
                      ? report.difcProof.missingMinus.map((c) => `D-:${c}`).join(', ')
                      : 'None'}
                  </dd>
                  <dt>Eligible approvers</dt>
                  <dd>
                    {report.difcProof.eligibleGroups.length > 0
                      ? report.difcProof.eligibleGroups.map(formatGroupName).join(', ')
                      : report.difcProof.ok
                        ? 'None required'
                        : 'No holders listed in policy Capability table'}
                  </dd>
                  <dt>Retired clause check</dt>
                  <dd>
                    {report.honeyReport.tripped
                      ? `Tripped: ${report.honeyReport.retiredClauseIds.join(', ')}`
                      : 'Clear'}
                  </dd>
                </dl>
              </section>

              <SketchyFrame
                enabled={isSketchyStaleness}
                seedKey={`${report.key}:staleness`}
                tone={verdict === 'unverified' ? 'unverified' : 'stale'}
                className="sg-card"
              >
                <h3>Policy version &amp; SHA-256 digest</h3>
                <dl className="sg-kv">
                  <dt>Versions</dt>
                  <dd>
                    {scenario.approvals.length === 0
                      ? `No approvals recorded (Current v${report.stalenessProof.currentVersion})`
                      : `Approved v${report.stalenessProof.approvedVersion} → Current v${report.stalenessProof.currentVersion}`}
                  </dd>
                  <dt>Semantic state</dt>
                  <dd>
                    {scenario.approvals.length === 0
                      ? 'No approvals recorded'
                      : report.stalenessProof.earlyCutoff
                        ? 'Early cutoff (prose edit only)'
                        : report.stalenessProof.stale
                          ? 'Stale (clauses changed)'
                          : 'Current'}
                  </dd>
                  <dt>Approved digest</dt>
                  <dd>
                    <code>{approvedDigest.slice(0, 16) || 'n/a'}</code>
                  </dd>
                  <dt>Current digest</dt>
                  <dd>
                    <code>{currentDigest.slice(0, 16) || 'n/a'}</code>
                  </dd>
                </dl>
                {panelData?.versionsTruncated && (
                  <p className="sg-subnote">Showing latest 20 policy revisions</p>
                )}
              </SketchyFrame>
            </div>

            <p className="sg-provenance-line">
              Deterministic zero-LLM kernel, with ideas borrowed from Flume DIFC, NetPlumber, Honeywords and Adapton
            </p>
          </details>

          {mode === 'demo' && <QuickSetupCard defaultOpen={false} />}
        </main>
      ) : (
        <div className="sg-loading">Checking Jira issue against linked Confluence policy…</div>
      )}
    </div>
  );
}
