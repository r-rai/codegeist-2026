import { useEffect, useMemo, useRef, useState } from 'react';
import {
  verify,
  type Approval,
  type PolicyClause,
  type Scalar,
  type Scenario,
  type SeedFile,
  type VerificationReport,
  type Verdict,
} from '@signet/engine';
import rawSeed from '../../seed/demo-data.json';

type ForgeBridge = typeof import('@forge/bridge');

const seed = rawSeed as unknown as SeedFile;

const STAGES = ['Digest', 'Clauses', 'Capabilities', 'Honeychecker', 'Verdict'] as const;

interface PanelPayload {
  report: VerificationReport;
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

interface ProbeEntry {
  ok: boolean;
  status: number | null;
  elapsedMs: number;
  error?: string;
}

interface ProbeSummary {
  probedAt: string;
  authMode?: string;
  issueKey?: string | null;
  jiraMyself: ProbeEntry;
  jiraIssue?: ProbeEntry;
  confluenceSpaces: ProbeEntry;
  confluencePages?: ProbeEntry;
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
    headline: 'No governing policy version is linked or available.',
  },
};

function currentClausesFor(scenario: Scenario): PolicyClause[] {
  const sorted = [...scenario.policy.versions].sort((a, b) => a.version - b.version);
  return sorted.length > 0 ? sorted[sorted.length - 1].clauses : [];
}

async function detectForgeContext(): Promise<{
  inForge: boolean;
  issueKey?: string;
  bridge?: ForgeBridge;
}> {
  if (typeof window === 'undefined' || window.self === window.top) {
    return { inForge: false };
  }
  try {
    const bridge = await import('@forge/bridge');
    const ctx = await Promise.race([
      bridge.view.getContext(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 300)),
    ]);
    if (ctx && typeof ctx === 'object') {
      const ext = (ctx as { extension?: { issue?: { key?: string } } }).extension;
      return { inForge: true, issueKey: ext?.issue?.key, bridge };
    }
  } catch {
    // Outside Atlassian iframe: enter local Demo Mode cleanly.
  }
  return { inForge: false };
}

export default function App() {
  const [mode, setMode] = useState<'detecting' | 'forge' | 'demo'>('detecting');
  const [selectedId, setSelectedId] = useState<string>(seed.scenarios[0].id);
  const [panelData, setPanelData] = useState<PanelPayload | null>(null);
  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
  const [probe, setProbe] = useState<ProbeSummary | null>(null);
  const [probeLoading, setProbeLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bridgeRef = useRef<ForgeBridge | null>(null);

  const activeSeedScenario = useMemo(
    () => seed.scenarios.find((s) => s.id === selectedId) ?? seed.scenarios[0],
    [selectedId],
  );

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const { inForge, issueKey, bridge } = await detectForgeContext();
      if (cancelled) return;

      if (inForge && bridge) {
        bridgeRef.current = bridge;
        setMode('forge');
        setActiveStageIdx(1);
        try {
          const res = (await bridge.invoke('verifyIssue', { issueKey })) as PanelPayload;
          if (!cancelled) {
            setPanelData(res);
            setActiveStageIdx(STAGES.length - 1);
          }
          return;
        } catch (err) {
          if (!cancelled) {
            setErrorMsg(err instanceof Error ? err.message : String(err));
          }
        }
      }

      setMode('demo');
      setActiveStageIdx(1);
      const report = await verify(activeSeedScenario.request, activeSeedScenario.policy, {
        fallbackUsed: true,
      });
      if (!cancelled) {
        setPanelData({
          report,
          scenario: {
            id: activeSeedScenario.id,
            narrative: activeSeedScenario.narrative,
            title: activeSeedScenario.request.title,
            policyTitle: activeSeedScenario.policy.title,
            payload: activeSeedScenario.request.payload,
            approvals: activeSeedScenario.request.approvals,
            clauses: currentClausesFor(activeSeedScenario),
          },
        });
        setActiveStageIdx(STAGES.length - 1);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  async function selectScenario(scenario: Scenario) {
    setSelectedId(scenario.id);
    setActiveStageIdx(1);
    setErrorMsg(null);

    if (mode === 'forge' && bridgeRef.current) {
      try {
        const res = (await bridgeRef.current.invoke('verifyIssue', {
          issueKey: scenario.id,
        })) as PanelPayload;
        setPanelData(res);
        setActiveStageIdx(STAGES.length - 1);
        return;
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    }

    const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
    setPanelData({
      report,
      scenario: {
        id: scenario.id,
        narrative: scenario.narrative,
        title: scenario.request.title,
        policyTitle: scenario.policy.title,
        payload: scenario.request.payload,
        approvals: scenario.request.approvals,
        clauses: currentClausesFor(scenario),
      },
    });
    setActiveStageIdx(STAGES.length - 1);
  }

  async function runCapabilityProbe() {
    if (mode !== 'forge' || !bridgeRef.current) return;
    setProbeLoading(true);
    try {
      const res = (await bridgeRef.current.invoke('probeCapabilities')) as ProbeSummary;
      setProbe(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setProbeLoading(false);
    }
  }

  const report = panelData?.report;
  const scenario = panelData?.scenario;
  const verdict: Verdict = report?.verdict ?? 'unverified';
  const verdictMeta = VERDICT_META[verdict];

  return (
    <div className="sg-shell">
      <header className="sg-topbar">
        <div className="sg-brand">
          <span className="sg-mark" aria-hidden="true" />
          <div>
            <h1>SignetGate</h1>
            <p className="sg-subtitle">
              Deterministic Approval &amp; Policy Verification Kernel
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
          {report && (
            <span className="sg-pill sg-pill-latency" title="Kernel execution time">
              {report.latencyMs.toFixed(2)} ms
            </span>
          )}
        </div>
      </header>

      {mode !== 'forge' && (
        <nav className="sg-switcher" aria-label="Demo scenarios">
          {seed.scenarios.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`sg-tab ${selectedId === s.id ? 'is-active' : ''}`}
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
          <section className={`sg-verdict sg-vsup-${verdict}`}>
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
          </section>

          <div className="sg-grid">
            <section className="sg-card">
              <h3>NetPlumber Clause Witnesses</h3>
              {report.policyDiffProof.witnesses.length === 0 ? (
                <p className="sg-muted">No active policy clauses violated.</p>
              ) : (
                <ul className="sg-witness-list">
                  {report.policyDiffProof.witnesses.map((w) => (
                    <li key={w.clauseId} className="sg-witness-item">
                      <div className="sg-witness-top">
                        <strong>{w.clauseId}</strong>
                        <span className="sg-anchor">#{w.anchor}</span>
                        <span
                          className={`sg-endorse ${
                            w.endorsed ? 'is-endorsed' : 'is-unendorsed'
                          }`}
                        >
                          {w.endorsed ? 'Endorsed' : 'Unendorsed'}
                        </span>
                      </div>
                      <div className="sg-witness-math">
                        <span>
                          Expected: <code>{w.field} {w.op} {String(w.expected)}</code>
                        </span>
                        <span>
                          Actual: <code>{w.actual === null ? 'missing' : String(w.actual)}</code>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {report.policyDiffProof.shadowedClauseIds.length > 0 && (
                <p className="sg-subnote">
                  Shadowed clauses:{' '}
                  <code>{report.policyDiffProof.shadowedClauseIds.join(', ')}</code>
                </p>
              )}
            </section>

            <section className="sg-card">
              <h3>Flume DIFC Capabilities &amp; Honeychecker</h3>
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
                    : 'None required'}
                </dd>
                <dt>Honeychecker Alarm</dt>
                <dd>
                  {report.honeyReport.tripped
                    ? `TRIPPED — retired clause(s): ${report.honeyReport.retiredClauseIds.join(', ')}`
                    : 'Clear (no retired clauses cited)'}
                </dd>
              </dl>
            </section>

            <section className="sg-card">
              <h3>Adapton Staleness &amp; Early-Cutoff</h3>
              <p className="sg-policy-title">{scenario.policyTitle}</p>
              <dl className="sg-kv">
                <dt>Policy Versions</dt>
                <dd>
                  Approved v{report.stalenessProof.approvedVersion} → Current v
                  {report.stalenessProof.currentVersion}
                </dd>
                <dt>Staleness Status</dt>
                <dd>
                  {report.stalenessProof.earlyCutoff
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
            </section>

            <section className="sg-card">
              <h3>Request Payload</h3>
              <dl className="sg-kv">
                {Object.entries(scenario.payload).map(([k, v]) => (
                  <div key={k} className="sg-kv-row">
                    <dt>{k}</dt>
                    <dd>
                      <code>{String(v)}</code>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          {mode === 'forge' && (
            <section className="sg-card sg-probe-card">
              <div className="sg-probe-head">
                <h3>Atlassian REST Capability Probe</h3>
                <button
                  type="button"
                  className="sg-btn"
                  onClick={() => void runCapabilityProbe()}
                  disabled={probeLoading}
                >
                  {probeLoading ? 'Probing...' : 'Probe Live APIs'}
                </button>
              </div>
              {probe && (
                <pre className="sg-probe-pre">{JSON.stringify(probe, null, 2)}</pre>
              )}
            </section>
          )}
        </main>
      ) : (
        <div className="sg-loading">Running deterministic verification...</div>
      )}
    </div>
  );
}
