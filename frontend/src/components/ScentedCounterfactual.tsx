import { useEffect, useMemo, useState } from 'react';
import {
  verify,
  type ApprovalRequest,
  type PolicyDoc,
  type VerificationReport,
  type Verdict,
} from '@signet/engine';

/**
 * Scented Widgets (Willett, Heer & Agrawala, InfoVis 2007): a read-only counterfactual slider over one
 * numeric payload field. A micro-histogram embedded in the track shows how many clauses each value
 * would violate and which verdict it would get, so the flip point is visible before anyone drags.
 * Every value is a real in-browser verify() run; nothing is written to Jira.
 */
const BINS = 96;
const ORDERING = new Set(['<', '<=', '>', '>=']);

interface Props {
  request: ApprovalRequest;
  policy: PolicyDoc;
  report: VerificationReport;
}

interface Sample {
  value: number;
  verdict: Verdict;
  violated: string[];
}

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });

function currentClauses(policy: PolicyDoc) {
  const v = [...policy.versions].sort((a, b) => a.version - b.version);
  return v.length > 0 ? v[v.length - 1].clauses : [];
}

async function run(request: ApprovalRequest, policy: PolicyDoc, field: string, value: number, fallbackUsed: boolean) {
  const r = await verify({ ...request, payload: { ...request.payload, [field]: value } }, policy, { fallbackUsed });
  return { value, verdict: r.verdict, violated: r.policyDiffProof.witnesses.map((w) => w.clauseId) };
}

export function ScentedCounterfactual({ request, policy, report }: Props) {
  const clauses = currentClauses(policy);
  // Numeric fields gated by an ordering clause; prefer a field that is currently violated.
  const fields = [
    ...new Set(
      clauses
        .filter((c) => ORDERING.has(c.op) && typeof c.value === 'number' && typeof request.payload[c.field] === 'number')
        .map((c) => c.field),
    ),
  ];
  const violatedFields = new Set(report.policyDiffProof.witnesses.map((w) => w.field));
  const field = fields.find((f) => violatedFields.has(f)) ?? fields[0];
  const actual = field ? (request.payload[field] as number) : 0;
  const thresholds = useMemo(
    () => clauses.filter((c) => c.field === field && typeof c.value === 'number'),
    [clauses, field],
  );

  // Log scale for positive values; fall back to linear [min - pad, max + pad] when any value <= 0.
  const { lo, hi, linear } = useMemo(() => {
    const vals = [actual, ...thresholds.map((c) => c.value as number)];
    if (vals.some((v) => v <= 0)) {
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const span = max - min;
      const pad = span > 0 ? span * 0.25 : Math.max(Math.abs(max) * 0.5, 10);
      return { lo: min - pad, hi: max + pad, linear: true };
    }
    return { lo: Math.min(...vals) / 4, hi: Math.max(...vals) * 2, linear: false };
  }, [actual, thresholds]);
  const toPos = (v: number) => {
    const raw = linear
      ? (v - lo) / Math.max(hi - lo, 1e-9)
      : (Math.log(Math.max(v, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
    return Math.min(1, Math.max(0, raw));
  };
  const fromPos = (p: number) => {
    const v = linear
      ? lo + p * (hi - lo)
      : Math.exp(Math.log(lo) + p * (Math.log(hi) - Math.log(lo)));
    return Number.isInteger(actual) && (linear || v >= 1) ? Math.round(v) : Number(v.toPrecision(4));
  };

  const [value, setValue] = useState(actual);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [preview, setPreview] = useState<Sample | null>(null);

  useEffect(() => setValue(actual), [actual, request.key]);

  useEffect(() => {
    if (!field) return;
    let live = true;
    void Promise.all(
      Array.from({ length: BINS }, (_, i) => run(request, policy, field, fromPos((i + 0.5) / BINS), report.fallbackUsed)),
    ).then((s) => live && setSamples(s));
    return () => {
      live = false;
    };
  }, [request, policy, field, lo, hi, linear, report.fallbackUsed]);

  useEffect(() => {
    if (!field) return;
    let live = true;
    void run(request, policy, field, value, report.fallbackUsed).then((s) => live && setPreview(s));
    return () => {
      live = false;
    };
  }, [request, policy, field, value, report.fallbackUsed]);

  if (!field) return null;
  const maxViolated = Math.max(1, ...samples.map((s) => s.violated.length));
  const changed = preview && preview.verdict !== report.verdict;

  return (
    <section className="sg-card sg-scented" aria-label="Counterfactual Policy Explorer">
      <div className="sg-scented-head">
        <h3>Counterfactual Policy Explorer</h3>
        <span className="sg-pill sg-pill-readonly">Counterfactual Preview — Read-Only</span>
      </div>
      <p className="sg-muted">
        Drag <code>{field}</code> to see where the verdict flips. Each bar is a real <code>verify()</code> run: height =
        clauses violated, colour = verdict.
      </p>

      <div className="sg-scent-track">
        <svg viewBox="0 0 1000 64" preserveAspectRatio="none" className="sg-scent-svg" aria-hidden="true">
          {samples.map((s, i) => {
            const h = 10 + (s.violated.length / maxViolated) * 44;
            return (
              <rect
                key={i}
                x={(i * 1000) / BINS + 1}
                y={60 - h}
                width={1000 / BINS - 2}
                height={h}
                className={`sg-scent-bar sg-scent-${s.verdict}`}
              />
            );
          })}
          {thresholds.map((c) => (
            <line key={c.id} x1={toPos(c.value as number) * 1000} x2={toPos(c.value as number) * 1000} y1="0" y2="64" className="sg-scent-threshold" />
          ))}
          <line x1={toPos(actual) * 1000} x2={toPos(actual) * 1000} y1="0" y2="64" className="sg-scent-actual" />
        </svg>
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(toPos(value) * 1000)}
          onChange={(e) => setValue(fromPos(Number(e.target.value) / 1000))}
          aria-label={`Counterfactual ${field}`}
          aria-valuetext={`${fmt(value)} — ${preview?.verdict ?? ''}`}
          className="sg-scent-range"
        />
      </div>
      <ul className="sg-scent-legend">
        {thresholds.map((c) => (
          <li key={c.id}>
            <span className="sg-scent-key sg-scent-key-threshold" /> {c.id} {c.op} {fmt(c.value as number)}
          </li>
        ))}
        <li>
          <span className="sg-scent-key sg-scent-key-actual" /> actual {fmt(actual)}
        </li>
      </ul>

      <div className="sg-scent-readout" aria-live="polite">
        <span>
          {field} = <strong>{fmt(value)}</strong>
        </span>
        {preview && (
          <span className={`sg-scent-verdict sg-scent-${preview.verdict}`}>
            {report.verdict.toUpperCase()} → {preview.verdict.toUpperCase()}
            {changed ? ' (flips)' : ''}
          </span>
        )}
        {preview && (
          <span className="sg-muted">
            {preview.violated.length > 0 ? `still violated: ${preview.violated.join(', ')}` : 'no clause violated'}
          </span>
        )}
        <button type="button" className="sg-btn sg-btn-refresh" onClick={() => setValue(actual)} disabled={value === actual}>
          Reset to Actual
        </button>
      </div>
    </section>
  );
}
