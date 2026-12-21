import {
  type ApprovalRequest,
  findShadowedClauseIds,
  type PolicyClause,
  type PolicyDoc,
  type Verdict,
  type VerificationReport,
  verify,
} from "@signet/engine";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { formatFieldLabel, formatOperatorPhrase, formatScalar } from "../../../src/presentation";
import { VERDICT_LABEL, VERDICT_ORDER, VerdictIndicator } from "./VerdictIndicator";

/**
 * Interactive What-if simulator (Scented Widgets: Willett, Heer & Agrawala, InfoVis 2007).
 * Every bar and preview runs the real deterministic verify() kernel in-browser; nothing is written to Jira.
 */
const BINS = 72;
const ORDERING = new Set(["<", "<=", ">", ">="]);

interface Props {
  request: ApprovalRequest;
  policy: PolicyDoc;
  report: VerificationReport;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface Sample {
  bin?: number;
  value: number;
  verdict: Verdict;
  violated: string[];
}

const fmt = (n: number, field?: string) =>
  formatScalar(field ?? "", n, { maximumFractionDigits: 4 });

function currentClauses(policy: PolicyDoc) {
  const v = [...policy.versions].sort((a, b) => a.version - b.version);
  return v.length > 0 ? v[v.length - 1].clauses : [];
}

/** Pick the tightest non-shadowed numeric ordering threshold (nudged inside strict `<` / `>`). */
function pickBindingTestLimit(
  thresholds: PolicyClause[],
  shadowedIds: Set<string>,
): number | undefined {
  const active = thresholds.filter((c) => ORDERING.has(c.op) && typeof c.value === "number");
  const nonShadowed = active.filter((c) => !shadowedIds.has(c.id));
  const pool = nonShadowed.length > 0 ? nonShadowed : active;
  if (pool.length === 0) return undefined;

  const uppers = pool.filter((c) => c.op === "<=" || c.op === "<");
  const lowers = pool.filter((c) => c.op === ">=" || c.op === ">");
  const pick = (c: PolicyClause) => {
    const v = c.value as number;
    const step =
      Number.isInteger(v) && Math.abs(v) >= 10
        ? 1
        : Math.max(0.01, Number((Math.abs(v) * 0.01).toFixed(4)));
    if (c.op === "<") return v - step;
    if (c.op === ">") return v + step;
    return v;
  };
  if (uppers.length > 0) {
    return uppers.map(pick).reduce((a, b) => Math.min(a, b));
  }
  return lowers.map(pick).reduce((a, b) => Math.max(a, b));
}

async function run(
  request: ApprovalRequest,
  policy: PolicyDoc,
  field: string,
  value: number,
  fallbackUsed: boolean,
) {
  const r = await verify({ ...request, payload: { ...request.payload, [field]: value } }, policy, {
    fallbackUsed,
  });
  return {
    value,
    verdict: r.verdict,
    violated: r.policyDiffProof.witnesses.map((w) => w.clauseId),
  };
}

export function ScentedCounterfactual({ request, policy, report, open, onOpenChange }: Props) {
  const rawUid = useId();
  const safeUid = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");
  const blockedPatternId = `sg-scent-pat-blocked-${safeUid}`;
  const stalePatternId = `sg-scent-pat-stale-${safeUid}`;
  const clauses = currentClauses(policy);
  const shadowedSet = useMemo(() => new Set(findShadowedClauseIds(clauses)), [clauses]);
  const fields = useMemo(
    () => [
      ...new Set(
        clauses
          .filter(
            (c) =>
              ORDERING.has(c.op) &&
              typeof c.value === "number" &&
              typeof request.payload[c.field] === "number",
          )
          .map((c) => c.field),
      ),
    ],
    [clauses, request.payload],
  );
  const violatedFields = useMemo(
    () => new Set(report.policyDiffProof.witnesses.map((w) => w.field)),
    [report.policyDiffProof.witnesses],
  );
  const defaultField = fields.find((f) => violatedFields.has(f)) ?? fields[0];
  const [selectedField, setSelectedField] = useState<string | undefined>(defaultField);

  useEffect(() => {
    if (request.key) setSelectedField(defaultField);
  }, [defaultField, request.key]);

  const field = selectedField && fields.includes(selectedField) ? selectedField : defaultField;
  const actual = field ? (request.payload[field] as number) : 0;
  const thresholds = useMemo(
    () =>
      clauses.filter((c) => c.field === field && ORDERING.has(c.op) && typeof c.value === "number"),
    [clauses, field],
  );
  const hasDecimal = useMemo(
    () =>
      !Number.isInteger(actual) ||
      thresholds.some((c) => typeof c.value === "number" && !Number.isInteger(c.value)),
    [actual, thresholds],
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
  const fromPos = useCallback(
    (p: number) => {
      const v = linear
        ? lo + p * (hi - lo)
        : Math.exp(Math.log(lo) + p * (Math.log(hi) - Math.log(lo)));
      return !hasDecimal && (linear || v >= 1) ? Math.round(v) : Number(v.toPrecision(4));
    },
    [lo, hi, linear, hasDecimal],
  );

  const [value, setValue] = useState(actual);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [preview, setPreview] = useState<Sample | null>(null);

  useEffect(() => {
    if (request.key || field) setValue(actual);
  }, [actual, field, request.key]);

  useEffect(() => {
    if (!field) return;
    let live = true;
    void Promise.all(
      Array.from({ length: BINS }, async (_, i) => ({
        ...(await run(request, policy, field, fromPos((i + 0.5) / BINS), report.fallbackUsed)),
        bin: i,
      })),
    ).then((s) => live && setSamples(s));
    return () => {
      live = false;
    };
  }, [request, policy, field, fromPos, report.fallbackUsed]);

  useEffect(() => {
    if (!field) return;
    let live = true;
    void run(request, policy, field, value, report.fallbackUsed).then((s) => live && setPreview(s));
    return () => {
      live = false;
    };
  }, [request, policy, field, value, report.fallbackUsed]);

  const baseId = useId();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  if (!field) return null;
  const fieldLabel = formatFieldLabel(field);
  const maxViolated = Math.max(1, ...samples.map((s) => s.violated.length));
  const changed = preview && preview.verdict !== report.verdict;
  const bindingLimit = pickBindingTestLimit(thresholds, shadowedSet);
  const tabId = (f: string) => `${baseId}-tab-${f.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const panelId = `${baseId}-panel`;
  const activeTabId = tabId(field);

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") {
      nextIndex = (index + 1) % fields.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index - 1 + fields.length) % fields.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = fields.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    const nextField = fields[nextIndex];
    setSelectedField(nextField);
    tabRefs.current[nextField]?.focus();
  }

  const panelBody = (
    <>
      <div className="sg-scent-track">
        <svg
          viewBox="0 0 1000 56"
          preserveAspectRatio="none"
          className="sg-scent-svg"
          aria-hidden="true"
        >
          <defs>
            <pattern id={blockedPatternId} width="8" height="4" patternUnits="userSpaceOnUse">
              <path
                d="M-2,4 l4,-4 M0,4 l8,-4 M6,4 l4,-4"
                className="sg-scent-pattern-stroke sg-scent-pattern-blocked"
                strokeWidth="1.5"
              />
            </pattern>
            <pattern id={stalePatternId} width="8" height="4" patternUnits="userSpaceOnUse">
              <ellipse
                cx="4"
                cy="2"
                rx="2.2"
                ry="1.15"
                className="sg-scent-pattern-fill sg-scent-pattern-stale"
              />
            </pattern>
          </defs>
          {samples.map((s) => {
            const idx = s.bin ?? 0;
            const h = 8 + (s.violated.length / maxViolated) * 40;
            const patternFill =
              s.verdict === "blocked"
                ? `url(#${blockedPatternId})`
                : s.verdict === "stale"
                  ? `url(#${stalePatternId})`
                  : undefined;
            return (
              <rect
                key={idx}
                x={(idx * 1000) / BINS + 1}
                y={52 - h}
                width={1000 / BINS - 2}
                height={h}
                fill={patternFill}
                className={`sg-scent-bar sg-scent-${s.verdict}`}
              />
            );
          })}
          {thresholds.map((c) => (
            <line
              key={c.id}
              x1={toPos(c.value as number) * 1000}
              x2={toPos(c.value as number) * 1000}
              y1="0"
              y2="56"
              className="sg-scent-threshold"
            />
          ))}
          <line
            x1={toPos(actual) * 1000}
            x2={toPos(actual) * 1000}
            y1="0"
            y2="56"
            className="sg-scent-actual"
          />
        </svg>
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(toPos(value) * 1000)}
          onChange={(e) => setValue(fromPos(Number(e.target.value) / 1000))}
          aria-label={`What-if ${fieldLabel}`}
          aria-valuetext={`${fmt(value, field)} — ${preview ? VERDICT_LABEL[preview.verdict] : ""}`}
          className="sg-scent-range"
        />
      </div>

      <ul className="sg-scent-legend">
        {thresholds.map((c) => (
          <li key={c.id}>
            <span className="sg-scent-key sg-scent-key-threshold" aria-hidden="true" /> {c.id}{" "}
            {formatOperatorPhrase(c.op)} {fmt(c.value as number, field)}
          </li>
        ))}
        <li>
          <span className="sg-scent-key sg-scent-key-actual" aria-hidden="true" /> current{" "}
          {fmt(actual, field)}
        </li>
        {VERDICT_ORDER.map((v) => (
          <li key={v}>
            <VerdictIndicator verdict={v} variant="swatch" showLabel />
          </li>
        ))}
      </ul>

      <div className="sg-scent-readout" aria-live="polite">
        <span className="sg-scent-value">
          {fieldLabel} = <strong>{fmt(value, field)}</strong>
        </span>
        {preview && (
          <span className={`sg-scent-verdict sg-scent-${preview.verdict}`}>
            {changed
              ? `${VERDICT_LABEL[report.verdict]} → ${VERDICT_LABEL[preview.verdict]}`
              : value !== actual
                ? `Still ${VERDICT_LABEL[preview.verdict].toLowerCase()}`
                : VERDICT_LABEL[preview.verdict]}
          </span>
        )}
        {preview && (
          <span className="sg-muted">
            {preview.violated.length > 0
              ? `Violated: ${preview.violated.join(", ")}`
              : preview.verdict === "blocked"
                ? "Numeric rules pass — blocked by retired rule or missing override"
                : "All clauses pass"}
          </span>
        )}
        <div className="sg-scent-actions">
          {bindingLimit !== undefined && (
            <button
              type="button"
              className="sg-btn sg-btn-secondary"
              onClick={() => setValue(bindingLimit)}
              disabled={value === bindingLimit}
            >
              Test limit ({fmt(bindingLimit, field)})
            </button>
          )}
          <button
            type="button"
            className="sg-btn sg-btn-secondary"
            onClick={() => setValue(actual)}
            disabled={value === actual}
          >
            Reset
          </button>
        </div>
      </div>
    </>
  );

  const inner = (
    <>
      <div className="sg-scented-head">
        <div>
          <h3>What-if simulator</h3>
          <p className="sg-scented-sub">
            Drag <code>{field}</code> to preview where the release verdict flips
          </p>
        </div>
        <span className="sg-readonly-note">Read-only preview</span>
      </div>

      {fields.length > 1 ? (
        <>
          <div className="sg-field-tabs" role="tablist" aria-label="Simulate numeric field">
            {fields.map((f, index) => {
              const isSelected = f === field;
              return (
                <button
                  key={f}
                  id={tabId(f)}
                  ref={(el) => {
                    tabRefs.current[f] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={panelId}
                  tabIndex={isSelected ? 0 : -1}
                  className={`sg-field-tab ${isSelected ? "is-active" : ""}`}
                  onClick={() => setSelectedField(f)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                >
                  {f}
                </button>
              );
            })}
          </div>
          <div id={panelId} role="tabpanel" aria-labelledby={activeTabId}>
            {panelBody}
          </div>
        </>
      ) : (
        panelBody
      )}
    </>
  );

  if (report.verdict === "verified") {
    return (
      <details
        className="sg-card sg-scented sg-scented-details"
        open={open}
        onToggle={onOpenChange ? (e) => onOpenChange(e.currentTarget.open) : undefined}
      >
        <summary className="sg-scented-summary">
          <span>What-if simulator</span>
          <span className="sg-readonly-note">Verified — optional preview</span>
        </summary>
        <div className="sg-scented-collapsed-body">{inner}</div>
      </details>
    );
  }

  return (
    <section className="sg-card sg-scented" aria-label="What-if simulator">
      {inner}
    </section>
  );
}
