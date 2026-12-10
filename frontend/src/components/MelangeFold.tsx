import type { ClauseWitness, PolicyClause, Scalar } from '@signet/engine';
import { SketchyFrame } from './SketchyFrame';

interface MelangeFoldProps {
  witnesses: ClauseWitness[];
  clauses: PolicyClause[];
  shadowedClauseIds: string[];
  policyTitle: string;
  payload: Record<string, Scalar>;
  issueKey: string;
  policyPageUrl?: string;
  onOpenAnchor?: (url: string) => void;
}

function formatScalar(value: Scalar): string {
  return typeof value === 'number' ? value.toLocaleString('en-US') : value;
}

function describeMismatchDelta(witness: ClauseWitness): string {
  if (witness.actual === null) {
    return 'Missing field';
  }
  if (typeof witness.actual === 'number' && typeof witness.expected === 'number') {
    const diff = witness.actual - witness.expected;
    const absDiff = Math.abs(diff).toLocaleString('en-US');
    if (witness.op === '<=' || witness.op === '<') {
      if (witness.expected > 0 && witness.actual / witness.expected >= 2) {
        return `+${absDiff} over (${(witness.actual / witness.expected).toFixed(1)}×)`;
      }
      return `+${absDiff} over`;
    }
    if (witness.op === '>=' || witness.op === '>') {
      return `-${absDiff} below`;
    }
    if (witness.op === '==') {
      return diff >= 0 ? `+${absDiff} off` : `-${absDiff} off`;
    }
    return 'Equal (must differ)';
  }
  return `≠ ${formatScalar(witness.expected)}`;
}

/**
 * Pure React/CSS/SVG Mélange Space-Folding Lens (Elmqvist et al., CHI 2008).
 * Folds intervening Confluence & Jira context into a pleated paper crease so
 * violated policy clauses sit directly beside their matching payload fields.
 */
export function MelangeFold({
  witnesses,
  clauses,
  shadowedClauseIds,
  policyTitle,
  payload,
  issueKey,
  policyPageUrl,
  onOpenAnchor,
}: MelangeFoldProps) {
  const clauseById = new Map(clauses.map((c) => [c.id, c]));
  const violated = new Set(witnesses.map((w) => w.clauseId));
  const passed = clauses.filter((c) => !violated.has(c.id));

  return (
    <section className="sg-card sg-melange-card" aria-label="NetPlumber Clause Witnesses">
      <div className="sg-melange-header">
        <div>
          <h3>Policy clause checks <span className="sg-mech">NetPlumber witnesses</span></h3>
          <p className="sg-melange-caption">
            Mélange fold: Confluence clause plane ({policyTitle}) ↔ Jira payload ({issueKey})
          </p>
        </div>
        {witnesses.length > 0 && (
          <span className="sg-melange-count">
            {witnesses.length} {witnesses.length === 1 ? 'witness' : 'witnesses'}
          </span>
        )}
      </div>

      {witnesses.length === 0 ? (
        <p className="sg-muted">No active policy clauses violated.</p>
      ) : (
        <ul className="sg-melange-list">
          {witnesses.map((w) => {
            const clause = clauseById.get(w.clauseId);
            const isMissing = w.actual === null;
            const delta = describeMismatchDelta(w);

            return (
              <li key={w.clauseId} className="sg-melange-li">
                <SketchyFrame
                  enabled={!w.endorsed}
                  seedKey={w.clauseId}
                  tone="blocked"
                  className={`sg-melange-row ${w.endorsed ? 'is-endorsed' : 'is-unendorsed'}`}
                >
                  <div className="sg-melange-face sg-melange-policy">
                    <div className="sg-melange-face-top">
                      <strong>{w.clauseId}</strong>
                      {policyPageUrl && onOpenAnchor ? (
                        <a
                          className="sg-anchor"
                          href={`${policyPageUrl}#${encodeURIComponent(w.anchor)}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenAnchor(`${policyPageUrl}#${encodeURIComponent(w.anchor)}`);
                          }}
                        >
                          #{w.anchor}
                        </a>
                      ) : (
                        <span className="sg-anchor">#{w.anchor}</span>
                      )}
                      {clause?.escalation && (
                        <span
                          className="sg-escalation-tag"
                          title={`Escalation capability: D+:${clause.escalation}`}
                        >
                          D+:{clause.escalation}
                        </span>
                      )}
                      <span
                        className={`sg-endorse ${
                          w.endorsed ? 'is-endorsed' : 'is-unendorsed'
                        }`}
                      >
                        {w.endorsed ? 'Endorsed' : 'Unendorsed'}
                      </span>
                    </div>
                    <div className="sg-melange-expr">
                      <span className="sg-plane-label">Confluence clause</span>
                      <code>
                        {w.field} {w.op} {formatScalar(w.expected)}
                      </code>
                    </div>
                  </div>

                  <div className="sg-melange-crease" aria-label={`Mismatch delta: ${delta}`}>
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
                      <span className="sg-plane-label">Jira field</span>
                      <code className="sg-field-name">{w.field}</code>
                    </div>
                    <div className="sg-melange-expr">
                      <span className="sg-plane-label">Actual</span>
                      <code className={isMissing ? 'sg-val-missing' : 'sg-val-actual'}>
                        {w.actual === null ? 'missing' : formatScalar(w.actual)}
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
              <span aria-hidden="true">✓</span> {c.id} <code>{c.field} {c.op} {formatScalar(c.value)}</code> (actual:{' '}
              {Object.hasOwn(payload, c.field) ? formatScalar(payload[c.field]) : 'missing'})
            </li>
          ))}
        </ul>
      )}

      {shadowedClauseIds.length > 0 && (
        <div className="sg-shadowed-box">
          <span className="sg-shadowed-label">Shadowed clauses:</span>{' '}
          {shadowedClauseIds.map((id) => {
            const c = clauseById.get(id);
            return (
              <code key={id} className="sg-shadowed-chip">
                {c ? `${id} (${c.field} ${c.op} ${formatScalar(c.value)})` : id}
              </code>
            );
          })}
        </div>
      )}
    </section>
  );
}
