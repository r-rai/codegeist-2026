import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { SeedFile } from "../../src/engine/contracts";
import { verify } from "../../src/engine/index";
import { clauseLink, formatActionSummary, formatEscalationBrief } from "../../src/summary";

const seedPath = resolve(process.cwd(), "seed/demo-data.json");
const seed = JSON.parse(readFileSync(seedPath, "utf-8")) as SeedFile;

function getScenario(id: string) {
  const found = seed.scenarios.find((s) => s.id === id);
  if (!found) throw new Error(`Missing seed scenario ${id}`);
  return found;
}

describe("signet-engine deterministic verification", () => {
  it("reproduces expectedVerdict and <100 KB payload bound for every seed scenario", async () => {
    for (const scenario of seed.scenarios) {
      const report = await verify(scenario.request, scenario.policy, { fallbackUsed: true });
      expect(report.key).toBe(scenario.id);
      expect(report.verdict).toBe(scenario.expectedVerdict);
      expect(report.fallbackUsed).toBe(true);
      expect(report.source).toBe("recorded-run");
      expect(report.latencyMs).toBeGreaterThanOrEqual(0);
      expect(JSON.stringify(report).length).toBeLessThan(100_000);
    }
  });

  it("catches FIN-408 wire ceiling violation, missing D+ override, and shadowed T-4.3", async () => {
    const fin = getScenario("FIN-408");
    const report = await verify(fin.request, fin.policy);
    expect(report.verdict).toBe("blocked");
    expect(report.source).toBe("live-atlassian");
    expect(report.fallbackUsed).toBe(false);
    expect(report.difcProof.ok).toBe(false);
    expect(report.difcProof.missingPlus).toEqual(["treasury-principal-override"]);
    expect(report.difcProof.eligibleGroups).toEqual(["treasury-principal-committee"]);
    expect(report.policyDiffProof.witnesses.map((w) => w.clauseId)).toEqual(["T-4.2", "T-4.3"]);
    expect(report.policyDiffProof.shadowedClauseIds).toEqual(["T-4.3"]);
  });

  it("trips Honeychecker on SUP-219 retired clause B-2.1-r3", async () => {
    const sup = getScenario("SUP-219");
    const report = await verify(sup.request, sup.policy, { fallbackUsed: true });
    expect(report.verdict).toBe("blocked");
    expect(report.honeyReport.tripped).toBe(true);
    expect(report.honeyReport.retiredClauseIds).toContain("B-2.1-r3");
  });

  it("applies Adapton early-cutoff on HR-088 typo-only policy change", async () => {
    const hr = getScenario("HR-088");
    const report = await verify(hr.request, hr.policy, { fallbackUsed: true });
    expect(report.verdict).toBe("verified");
    expect(report.stalenessProof.approvedVersion).toBe(7);
    expect(report.stalenessProof.currentVersion).toBe(8);
    expect(report.stalenessProof.earlyCutoff).toBe(true);
    expect(report.stalenessProof.stale).toBe(false);
    expect(report.stalenessProof.approvedDigest).toBe(report.stalenessProof.currentDigest);
  });

  it("flags MKT-114 as stale when semantic clause value changed after approval", async () => {
    const mkt = getScenario("MKT-114");
    const report = await verify(mkt.request, mkt.policy, { fallbackUsed: true });
    expect(report.verdict).toBe("stale");
    expect(report.stalenessProof.stale).toBe(true);
    expect(report.stalenessProof.earlyCutoff).toBe(false);
    expect(report.stalenessProof.approvedDigest).not.toBe(report.stalenessProof.currentDigest);
  });

  it("detects shadowed clause P-5.1 and missing CFO capability on OPS-307", async () => {
    const ops = getScenario("OPS-307");
    const report = await verify(ops.request, ops.policy, { fallbackUsed: true });
    expect(report.verdict).toBe("blocked");
    expect(report.policyDiffProof.shadowedClauseIds).toContain("P-5.1");
    expect(report.difcProof.missingPlus).toEqual(["cfo-spend-override"]);
    expect(report.difcProof.eligibleGroups).toEqual(["cfo-finance-office"]);
  });

  it("handles empty policy versions, missing payload fields, and non-numeric ordering ops safely", async () => {
    const base = getScenario("HR-088");
    const unverified = await verify(base.request, { ...base.policy, versions: [] });
    expect(unverified.verdict).toBe("unverified");

    const badReq = {
      ...base.request,
      payload: { carryover_days: "five" }, // missing tenure_years & non-numeric ordering value
    };
    const blocked = await verify(badReq, base.policy);
    expect(blocked.verdict).toBe("blocked");
    expect(
      blocked.policyDiffProof.witnesses.find((w) => w.field === "tenure_years")?.actual,
    ).toBeNull();
    expect(
      blocked.policyDiffProof.witnesses.find((w) => w.field === "carryover_days")?.actual,
    ).toBe("five");
  });
});

describe("CP2 kernel ruling + action summary", () => {
  it("zero approvals => unverified and not stale (SPEC §4 precedence #1)", async () => {
    const fin = getScenario("FIN-408");
    const report = await verify({ ...fin.request, approvals: [] }, fin.policy);
    expect(report.verdict).toBe("unverified");
    expect(report.stalenessProof.stale).toBe(false);
    expect(report.stalenessProof.approvedVersion).toBe(0);
    const summary = formatActionSummary(
      { title: fin.request.title, policyTitle: fin.policy.title },
      report,
    );
    expect(summary).not.toContain("Stale Policy");
  });

  it("sec:-only block lists Missing Data-Access Clearances in plain language", async () => {
    const hr = getScenario("HR-088");
    const report = await verify(
      {
        ...hr.request,
        labels: {
          secrecy: [...hr.request.labels.secrecy, "restricted-pii"],
          integrity: hr.request.labels.integrity,
        },
      },
      hr.policy,
    );
    expect(report.verdict).toBe("blocked");
    expect(report.difcProof.missingMinus).toEqual(["restricted-pii"]);
    const summary = formatActionSummary(
      { title: hr.request.title, policyTitle: hr.policy.title },
      report,
    );
    expect(summary).toContain("Missing Data-Access Clearances: Restricted PII");
    expect(summary).not.toContain("D-:");
  });

  it("issue int:<escalation> label without endorsing approver does not satisfy escalation DIFC", async () => {
    const fin = getScenario("FIN-408");
    const report = await verify(
      {
        ...fin.request,
        labels: {
          secrecy: fin.request.labels.secrecy,
          integrity: [...fin.request.labels.integrity, "treasury-principal-override"],
        },
      },
      fin.policy,
    );
    expect(report.verdict).toBe("blocked");
    expect(report.difcProof.ok).toBe(false);
    expect(report.difcProof.missingPlus).toContain("treasury-principal-override");
    expect(report.difcProof.eligibleGroups).toEqual(["treasury-principal-committee"]);
  });

  it("override required but policy names no holder: blocked (current) / stale (outdated), flagged via unassignedPlus", async () => {
    const hr = getScenario("HR-088");
    const noHolders = { ...hr.policy, capabilityGrants: {} };
    const noCaps = hr.request.approvals.map((a) => ({ ...a, capabilities: [] }));
    const cur = await verify({ ...hr.request, approvals: noCaps }, noHolders);
    expect(cur.verdict).toBe("blocked");
    expect(cur.difcProof.missingPlus).toEqual(["hr-pto-approval"]);
    expect(cur.difcProof.unassignedPlus).toEqual(["hr-pto-approval"]);
    expect(
      formatActionSummary({ title: hr.request.title, policyTitle: hr.policy.title }, cur),
    ).toContain("no override approver set on the policy");

    const mkt = getScenario("MKT-114");
    const stale = await verify(
      {
        ...mkt.request,
        labels: { secrecy: [], integrity: [] },
        destination: { secrecy: [], integrity: ["x-override"] },
      },
      { ...mkt.policy, capabilityGrants: {} },
    );
    expect(stale.verdict).toBe("stale");
    expect(stale.difcProof.unassignedPlus).toEqual(["x-override"]);

    const withHolder = await verify(
      { ...hr.request, approvals: noCaps },
      { ...hr.policy, capabilityGrants: { "D+:hr-pto-approval": ["people-partners"] } },
    );
    expect(withHolder.verdict).toBe("blocked");
    expect(withHolder.difcProof.unassignedPlus).toBeUndefined();
  });

  it("action payload stays under 100 KB and fallback line 1 names the seed and the reason", async () => {
    for (const s of seed.scenarios) {
      const report = await verify(s.request, s.policy, { fallbackUsed: true });
      const summary = formatActionSummary(
        {
          title: s.request.title,
          policyTitle: s.policy.title,
          requestedKey: "FIN-1",
          fallbackReason: "Jira issue returned HTTP 404",
        },
        report,
      );
      expect(JSON.stringify({ summary, report }).length).toBeLessThan(100_000);
      expect(summary.split("\n")[0]).toBe(
        `Recorded Run of ${s.id} (live data unavailable for FIN-1: Jira issue returned HTTP 404)`,
      );
    }
  });
});

describe("Bonus 4 escalation brief", () => {
  it("includes plain-language rule checks, witness jump links, and eligible approvers without raw hashes", async () => {
    const fin = getScenario("FIN-408");
    const report = await verify(fin.request, fin.policy);
    const brief = formatEscalationBrief(
      {
        title: fin.request.title,
        policyTitle: fin.policy.title,
        policyPageUrl: "https://wiki.test/p",
      },
      report,
    );
    expect(brief).toContain("Policy version: approved on v12, verified against v12.");
    expect(brief).toContain(
      "Rule broken (T-4.2): Amount (USD) is $894,000,000 (policy requires at most $7,800,000) (https://wiki.test/p#:~:text=T%2D4.2)",
    );
    expect(brief).toContain(
      "Next step: request override sign-off from Treasury Principal Committee.",
    );
    expect(brief).toContain("Source: Live Atlassian");
    expect(brief).not.toContain("endorsed=false");
    expect(brief).not.toContain("D+:");
    expect(brief).not.toContain("SHA-256");
    expect(brief).not.toContain("amount_usd");
  });

  it("clause links target the clause id as a text fragment, escaping - , & and spaces", () => {
    expect(clauseLink("https://wiki.test/p", "B-2.1-r3")).toBe(
      "https://wiki.test/p#:~:text=B%2D2.1%2Dr3",
    );
    expect(clauseLink("https://wiki.test/p", "A,1 & 2")).toBe(
      "https://wiki.test/p#:~:text=A%2C1%20%26%202",
    );
  });
});

describe("Top-1% security & verification hardening", () => {
  it("computePolicyDigest invalidates early-cutoff when clause escalation tag changes", async () => {
    const fin = getScenario("FIN-408");
    const v1 = fin.policy.versions[0];
    const v2 = {
      ...v1,
      version: v1.version + 1,
      clauses: v1.clauses.map((c) =>
        c.id === "T-4.2" ? { ...c, escalation: "other-committee" } : c,
      ),
    };
    const req = {
      ...fin.request,
      payload: { ...fin.request.payload, amount_usd: 5_000_000 },
    };
    const report = await verify(req, { ...fin.policy, versions: [v1, v2] });
    expect(report.stalenessProof.earlyCutoff).toBe(false);
    expect(report.stalenessProof.stale).toBe(true);
    expect(report.verdict).toBe("stale");
  });

  it("does not mark a hard cap or differently-escalated looser rule as shadowed", async () => {
    const fin = getScenario("FIN-408");
    const clauses = [
      {
        id: "C-1",
        field: "amount_usd",
        op: "<=" as const,
        value: 25_000,
        anchor: "",
        text: "",
        escalation: "tier1-lead",
      },
      { id: "C-2", field: "amount_usd", op: "<=" as const, value: 50_000, anchor: "", text: "" },
    ];
    const policy = {
      ...fin.policy,
      versions: [{ version: 1, publishedAt: "2026-12-01T00:00:00Z", clauses }],
    };
    const report = await verify({ ...fin.request, payload: { amount_usd: 60_000 } }, policy);
    expect(report.policyDiffProof.shadowedClauseIds).toEqual([]);
  });

  it("allows valid D+ override between retired and tighter clause when retired clause is not cited", async () => {
    const sup = getScenario("SUP-219");
    const overrideReq = {
      ...sup.request,
      payload: { refund_window_days: 45, retroactive: "no", refund_amount_usd: 1240 },
      citedClauseIds: ["B-2.1"],
      approvals: [
        {
          ...sup.request.approvals[0],
          capabilities: ["D+:care-refund-standard", "D+:care-policy-exception"],
        },
      ],
    };
    const report = await verify(overrideReq, sup.policy);
    expect(report.honeyReport.tripped).toBe(false);
    expect(report.verdict).toBe("verified");
  });

  it("formats Rovo action summary witnesses with currency formatting and zero raw debug syntax", async () => {
    const fin = getScenario("FIN-408");
    const report = await verify(fin.request, fin.policy);
    const summary = formatActionSummary(
      { title: fin.request.title, policyTitle: fin.policy.title },
      report,
    );
    expect(summary).toContain("Amount (USD) is $894,000,000");
    expect(summary).toContain("at most $7,800,000");
    expect(summary).toContain("override required");
    expect(summary).not.toContain("amount_usd");
    expect(summary).not.toContain("endorsed=");
    expect(summary).not.toContain("anchor=#");
  });
});
