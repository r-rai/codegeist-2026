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
import { formatEscalationBrief } from '../../src/summary';

type ForgeBridge = typeof import('@forge/bridge');

const seed = rawSeed as unknown as SeedFile;

// Stage 1 covers the Jira/Confluence fetch; the kernel stages finish together in well under 1 ms.
const STAGES = ['Hydrate', 'Digest', 'Clauses', 'DIFC & Honeychecker', 'Verdict'] as const;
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
    label: 'VERIFIED',
    headline: 'All active policy clauses and DIFC capabilities satisfied.',
  },
  stale: {
    label: 'STALE',
    headline: 'Policy semantics changed after approval — re-verification required.',
  },
  blocked: {
    label: 'BLOCKED',
    headline: 'Release gated — policy violation, missing capability, or retired clause detected.',
  },
  unverified: {
    label: 'UNVERIFIED',
    headline: 'No governing policy version linked or zero approvals recorded.',
  },
};

function currentClausesFor(scenario: Scenario): PolicyClause[] {
  const sorted = [...scenario.policy.versions].sort((a, b) => a.version - b.version);
  return sorted.length > 0 ? sorted[sorted.length - 1].clauses : [];
}

function findFallbackScenario(id = FALLBACK_SCENARIO_ID): Scenario {
  const s = seed.scenarios.find((x) => x.id === id);
  if (!s) throw new Error(`seed scenario ${id} missing from seed/demo-data.json`);
  return s;
}

/** Turn a resolver rejection into the panel's fallbackReason; a consent failure gets the same actionable text as the Rovo action. */
function fallbackReasonOf(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return /authenticat|consent|allow access/i.test(msg)
    ? 'Forge user consent required: click Allow access on this panel (or reload the issue) to read live data'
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
  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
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
      if (isEmbeddedIframe()) {
        // Inside Jira iframe: stay in Forge mode and surface stage 1 immediately (<300ms).
        setMode('forge');
        setActiveStageIdx(0);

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
            setActiveStageIdx(STAGES.length - 1);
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
            setActiveStageIdx(STAGES.length - 1);
          }
        }
        return;
      }

      setMode('demo');
      setActiveStageIdx(0);
      const demoPayload = await buildSeedPayload(activeSeedScenario);
      if (!cancelled && seq === reqSeqRef.current) {
        setPanelData(demoPayload);
        setActiveStageIdx(STAGES.length - 1);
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
    setActiveStageIdx(0);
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
      setActiveStageIdx(STAGES.length - 1);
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
      setActiveStageIdx(STAGES.length - 1);
    } finally {
      if (seq === reqSeqRef.current) setRefreshing(false);
    }
  }

  async function selectScenario(scenario: Scenario) {
    if (mode === 'forge' && !panelData?.report.fallbackUsed) return;
    const seq = ++reqSeqRef.current;
    setSelectedId(scenario.id);
    setActiveStageIdx(0);

    // In the Jira panel the switcher only appears on a Recorded Run: keep why this issue has no live verdict.
    const payload = await buildSeedPayload(
      scenario,
      mode === 'forge'
        ? { requestedKey: panelData?.requestedKey, fallbackReason: panelData?.fallbackReason }
        : undefined,
    );
    if (seq !== reqSeqRef.current) return;
    setPanelData(payload);
    setActiveStageIdx(STAGES.length - 1);
  }

  function openPolicy(url: string) {
    // Custom UI iframes must navigate through the bridge; Demo Mode uses a normal new tab.
    if (bridgeRef.current) void bridgeRef.current.router.open(url);
    else window.open(url, '_blank', 'noopener');
  }

  function markCopied() {
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    setCopied(true);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  }

  function copyBrief() {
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
    // execCommand runs synchronously inside the click gesture, so it works in the Jira iframe
    // without clipboard-write permission; the async Clipboard API is only a backup.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) {
      markCopied();
    } else {
      void navigator.clipboard?.writeText(text).then(markCopied, () => undefined);
    }
  }

  const report = panelData?.report;
  const scenario = panelData?.scenario;
  const verdict: Verdict = report?.verdict ?? 'unverified';
  const verdictMeta = VERDICT_META[verdict];
  const isSketchyVerdict = verdict === 'stale' || verdict === 'unverified';
  const isSketchyStaleness =
    Boolean(report?.stalenessProof.stale) || verdict === 'unverified';
  const showSwitcher = mode === 'demo' || (mode === 'forge' && Boolean(report?.fallbackUsed));
  const showRequestedKey = Boolean(
    report && panelData?.requestedKey && panelData.requestedKey !== report.key,
  );

  return (
    <div className="sg-shell">
      <header className="sg-topbar">
        <div className="sg-brand">
          <span className="sg-mark" aria-hidden="true" />
          <div>
            <h1>SignetGate</h1>
            <p className="sg-subtitle">
              Checks Jira approvals against the live Confluence policy before release
            </p>
          </div>
        </div>
        <div className="sg-badges">
          <span className="sg-pill sg-pill-env">
            {mode === 'forge' ? 'Atlassian Forge Panel' : 'Local Demo Mode'}
          </span>
          {report && (
            <span
              className={`sg-pill ${
                report.fallbackUsed ? 'sg-pill-recorded' : 'sg-pill-live'
              }`}
            >
              {report.fallbackUsed ? 'Recorded Run' : 'Live Atlassian'}
            </span>
          )}
          {report?.fallbackUsed && (panelData?.fallbackReason || showRequestedKey) && (
            <span
              className="sg-fallback-reason"
              title={panelData?.fallbackReason ?? undefined}
            >
              {showRequestedKey && `Requested ${panelData?.requestedKey} → ${report.key}`}
              {showRequestedKey && panelData?.fallbackReason ? ' · ' : ''}
              {panelData?.fallbackReason}
            </span>
          )}
          {report && (
            <span className="sg-pill sg-pill-latency" title="Kernel execution time (excludes Jira/Confluence fetch)">
              kernel {report.latencyMs.toFixed(2)} ms
            </span>
          )}
          {mode === 'forge' && (
            <button
              type="button"
              className="sg-btn sg-btn-refresh"
              onClick={() => void refreshLiveIssue()}
              disabled={refreshing || !panelData}
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          )}
        </div>
      </header>

      {mode === 'forge' && report?.fallbackUsed && (
        <div className="sg-callout" role="note">
          <strong>{panelData?.requestedKey ?? 'This issue'} has no live verdict yet.</strong> Below are the
          Recorded Run reference scenarios; pick one to explore. To verify this issue live, add a{' '}
          <code>Field | Value</code> table and a link to a Confluence page with a{' '}
          <code>Clause | Field | Operator | Value | Escalation | Section</code> table (see the README's Judge
          Setup), then click Refresh.
        </div>
      )}

      {showSwitcher && (
        <nav className="sg-switcher" aria-label={mode === 'demo' ? 'Demo scenarios' : 'Recorded Run reference scenarios'}>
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

      <section className="sg-stages" aria-label="Verification pipeline stages">
        {STAGES.map((stage, idx) => (
          <div
            key={stage}
            className={`sg-stage ${idx <= activeStageIdx ? 'is-done' : ''}`}
          >
            <span className="sg-stage-index">{idx + 1}</span>
            <span>{stage}</span>
          </div>
        ))}
      </section>

      {errorMsg && (
        <div className="sg-alert" role="alert">
          Resolver notice: {errorMsg}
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
                    <span className="sg-ba-label">Before (Human Approvals)</span>
                    <strong>{scenario.approvals.length} Approved</strong>
                  </div>
                  <span className="sg-ba-arrow" aria-hidden="true">
                    →
                  </span>
                  <div className="sg-ba-box">
                    <span className="sg-ba-label">After (SignetGate)</span>
                    <strong>{verdictMeta.label}</strong>
                  </div>
                </div>
              </div>
              <p className="sg-verdict-copy">{verdictMeta.headline}</p>
              <p className="sg-narrative">{scenario.narrative}</p>
              {scenario.approvals.length > 0 && (
                <ul className="sg-approvals" aria-label="Recorded approvals">
                  {scenario.approvals.map((a, i) => (
                    <li key={`${a.approver}-${i}`} className="sg-approval-chip">
                      <span aria-hidden="true">✓</span> {a.approver} ·{' '}
                      {a.policyVersion > 0 ? `approved on v${a.policyVersion}` : 'approved before the loaded policy history'} ·{' '}
                      {a.capabilities.length > 0 ? `holds ${a.capabilities.join(', ')}` : 'holds no capabilities'}
                    </li>
                  ))}
                </ul>
              )}
              {(verdict === 'blocked' || verdict === 'stale') && (
                <button type="button" className="sg-btn sg-btn-brief" onClick={copyBrief}>
                  {copied ? 'Copied' : 'Copy Escalation Brief'}
                </button>
              )}
            </SketchyFrame>
          </section>

          <div className="sg-grid">
            <MelangeFold
              witnesses={report.policyDiffProof.witnesses}
              clauses={scenario.clauses}
              shadowedClauseIds={report.policyDiffProof.shadowedClauseIds}
              policyTitle={scenario.policyTitle}
              payload={scenario.payload}
              issueKey={report.key}
              policyPageUrl={panelData?.policyPageUrl}
              onOpenAnchor={openPolicy}
            />

            <section className="sg-card">
              <h3>Approver authority &amp; retired clauses <span className="sg-mech">Flume DIFC + Honeychecker</span></h3>
              <dl className="sg-kv">
                <dt>DIFC Flow Status</dt>
                <dd>{report.difcProof.ok ? 'Valid' : 'Missing Endorsement'}</dd>
                <dt>Missing D+ Capabilities</dt>
                <dd>
                  {report.difcProof.missingPlus.length > 0
                    ? report.difcProof.missingPlus.map((c) => `D+:${c}`).join(', ')
                    : 'None'}
                </dd>
                <dt>Missing D- Capabilities</dt>
                <dd>
                  {report.difcProof.missingMinus.length > 0
                    ? report.difcProof.missingMinus.map((c) => `D-:${c}`).join(', ')
                    : 'None'}
                </dd>
                <dt>Eligible Approver Groups</dt>
                <dd>
                  {report.difcProof.eligibleGroups.length > 0
                    ? report.difcProof.eligibleGroups.join(', ')
                    : report.difcProof.ok
                      ? 'None required'
                      : 'No holders listed in the policy Capability table'}
                </dd>
                <dt>Honeychecker Alarm</dt>
                <dd>
                  {report.honeyReport.tripped
                    ? `TRIPPED — retired clause(s): ${report.honeyReport.retiredClauseIds.join(', ')}`
                    : 'Clear (no retired clauses cited)'}
                </dd>
              </dl>
            </section>

            <section aria-label="Adapton Staleness and Early-Cutoff">
              <SketchyFrame
                enabled={isSketchyStaleness}
                seedKey={`${report.key}:staleness`}
                tone={verdict === 'unverified' ? 'unverified' : 'stale'}
                className="sg-card"
              >
                <h3>Was the policy edited since approval? <span className="sg-mech">Adapton early cutoff</span></h3>
                <p className="sg-policy-title">{scenario.policyTitle}</p>
                <dl className="sg-kv">
                  <dt>Policy Versions</dt>
                  <dd>
                    {scenario.approvals.length === 0
                      ? `No approvals recorded (Current v${report.stalenessProof.currentVersion})`
                      : `Approved v${report.stalenessProof.approvedVersion} → Current v${report.stalenessProof.currentVersion}`}
                  </dd>
                  <dt>Staleness Status</dt>
                  <dd>
                    {scenario.approvals.length === 0
                      ? 'No approvals recorded'
                      : report.stalenessProof.earlyCutoff
                        ? 'Early Cutoff (typo/prose edit — semantic digest identical)'
                        : report.stalenessProof.stale
                          ? 'STALE (semantic clause digest changed)'
                          : 'Current'}
                  </dd>
                  <dt>Approved Digest</dt>
                  <dd>
                    <code>{report.stalenessProof.approvedDigest.slice(0, 16) || 'n/a'}</code>
                  </dd>
                  <dt>Current Digest</dt>
                  <dd>
                    <code>{report.stalenessProof.currentDigest.slice(0, 16) || 'n/a'}</code>
                  </dd>
                </dl>
                {panelData?.versionsTruncated && (
                  <p className="sg-subnote">
                    Policy version history truncated to latest 20 revisions.
                  </p>
                )}
              </SketchyFrame>
            </section>

            <section className="sg-card sg-payload-card">
              <h3>Request Payload</h3>
              <dl className="sg-kv sg-kv-payload">
                {Object.entries(scenario.payload).map(([k, v]) => (
                  <div key={k} className="sg-kv-payload-item">
                    <dt>{k}</dt>
                    <dd>
                      <code>{String(v)}</code>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          {panelData?.input && (
            <ScentedCounterfactual request={panelData.input.request} policy={panelData.input.policy} report={report} />
          )}

        </main>
      ) : (
        <div className="sg-loading">Running deterministic verification...</div>
      )}
    </div>
  );
}
