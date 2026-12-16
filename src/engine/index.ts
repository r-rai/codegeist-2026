import type {
  ApprovalRequest,
  ClauseWitness,
  PolicyClause,
  PolicyDoc,
  PolicyVersion,
  Scalar,
  VerificationReport,
  Verdict,
} from './contracts';

export * from './contracts';

/** Compute deterministic Adapton digest over sorted [id, field, op, value, escalation] clause tuples. */
export async function computePolicyDigest(version: PolicyVersion): Promise<string> {
  const tuples = version.clauses
    .map((c): [string, string, string, Scalar, string | null] => [
      c.id,
      c.field,
      c.op,
      c.value,
      c.escalation ?? null,
    ])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const bytes = new TextEncoder().encode(JSON.stringify(tuples));
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function evaluateClause(
  clause: PolicyClause,
  payload: Record<string, Scalar>,
): { ok: boolean; actual: Scalar | null } {
  if (!Object.prototype.hasOwnProperty.call(payload, clause.field)) {
    return { ok: false, actual: null };
  }
  const actual = payload[clause.field];
  if (actual === undefined || actual === null) {
    return { ok: false, actual: null };
  }

  switch (clause.op) {
    case '<=':
      return typeof actual === 'number' && typeof clause.value === 'number'
        ? { ok: actual <= clause.value, actual }
        : { ok: false, actual };
    case '<':
      return typeof actual === 'number' && typeof clause.value === 'number'
        ? { ok: actual < clause.value, actual }
        : { ok: false, actual };
    case '>=':
      return typeof actual === 'number' && typeof clause.value === 'number'
        ? { ok: actual >= clause.value, actual }
        : { ok: false, actual };
    case '>':
      return typeof actual === 'number' && typeof clause.value === 'number'
        ? { ok: actual > clause.value, actual }
        : { ok: false, actual };
    case '==':
      return { ok: actual === clause.value, actual };
    case '!=':
      return { ok: actual !== clause.value, actual };
  }
}

export function isClauseShadowedBy(tighter: PolicyClause, looser: PolicyClause): boolean {
  if (tighter.id === looser.id || tighter.field !== looser.field) {
    return false;
  }
  // A lower-authority or escalated rule cannot shadow a hard cap or differently-escalated rule.
  if (tighter.escalation && tighter.escalation !== looser.escalation) {
    return false;
  }
  if (typeof tighter.value === 'number' && typeof looser.value === 'number') {
    const tv = tighter.value;
    const lv = looser.value;
    if (
      (tighter.op === '<=' && looser.op === '<=' && tv < lv) ||
      (tighter.op === '<' && looser.op === '<' && tv < lv) ||
      (tighter.op === '<' && looser.op === '<=' && tv <= lv) ||
      (tighter.op === '<=' && looser.op === '<' && tv < lv)
    ) {
      return true;
    }
    if (
      (tighter.op === '>=' && looser.op === '>=' && tv > lv) ||
      (tighter.op === '>' && looser.op === '>' && tv > lv) ||
      (tighter.op === '>' && looser.op === '>=' && tv >= lv) ||
      (tighter.op === '>=' && looser.op === '>' && tv > lv)
    ) {
      return true;
    }
    if (tighter.op === '==' && looser.op !== '==') {
      return evaluateClause(looser, { [looser.field]: tv }).ok;
    }
  }
  if (tighter.op === '==' && looser.op === '!=' && tighter.value !== looser.value) {
    return true;
  }
  return false;
}

function extractCapabilityTags(capabilities: string[], prefix: 'D+:' | 'D-:'): Set<string> {
  const tags = new Set<string>();
  for (const cap of capabilities) {
    if (cap.startsWith(prefix)) {
      tags.add(cap.slice(prefix.length));
    }
  }
  return tags;
}

function pushUnique(target: string[], item: string): void {
  if (!target.includes(item)) {
    target.push(item);
  }
}

export function findShadowedClauseIds(clauses: PolicyClause[]): string[] {
  const shadowed: string[] = [];
  for (const candidate of clauses) {
    if (clauses.some((other) => isClauseShadowedBy(other, candidate))) {
      pushUnique(shadowed, candidate.id);
    }
  }
  return shadowed;
}

/**
 * Deterministically verify an ApprovalRequest against a PolicyDoc using Adapton,
 * NetPlumber, Flume DIFC, and Honeywords checks with zero external calls.
 */
export async function verify(
  request: ApprovalRequest,
  policy: PolicyDoc,
  opts?: { fallbackUsed?: boolean },
): Promise<VerificationReport> {
  const t0 = performance.now();
  const fallbackUsed = Boolean(opts?.fallbackUsed);
  const source: VerificationReport['source'] = fallbackUsed ? 'recorded-run' : 'live-atlassian';

  if (policy.versions.length === 0) {
    return {
      key: request.key,
      verdict: 'unverified',
      difcProof: { ok: true, missingPlus: [], missingMinus: [], eligibleGroups: [] },
      policyDiffProof: { ok: true, witnesses: [], shadowedClauseIds: [] },
      honeyReport: { tripped: false, retiredClauseIds: [] },
      stalenessProof: {
        approvedVersion: 0,
        currentVersion: 0,
        approvedDigest: '',
        currentDigest: '',
        stale: false,
        earlyCutoff: false,
      },
      latencyMs: Number((performance.now() - t0).toFixed(3)),
      fallbackUsed,
      source,
    };
  }

  const versions = [...policy.versions].sort((a, b) => a.version - b.version);
  const currentVer = versions[versions.length - 1];

  const allCaps = request.approvals.flatMap((a) => a.capabilities);
  const heldPlus = extractCapabilityTags(allCaps, 'D+:');
  const heldMinus = extractCapabilityTags(allCaps, 'D-:');

  // 1. Adapton digest & demand-driven staleness check (compares oldest approval version)
  const approvedVersion =
    request.approvals.length > 0
      ? Math.min(...request.approvals.map((a) => a.policyVersion))
      : 0;
  const approvedVerObj = versions.find((v) => v.version === approvedVersion);
  const [currentDigest, approvedDigest] = await Promise.all([
    computePolicyDigest(currentVer),
    approvedVerObj ? computePolicyDigest(approvedVerObj) : Promise.resolve(''),
  ]);
  const versionChanged = request.approvals.length > 0 && approvedVersion !== currentVer.version;
  const earlyCutoff = versionChanged && approvedDigest !== '' && approvedDigest === currentDigest;
  const stale = versionChanged && !earlyCutoff;

  // 2. NetPlumber clause evaluation & shadowed clause detection
  const witnesses: ClauseWitness[] = [];
  const escalationTags: string[] = [];
  for (const clause of currentVer.clauses) {
    const res = evaluateClause(clause, request.payload);
    if (!res.ok) {
      const endorsed = Boolean(clause.escalation && heldPlus.has(clause.escalation));
      witnesses.push({
        clauseId: clause.id,
        field: clause.field,
        op: clause.op,
        expected: clause.value,
        actual: res.actual,
        anchor: clause.anchor,
        endorsed,
      });
      if (clause.escalation) {
        pushUnique(escalationTags, clause.escalation);
      }
    }
  }

  const shadowedClauseIds = findShadowedClauseIds(currentVer.clauses);
  const policyDiffOk = witnesses.length === 0;

  // 3. Flume DIFC check: S_src \ D-(approvers) <= S_dst and I_dst' \ D+(approvers) = {}.
  // The issue's own int: labels are requester-asserted, so they never raise integrity (Flume: that needs D+).
  const dstSecrecy = new Set(request.destination.secrecy);
  const missingMinus: string[] = [];
  for (const tag of request.labels.secrecy) {
    if (!dstSecrecy.has(tag) && !heldMinus.has(tag)) {
      pushUnique(missingMinus, tag);
    }
  }

  const missingPlus: string[] = [];
  for (const tag of [...request.destination.integrity, ...escalationTags]) {
    if (!heldPlus.has(tag)) {
      pushUnique(missingPlus, tag);
    }
  }

  const eligibleGroups: string[] = [];
  for (const tag of missingPlus) {
    for (const grp of policy.capabilityGrants[`D+:${tag}`] ?? []) {
      pushUnique(eligibleGroups, grp);
    }
  }
  for (const tag of missingMinus) {
    for (const grp of policy.capabilityGrants[`D-:${tag}`] ?? []) {
      pushUnique(eligibleGroups, grp);
    }
  }
  const difcOk = missingPlus.length === 0 && missingMinus.length === 0;

  // 4. Honeywords Honeychecker over retired clauses from prior versions
  const currentClauseIds = new Set(currentVer.clauses.map((c) => c.id));
  const retiredById = new Map<string, PolicyClause>();
  for (const prevVer of versions.slice(0, -1)) {
    for (const clause of prevVer.clauses) {
      if (!currentClauseIds.has(clause.id)) {
        retiredById.set(clause.id, clause);
      }
    }
  }
  const citedSet = new Set(request.citedClauseIds);
  const unendorsedViolatedFields = new Set(witnesses.filter((w) => !w.endorsed).map((w) => w.field));
  const retiredClauseIds: string[] = [];
  for (const retired of retiredById.values()) {
    const cited = citedSet.has(retired.id);
    const matchesOldOnViolatedField =
      unendorsedViolatedFields.has(retired.field) && evaluateClause(retired, request.payload).ok;
    if (cited || matchesOldOnViolatedField) {
      pushUnique(retiredClauseIds, retired.id);
    }
  }
  const honeyTripped = retiredClauseIds.length > 0;

  // 5. Verdict precedence (docs/SPEC.md §4)
  let verdict: Verdict = 'verified';
  if (request.approvals.length === 0) {
    verdict = 'unverified'; // precedence #1 (CP1 review ruling); proofs above still render
  } else if (!difcOk || honeyTripped || witnesses.some((w) => !w.endorsed)) {
    verdict = 'blocked';
  } else if (stale) {
    verdict = 'stale';
  }

  return {
    key: request.key,
    verdict,
    difcProof: {
      ok: difcOk,
      missingPlus,
      missingMinus,
      eligibleGroups,
    },
    policyDiffProof: {
      ok: policyDiffOk,
      witnesses,
      shadowedClauseIds,
    },
    honeyReport: {
      tripped: honeyTripped,
      retiredClauseIds,
    },
    stalenessProof: {
      approvedVersion,
      currentVersion: currentVer.version,
      approvedDigest,
      currentDigest,
      stale,
      earlyCutoff,
    },
    latencyMs: Number((performance.now() - t0).toFixed(3)),
    fallbackUsed,
    source,
  };
}
