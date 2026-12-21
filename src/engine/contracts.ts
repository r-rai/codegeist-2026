// src/engine/contracts.ts — CP0 frozen core + CP3 governance additive extensions (docs/SPEC.md §4)
export type Verdict = "verified" | "blocked" | "stale" | "unverified";
export type ClauseOp = "<=" | "<" | ">=" | ">" | "==" | "!=";
export type Scalar = number | string;

export interface PolicyClause {
  id: string; // e.g. "T-4.2"
  field: string; // payload key, e.g. "amount_usd"
  op: ClauseOp;
  value: Scalar;
  anchor: string; // Confluence heading anchor
  text: string; // prose; excluded from the Adapton digest
  escalation?: string; // tag; a violation is endorsed only if an approver holds `D+:<tag>`
}
export interface PolicyGovernance {
  minApprovers?: number;
  makerChecker?: boolean;
}
export interface PolicyVersion {
  version: number;
  publishedAt: string;
  clauses: PolicyClause[];
  capabilitySnapshot?: Record<string, string[]>;
  destinationSnapshot?: LabelSet;
  governance?: PolicyGovernance;
}
export interface PolicyDoc {
  pageId: string;
  title: string;
  spaceKey: string;
  versions: PolicyVersion[]; // ascending; last = current
  capabilityGrants: Record<string, string[]>; // "D+:<tag>" -> groups holding it
}
export interface LabelSet {
  secrecy: string[];
  integrity: string[];
}
export interface Approval {
  approver: string;
  approverId?: string;
  group: string;
  approvedAt: string;
  policyVersion: number; // version current when approved
  capabilities: string[]; // "D+:<tag>" | "D-:<tag>"
}
export interface ApprovalRequest {
  key: string;
  title: string;
  product: "jira" | "jsm";
  requester: { displayName: string; team: string };
  payload: Record<string, Scalar>;
  citedClauseIds: string[];
  labels: LabelSet; // labels the payload carries
  destination: LabelSet; // labels the release target requires/accepts
  approvals: Approval[];
}
export interface ClauseWitness {
  clauseId: string;
  field: string;
  op: ClauseOp;
  expected: Scalar;
  actual: Scalar | null;
  anchor: string;
  endorsed: boolean;
}
export interface VerificationReport {
  key: string;
  verdict: Verdict;
  difcProof: {
    ok: boolean;
    missingPlus: string[];
    missingMinus: string[];
    eligibleGroups: string[];
    unassignedPlus?: string[]; // missingPlus tags the policy names no override holder for
  };
  policyDiffProof: { ok: boolean; witnesses: ClauseWitness[]; shadowedClauseIds: string[] };
  honeyReport: { tripped: boolean; retiredClauseIds: string[] };
  stalenessProof: {
    approvedVersion: number;
    currentVersion: number;
    approvedDigest: string;
    currentDigest: string;
    stale: boolean;
    earlyCutoff: boolean;
  };
  quorumProof?: { ok: boolean; required: number; satisfied: number };
  latencyMs: number;
  fallbackUsed: boolean;
  source: "live-atlassian" | "recorded-run"; // UI labels: "Live Atlassian" | "Recorded Run"
}
export interface Scenario {
  id: string;
  narrative: string;
  request: ApprovalRequest;
  policy: PolicyDoc;
  expectedVerdict: Verdict;
}
export interface SeedFile {
  schemaVersion: 1;
  scenarios: Scenario[];
}
