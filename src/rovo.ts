// Rovo agent deterministic actions: verify-approval, simulate-what-if, audit-policy-impact, post-audit-stamp.
import api, { NeedsAuthenticationError, route } from "@forge/api";
import { hydratePolicyPage } from "./adapter/hydrate";
import { normalize, pageIdFromUrl } from "./adapter/parse";
import type { PolicyClause, VerificationReport } from "./engine/contracts";
import { verify } from "./engine/index";
import {
  ISSUE_KEY_RE,
  mapWithConcurrency,
  postAuditComment,
  verifyLiveOrRecorded,
  withDeadline,
} from "./service";
import { searchLinkedIssuesForPolicy } from "./store";
import { fmtValue, formatActionSummary, formatGroupDisplay } from "./summary";

const ORDERING_OPS = new Set(["<", "<=", ">", ">="]);

function cleanKey(raw: string | undefined): string | undefined {
  const k = raw?.trim().toUpperCase();
  return k && ISSUE_KEY_RE.test(k) ? k : undefined;
}

/** Compute exact safe numeric boundary for a field across active policy clauses. */
function computeSafeBoundary(clauses: PolicyClause[], field: string): number | null {
  const numeric = clauses.filter(
    (c) => c.field === field && ORDERING_OPS.has(c.op) && typeof c.value === "number",
  );
  if (numeric.length === 0) return null;
  let upper: number | null = null;
  let lower: number | null = null;
  for (const c of numeric) {
    const v = c.value as number;
    const step =
      Number.isInteger(v) && Math.abs(v) >= 10
        ? 1
        : Math.max(0.01, Number((Math.abs(v) * 0.01).toFixed(4)));
    const candidate = c.op === "<" ? v - step : c.op === ">" ? v + step : v;
    if (c.op === "<=" || c.op === "<") {
      upper = upper === null ? candidate : Math.min(upper, candidate);
    } else {
      lower = lower === null ? candidate : Math.max(lower, candidate);
    }
  }
  if (upper !== null && lower !== null) {
    return lower <= upper ? upper : null;
  }
  return upper ?? lower;
}

/** Action 1: verify-approval (GET) — preserved contract. */
export async function verifyApprovalAction(payload: { issueKey?: string }) {
  const result = await verifyLiveOrRecorded(cleanKey(payload?.issueKey), true);
  return {
    summary: formatActionSummary(
      {
        title: result.scenario.title,
        policyTitle: result.scenario.policyTitle,
        requestedKey: result.requestedKey,
        fallbackReason: result.fallbackReason,
        payloadDigest: result.payloadDigest,
        tamperedApprovers: result.tamperedApprovers,
        selfApprovalBlocked: result.selfApprovalBlocked,
        receiptTampered: result.receiptTampered,
      },
      result.report,
    ),
    report: result.report,
    requestedKey: result.requestedKey,
    fallbackReason: result.fallbackReason,
    policyPageUrl: result.policyPageUrl,
  };
}

/** Action 2: simulate-what-if (GET) — deterministic counterfactual solver without LLM arithmetic. */
export async function simulateWhatIfAction(payload: {
  issueKey?: string;
  field?: string;
  proposedValue?: string | number;
}) {
  const issueKey = cleanKey(payload?.issueKey);
  const result = await verifyLiveOrRecorded(issueKey, true);
  const { request, policy } = result.input;
  const clauses = result.scenario.clauses;

  const numericFields = [
    ...new Set(
      clauses
        .filter(
          (c) =>
            ORDERING_OPS.has(c.op) &&
            typeof c.value === "number" &&
            typeof request.payload[c.field] === "number",
        )
        .map((c) => c.field),
    ),
  ];
  const violatedField = result.report.policyDiffProof.witnesses.find((w) =>
    numericFields.includes(w.field),
  )?.field;
  const targetField = payload?.field?.trim() || violatedField || numericFields[0];

  if (!targetField) {
    return {
      summary: `${result.report.key}: no numeric policy clause found to simulate. Current verdict is ${result.report.verdict.toUpperCase()}.`,
      currentReport: result.report,
      requestedKey: result.requestedKey,
    };
  }

  const rawProposed = payload?.proposedValue;
  const parsedProposed =
    rawProposed !== undefined && rawProposed !== ""
      ? normalize(String(rawProposed))
      : computeSafeBoundary(clauses, targetField);

  if (parsedProposed === null || typeof parsedProposed !== "number") {
    return {
      summary: `${result.report.key}: could not determine a numeric counterfactual for ${targetField}.`,
      currentReport: result.report,
      requestedKey: result.requestedKey,
    };
  }

  const simReport = await verify(
    { ...request, payload: { ...request.payload, [targetField]: parsedProposed } },
    policy,
    { fallbackUsed: result.report.fallbackUsed },
  );

  const lines = [
    ...(result.report.fallbackUsed
      ? [
          `Recorded Run of ${result.report.key} (live data unavailable for ${result.requestedKey ?? result.report.key}: ${result.fallbackReason ?? "no live issue requested"})`,
        ]
      : []),
    `What-if simulation for ${result.report.key} (${result.report.fallbackUsed ? "Recorded Run" : "Live Atlassian"}):`,
    `Current: ${targetField}=${fmtValue(targetField, request.payload[targetField] ?? null)} -> ${result.report.verdict.toUpperCase()}`,
    `Simulated: ${targetField}=${fmtValue(targetField, parsedProposed)} -> ${simReport.verdict.toUpperCase()}`,
  ];
  if (simReport.verdict === "stale") {
    lines.push(
      "Note: The simulated value passes active policy rules, but sign-off predates the policy edit so re-approval is still required.",
    );
  } else if (simReport.policyDiffProof.witnesses.length > 0) {
    lines.push(
      `Remaining violated clauses: ${simReport.policyDiffProof.witnesses.map((w) => `${w.clauseId} (${w.field} ${w.op} ${fmtValue(w.field, w.expected)})`).join(", ")}`,
    );
  } else if (simReport.honeyReport.tripped) {
    lines.push(
      `Blocked by retired clause citation: ${simReport.honeyReport.retiredClauseIds.join(", ")}`,
    );
  }
  if (simReport.difcProof.eligibleGroups.length > 0) {
    lines.push(
      `Eligible approvers: ${simReport.difcProof.eligibleGroups.map(formatGroupDisplay).join(", ")}`,
    );
  }

  return {
    summary: lines.join("\n"),
    field: targetField,
    simulatedValue: parsedProposed,
    currentVerdict: result.report.verdict,
    simulatedVerdict: simReport.verdict,
    simulatedReport: simReport,
    requestedKey: result.requestedKey,
  };
}

/** Action 3: audit-policy-impact (GET) — project queue triage OR Confluence policy blast-radius audit. */
export async function auditPolicyImpactAction(payload: { target?: string }) {
  const raw = payload?.target?.trim() ?? "";
  if (!raw) {
    return {
      summary:
        "Please provide a Jira project key (e.g. FIN), Jira issue key (e.g. FIN-1), or Confluence policy page ID/URL.",
    };
  }

  // Case A: Jira project key (e.g., "FIN") -> triage latest issues in that project under asUser().
  if (/^[A-Z][A-Z0-9_]{0,19}$/i.test(raw) && !raw.includes("-")) {
    const projectKey = raw.toUpperCase();
    const client = api.asUser();
    try {
      return await withDeadline(12_000, `project ${projectKey} audit`, async () => {
        const res = await client.requestJira(route`/rest/api/3/search/jql`, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({
            jql: `project = "${projectKey}" ORDER BY updated DESC`,
            maxResults: 8,
            fields: ["key"],
          }),
        });
        if (!res.ok) {
          return { summary: `Could not search project ${projectKey} (HTTP ${res.status}).` };
        }
        const data = (await res.json()) as { issues?: { key?: string }[] };
        const keys = (data.issues ?? []).map((i) => i.key).filter((k): k is string => Boolean(k));
        if (keys.length === 0) {
          return { summary: `No Jira issues found in project ${projectKey}.` };
        }
        const results = await mapWithConcurrency(keys, 4, (k) => verifyLiveOrRecorded(k, true));
        // A fallback row carries the seed scenario's proofs; never attach them to the live key.
        const rows = results.map((r) =>
          r.report.fallbackUsed
            ? {
                key: r.requestedKey ?? r.report.key,
                verdict: "unlinked" as const,
                source: r.report.source,
                witnesses: [] as string[],
                approvers: [] as string[],
                reason: r.fallbackReason,
              }
            : {
                key: r.requestedKey ?? r.report.key,
                verdict: r.report.verdict,
                source: r.report.source,
                witnesses: r.report.policyDiffProof.witnesses.map((w) => w.clauseId),
                approvers: r.report.difcProof.eligibleGroups.map(formatGroupDisplay),
                reason: r.fallbackReason,
              },
        );
        const lines = [
          `Project ${projectKey} SignetGate Triage (${rows.length} issues):`,
          ...rows.map((row) =>
            row.source === "recorded-run"
              ? `- ${row.key}: UNLINKED/FALLBACK (${row.reason ?? "no policy linked"})`
              : `- ${row.key}: ${row.verdict.toUpperCase()}${row.witnesses.length ? ` [${row.witnesses.join(", ")}]` : ""}${row.approvers.length ? ` -> escalate to ${row.approvers.join(", ")}` : ""}`,
          ),
        ];
        return { summary: lines.join("\n"), projectKey, issues: rows };
      });
    } catch (e) {
      if (e instanceof NeedsAuthenticationError) {
        return {
          summary:
            "SignetGate needs your one-time permission: open the SignetGate issue panel once and accept its Allow access prompt.",
        };
      }
      return { summary: `Project triage failed: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  // Case B: Confluence page ID/URL or Jira issue key -> inspect policy + dependent Jira issues.
  const client = api.asUser();
  let pageId = /^\d+$/.test(raw) ? raw : pageIdFromUrl(raw);
  if (!pageId && ISSUE_KEY_RE.test(raw.toUpperCase())) {
    const res = await verifyLiveOrRecorded(raw.toUpperCase(), true);
    pageId = res.input.policy.pageId;
    if (res.report.fallbackUsed) {
      return {
        summary: `No live Confluence policy linked to ${raw.toUpperCase()} (${res.fallbackReason ?? "unlinked"}).`,
      };
    }
  }
  if (!pageId) {
    return { summary: `Could not resolve a Confluence policy page ID from "${raw}".` };
  }

  try {
    return await withDeadline(12_000, "policy audit", async () => {
      const inspection = await hydratePolicyPage(pageId, client);
      if (!inspection.hasPolicyTable) {
        return {
          summary: `Policy "${inspection.title}" (v${inspection.version}) has no SignetGate Clause table${inspection.error ? `: ${inspection.error}` : ""}.`,
          inspection,
        };
      }

      const { keys: dependentKeys, total: totalLinkedCount } = await searchLinkedIssuesForPolicy(
        pageId,
        client,
        8,
      );
      const reports = await mapWithConcurrency(dependentKeys, 4, (k) =>
        verifyLiveOrRecorded(k, true),
      );
      const liveReports = reports.filter(
        (r) => !r.report.fallbackUsed && r.input.policy.pageId === pageId,
      );

      const lines = [
        `Policy Audit: "${inspection.title}" (v${inspection.version}) · SHA-256 ${inspection.currentDigest.slice(0, 12)}`,
        inspection.earlyCutoff
          ? `Semantic diff vs v${inspection.previousVersion}: prose edit only (existing approvals stay valid)`
          : inspection.semanticChanged
            ? `Semantic diff vs v${inspection.previousVersion}: rules changed (prior approvals require re-check)`
            : "Initial analyzed policy revision",
      ];
      if (inspection.shadowedClauseIds.length > 0) {
        lines.push(
          `Shadowed rules (superseded by tighter rule): ${inspection.shadowedClauseIds.join(", ")}`,
        );
      }
      if (inspection.orphanedEscalations.length > 0) {
        lines.push(
          `Orphaned escalation tags (missing Capability holders): ${inspection.orphanedEscalations.join(", ")}`,
        );
      }
      if (inspection.retiredClauseIds.length > 0) {
        lines.push(`Retired rules from prior versions: ${inspection.retiredClauseIds.join(", ")}`);
      }
      if (liveReports.length === 0) {
        lines.push("Linked Jira issues: none found yet in KVS/JQL.");
      } else {
        const suffix =
          totalLinkedCount > liveReports.length
            ? ` (showing ${liveReports.length} of ${totalLinkedCount})`
            : "";
        lines.push(`Linked Jira blast radius (${liveReports.length} issues${suffix}):`);
        for (const r of liveReports) {
          const w = r.report.policyDiffProof.witnesses.map((x) => x.clauseId).join(", ");
          lines.push(`- ${r.report.key}: ${r.report.verdict.toUpperCase()}${w ? ` (${w})` : ""}`);
        }
      }

      return {
        summary: lines.join("\n"),
        inspection,
        totalLinkedCount,
        affectedIssues: liveReports.map((r) => ({
          key: r.report.key,
          verdict: r.report.verdict,
          witnesses: r.report.policyDiffProof.witnesses.map((w) => w.clauseId),
        })),
      };
    });
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) {
      return {
        summary:
          "SignetGate needs your one-time permission: open the SignetGate issue panel once and accept its Allow access prompt.",
      };
    }
    return { summary: `Policy audit failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Action 4: post-audit-stamp (CREATE) — HitL-confirmed live audit stamp comment onto Jira. */
export async function postAuditStampAction(payload: { issueKey?: string; note?: string }) {
  const issueKey = cleanKey(payload?.issueKey);
  if (!issueKey) {
    return { ok: false, summary: "Cannot post audit stamp: missing Jira issue key." };
  }
  try {
    const res = await postAuditComment(issueKey, payload?.note);
    if (!res.ok) {
      return { ok: false, summary: res.error ?? "Failed to post audit stamp." };
    }
    return {
      ok: true,
      issueKey,
      commentId: res.commentId,
      verdict: res.verdict,
      summary: `Posted SignetGate Audit Stamp (${String(res.verdict).toUpperCase()}) on ${issueKey} (comment ${res.commentId ?? "created"}).`,
    };
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) {
      return {
        ok: false,
        summary:
          "SignetGate needs your one-time permission: open the SignetGate issue panel once and accept its Allow access prompt.",
      };
    }
    return {
      ok: false,
      summary: `Failed to post audit stamp: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}
