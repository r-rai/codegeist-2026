import type { ClauseWitness, PolicyClause, Scalar } from "@signet/engine";
import { clauseLink } from "../../../src/summary";
import { SketchyFrame } from "./SketchyFrame";

interface MelangeFoldProps {
  witnesses: ClauseWitness[];
  clauses: PolicyClause[];
  shadowedClauseIds: string[];
  policyTitle: string;
  payload: Record<string, Scalar>;
  policyPageUrl?: string;
  onOpenAnchor?: (url: string) => void;
}

function formatFieldScalar(field: string, value: Scalar): string {
  if (typeof value === "number") {
    const formatted = value.toLocaleString("en-US");
    return /_usd$/i.test(field) ? `$${formatted}` : formatted;
  }
  return value;
}

function formatFieldLabel(field: string): string {
  return field
    .replace(/_/g, " ")
    .replace(/\busd\b/i, "(USD)")
    .replace(/^./, (c) => c.toUpperCase());
}

function describeMismatchDelta(witness: ClauseWitness): string {
  if (witness.actual === null) {
    return "Missing field";
  }
  if (typeof witness.actual === "number" && typeof witness.expected === "number") {
    const diff = witness.actual - witness.expected;
    const absDiff = Math.abs(diff).toLocaleString("en-US");
    const prefix = /_usd$/i.test(witness.field) ? "$" : "";
    if (witness.op === "<" && witness.actual === witness.expected) {
      return `Must be < ${prefix}${witness.expected.toLocaleString("en-US")}`;
    }
    if (witness.op === ">" && witness.actual === witness.expected) {
      return `Must be > ${prefix}${witness.expected.toLocaleString("en-US")}`;
    }
    if (witness.op === "<=" || witness.op === "<") {
      if (witness.expected > 0 && witness.actual / witness.expected >= 2) {
        return `+${prefix}${absDiff} over (${(witness.actual / witness.expected).toFixed(1)}×)`;
      }
      return `+${prefix}${absDiff} over`;
    }
    if (witness.op === ">=" || witness.op === ">") {
      return `-${prefix}${absDiff} below`;
    }
    if (witness.op === "==") {
      return diff >= 0 ? `+${prefix}${absDiff} off` : `-${prefix}${absDiff} off`;
    }
    return "Equal (must differ)";
  }
  return `≠ ${formatFieldScalar(witness.field, witness.expected)}`;
}

function formatEscalationLabel(tag: string): string {
  return `Needs ${tag.replace(/-/g, " ")}`;
}

/**
 * Pleated side-by-side policy vs. ticket comparison (Elmqvist et al., CHI 2008 Mélange).
 * Presents business-readable clause vs. ticket deltas without exposing paper jargon in primary chrome.
 */
export function MelangeFold({
  witnesses,
  clauses,
  shadowedClauseIds,
  policyTitle,
  payload,
  policyPageUrl,
  onOpenAnchor,
}: MelangeFoldProps) {
  const clauseById = new Map(clauses.map((c) => [c.id, c]));
  const violated = new Set(witnesses.map((w) => w.clauseId));
  const passed = clauses.filter((c) => !violated.has(c.id));

  return (
    <section className="sg-card sg-melange-card" aria-label="Policy vs. ticket check">
      <div className="sg-melange-header">
        <div>
          <h3>Policy vs. ticket check</h3>
          <div className="sg-melange-title-row">
            <p className="sg-melange-caption">{policyTitle}</p>
            {policyPageUrl && onOpenAnchor && (
              <a
                className="sg-anchor"
                href={policyPageUrl}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenAnchor(policyPageUrl);
                }}
              >
                Open policy ↗
              </a>
            )}
          </div>
        </div>
        {witnesses.length > 0 && (
          <span className="sg-melange-count">
            {witnesses.length} {witnesses.length === 1 ? "mismatch" : "mismatches"}
          </span>
        )}
      </div>

      {witnesses.length === 0 ? (
        <p className="sg-muted">All policy clauses match this ticket</p>
      ) : (
        <ul className="sg-melange-list">
          {witnesses.map((w) => {
            const clause = clauseById.get(w.clauseId);
            const isMissing = w.actual === null;
            const delta = describeMismatchDelta(w);
            const anchor = w.anchor.trim();

            return (
              <li key={w.clauseId} className="sg-melange-li">
                <SketchyFrame
                  enabled={!w.endorsed}
                  seedKey={w.clauseId}
                  tone="blocked"
                  className={`sg-melange-row ${w.endorsed ? "is-endorsed" : "is-unendorsed"}`}
                >
                  <div className="sg-melange-face sg-melange-policy">
                    <div className="sg-melange-face-top">
                      <strong>{w.clauseId}</strong>
                      {policyPageUrl && onOpenAnchor ? (
                        <a
                          className="sg-anchor"
                          href={clauseLink(policyPageUrl, w.clauseId)}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenAnchor(clauseLink(policyPageUrl, w.clauseId));
                          }}
                        >
                          {anchor.length > 0 ? `#${anchor}` : `View ${w.clauseId} ↗`}
                        </a>
                      ) : (
                        anchor.length > 0 && <span className="sg-anchor">#{anchor}</span>
                      )}
                      <span
                        className={`sg-endorse ${w.endorsed ? "is-endorsed" : "is-unendorsed"}`}
                      >
                        {w.endorsed ? "Override signed" : "Needs override"}
                      </span>
                    </div>
                    <div className="sg-melange-expr">
                      <span className="sg-plane-label">Policy rule</span>
                      <code>
                        {w.op} {formatFieldScalar(w.field, w.expected)}
                      </code>
                    </div>
                    {clause?.escalation && !w.endorsed && (
                      <div className="sg-escalation-row">
                        <span
                          className="sg-escalation-tag"
                          title={`Required capability D+:${clause.escalation}`}
                        >
                          {formatEscalationLabel(clause.escalation)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div
                    className="sg-melange-crease"
                    role="img"
                    aria-label={`Mismatch delta: ${delta}`}
                  >
                    <svg
                      className="sg-crease-svg"
                      viewBox="0 0 36 68"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <polygon points="0,0 18,8 18,60 0,68" className="sg-crease-light" />
                      <polygon points="18,8 36,0 36,68 18,60" className="sg-crease-shade" />
                      <line x1="18" y1="6" x2="18" y2="62" className="sg-crease-spine" />
                      <line x1="0" y1="34" x2="36" y2="34" className="sg-crease-bridge" />
                    </svg>
                    <span className="sg-delta-pill">{delta}</span>
                  </div>

                  <div className="sg-melange-face sg-melange-payload">
                    <div className="sg-melange-face-top">
                      <span className="sg-plane-label">{formatFieldLabel(w.field)}</span>
                    </div>
                    <div className="sg-melange-expr">
                      <span className="sg-plane-label">Ticket</span>
                      <code className={isMissing ? "sg-val-missing" : "sg-val-actual"}>
                        {w.actual === null ? "missing" : formatFieldScalar(w.field, w.actual)}
                      </code>
                    </div>
                  </div>
                </SketchyFrame>
              </li>
            );
          })}
        </ul>
      )}

      {passed.length > 0 && (
        <ul className="sg-passed-list" aria-label="Satisfied clauses">
          {passed.map((c) => (
            <li key={c.id} className="sg-pass-chip">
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
                {c.id}{" "}
                <code>
                  {c.field} {c.op} {formatFieldScalar(c.field, c.value)}
                </code>{" "}
                (ticket:{" "}
                {Object.hasOwn(payload, c.field)
                  ? formatFieldScalar(c.field, payload[c.field])
                  : "missing"}
                )
              </span>
            </li>
          ))}
        </ul>
      )}

      {shadowedClauseIds.length > 0 && (
        <div className="sg-shadowed-box">
          <span className="sg-shadowed-label">Tighter rule supersedes:</span>{" "}
          {shadowedClauseIds.map((id) => {
            const c = clauseById.get(id);
            return (
              <code key={id} className="sg-shadowed-chip">
                {c ? `${id} (${c.field} ${c.op} ${formatFieldScalar(c.field, c.value)})` : id}
              </code>
            );
          })}
        </div>
      )}
    </section>
  );
}
