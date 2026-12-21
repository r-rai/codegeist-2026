import type {
  ApprovalRequest,
  ClauseWitness,
  LabelSet,
  PolicyClause,
  PolicyDoc,
  PolicyVersion,
  Scalar,
  Verdict,
  VerificationReport,
} from "./contracts";

export * from "./contracts";

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Compute deterministic Adapton digest over sorted clauses plus optional capability, destination, and governance snapshots. */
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
  const hasGov =
    version.capabilitySnapshot !== undefined ||
    version.destinationSnapshot !== undefined ||
    version.governance !== undefined;
  if (!hasGov) {
    return sha256Hex(JSON.stringify(tuples));
  }
  const capabilities = Object.entries(version.capabilitySnapshot ?? {})
    .map(([k, v]): [string, string[]] => [k, [...new Set(v)].sort()])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const destination = {
    secrecy: [...new Set(version.destinationSnapshot?.secrecy ?? [])].sort(),
    integrity: [...new Set(version.destinationSnapshot?.integrity ?? [])].sort(),
  };
  const governance = {
    minApprovers: version.governance?.minApprovers ?? 1,
    makerChecker: Boolean(version.governance?.makerChecker ?? true),
  };
  return sha256Hex(JSON.stringify({ clauses: tuples, capabilities, destination, governance }));
}

/** Compute canonical SHA-256 digest over request payload fields, cited clause IDs, and labels for TOCTOU & receipt binding. */
export async function computePayloadDigest(
  payload: Record<string, Scalar>,
  citedClauseIds: string[] = [],
  labels?: LabelSet,
): Promise<string> {
  const entries = Object.entries(payload).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const cites = [...new Set(citedClauseIds)].sort();
  const normLabels = {
    secrecy: [...new Set(labels?.secrecy ?? [])].sort(),
    integrity: [...new Set(labels?.integrity ?? [])].sort(),
  };
  return sha256Hex(JSON.stringify({ payload: entries, citedClauseIds: cites, labels: normLabels }));
}

export function evaluateClause(
  clause: PolicyClause,
  payload: Record<string, Scalar>,
): { ok: boolean; actual: Scalar | null } {
  if (!Object.hasOwn(payload, clause.field)) {
    return { ok: false, actual: null };
  }
  const actual = payload[clause.field];
  if (actual === undefined || actual === null) {
    return { ok: false, actual: null };
  }

  switch (clause.op) {
    case "<=":
      return typeof actual === "number" && typeof clause.value === "number"
        ? { ok: actual <= clause.value, actual }
        : { ok: false, actual };
    case "<":
      return typeof actual === "number" && typeof clause.value === "number"
        ? { ok: actual < clause.value, actual }
        : { ok: false, actual };
    case ">=":
      return typeof actual === "number" && typeof clause.value === "number"
        ? { ok: actual >= clause.value, actual }
        : { ok: false, actual };
    case ">":
      return typeof actual === "number" && typeof clause.value === "number"
        ? { ok: actual > clause.value, actual }
        : { ok: false, actual };
    case "==":
      return { ok: actual === clause.value, actual };
    case "!=":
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
  if (typeof tighter.value === "number" && typeof looser.value === "number") {
    const tv = tighter.value;
    const lv = looser.value;
    if (
      (tighter.op === "<=" && looser.op === "<=" && tv < lv) ||
      (tighter.op === "<" && looser.op === "<" && tv < lv) ||
      (tighter.op === "<" && looser.op === "<=" && tv <= lv) ||
      (tighter.op === "<=" && looser.op === "<" && tv < lv)
    ) {
      return true;
    }
    if (
      (tighter.op === ">=" && looser.op === ">=" && tv > lv) ||
      (tighter.op === ">" && looser.op === ">" && tv > lv) ||
      (tighter.op === ">" && looser.op === ">=" && tv >= lv) ||
      (tighter.op === ">=" && looser.op === ">" && tv > lv)
    ) {
      return true;
    }
    if (tighter.op === "==" && looser.op !== "==") {
      return evaluateClause(looser, { [looser.field]: tv }).ok;
    }
  }
  if (tighter.op === "==" && looser.op === "!=" && tighter.value !== looser.value) {
    return true;
  }
  return false;
}

function extractCapabilityTags(capabilities: string[], prefix: "D+:" | "D-:"): Set<string> {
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
  const source: VerificationReport["source"] = fallbackUsed ? "recorded-run" : "live-atlassian";

  if (policy.versions.length === 0) {
    return {
      key: request.key,
      verdict: "unverified",
      difcProof: { ok: true, missingPlus: [], missingMinus: [], eligibleGroups: [] },
      policyDiffProof: { ok: true, witnesses: [], shadowedClauseIds: [] },
      honeyReport: { tripped: false, retiredClauseIds: [] },
      stalenessProof: {
        approvedVersion: 0,
        currentVersion: 0,
        approvedDigest: "",
        currentDigest: "",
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
  const heldPlus = extractCapabilityTags(allCaps, "D+:");
  const heldMinus = extractCapabilityTags(allCaps, "D-:");

  // 1. Adapton digest & demand-driven staleness check (compares oldest approval version)
  const approvedVersion =
    request.approvals.length > 0 ? Math.min(...request.approvals.map((a) => a.policyVersion)) : 0;
  const approvedVerObj = versions.find((v) => v.version === approvedVersion);
  const digestByVersion = new Map<number, string>();
  const currentDigest = await computePolicyDigest(currentVer);
  digestByVersion.set(currentVer.version, currentDigest);
  const uniqueApprovalVersions = [...new Set(request.approvals.map((a) => a.policyVersion))];
  await Promise.all(
    uniqueApprovalVersions.map(async (pv) => {
      if (digestByVersion.has(pv)) return;
      const vObj = versions.find((v) => v.version === pv);
      digestByVersion.set(pv, vObj ? await computePolicyDigest(vObj) : "");
    }),
  );
  const approvedDigest = approvedVerObj ? (digestByVersion.get(approvedVersion) ?? "") : "";
  const versionChanged = request.approvals.length > 0 && approvedVersion !== currentVer.version;
  const earlyCutoff = versionChanged && approvedDigest !== "" && approvedDigest === currentDigest;
  const stale = versionChanged && !earlyCutoff;

  // Escalation overrides only endorse violations when signed on a policy version matching the current digest.
  const currentOverridePlus = extractCapabilityTags(
    request.approvals
      .filter((a) => digestByVersion.get(a.policyVersion) === currentDigest)
      .flatMap((a) => a.capabilities),
    "D+:",
  );

  // 2. NetPlumber clause evaluation & shadowed clause detection
  const witnesses: ClauseWitness[] = [];
  const escalationTags: string[] = [];
  for (const clause of currentVer.clauses) {
    const res = evaluateClause(clause, request.payload);
    if (!res.ok) {
      const endorsed = Boolean(clause.escalation && currentOverridePlus.has(clause.escalation));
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
  // Escalation tags require a D+ signed on the current policy digest so stale overrides stay blocked.
  const dstSecrecy = new Set(request.destination.secrecy);
  const missingMinus: string[] = [];
  for (const tag of request.labels.secrecy) {
    if (!dstSecrecy.has(tag) && !heldMinus.has(tag)) {
      pushUnique(missingMinus, tag);
    }
  }

  const missingPlus: string[] = [];
  for (const tag of request.destination.integrity) {
    if (!heldPlus.has(tag)) {
      pushUnique(missingPlus, tag);
    }
  }
  for (const tag of escalationTags) {
    if (!currentOverridePlus.has(tag)) {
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
  // Override required but the policy names no (non-reporter) holder: a policy discrepancy, not a missing sign-off.
  const unassignedPlus = missingPlus.filter(
    (tag) => (policy.capabilityGrants[`D+:${tag}`] ?? []).length === 0,
  );
  const difcRealFail = missingMinus.length > 0 || missingPlus.length > unassignedPlus.length;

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
  const unendorsedViolatedFields = new Set(
    witnesses.filter((w) => !w.endorsed).map((w) => w.field),
  );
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

  // Any cited clause ID absent from the current policy fails closed (catches retired clauses truncated past 20 versions).
  for (const citedId of request.citedClauseIds) {
    if (!currentClauseIds.has(citedId)) {
      pushUnique(retiredClauseIds, citedId);
    }
  }
  const finalHoneyTripped = retiredClauseIds.length > 0 || honeyTripped;

  // 4b. Governance quorum check (dual-control / minApprovers)
  const requiredApprovers = Math.max(1, currentVer.governance?.minApprovers ?? 1);
  const satisfiedApprovers = new Set(request.approvals.map((a) => a.approverId || a.approver)).size;
  const quorumOk = request.approvals.length === 0 || satisfiedApprovers >= requiredApprovers;
  const quorumProof = { ok: quorumOk, required: requiredApprovers, satisfied: satisfiedApprovers };

  // 5. Verdict precedence (docs/SPEC.md §4)
  let verdict: Verdict = "verified";
  if (request.approvals.length === 0) {
    verdict = "unverified"; // precedence #1 (CP1 review ruling); proofs above still render
  } else if (difcRealFail || finalHoneyTripped || !quorumOk || witnesses.some((w) => !w.endorsed)) {
    verdict = "blocked";
  } else if (stale) {
    verdict = "stale";
  } else if (!difcOk) {
    verdict = "blocked"; // fail closed: an override nobody can grant never verifies
  }

  return {
    key: request.key,
    verdict,
    difcProof: {
      ok: difcOk,
      missingPlus,
      missingMinus,
      eligibleGroups,
      ...(unassignedPlus.length > 0 ? { unassignedPlus } : {}),
    },
    policyDiffProof: {
      ok: policyDiffOk,
      witnesses,
      shadowedClauseIds,
    },
    honeyReport: {
      tripped: finalHoneyTripped,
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
    quorumProof,
    latencyMs: Number((performance.now() - t0).toFixed(3)),
    fallbackUsed,
    source,
  };
}
