import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import api from "@forge/api";
import { describe, expect, it, vi } from "vitest";
import type { SeedFile } from "../../src/engine/contracts";
import { verify } from "../../src/engine/index";
import {
  formatCapabilityLabel,
  formatFieldLabel,
  formatGroupDisplay,
  formatOperatorPhrase,
  formatScalar,
} from "../../src/presentation";
import { auditPolicyImpactAction } from "../../src/rovo";
import { formatActionSummary, formatAuditStampAdf, formatEscalationBrief } from "../../src/summary";

const seedPath = resolve(process.cwd(), "seed/demo-data.json");
const seed = JSON.parse(readFileSync(seedPath, "utf-8")) as SeedFile;

function getScenario(id: string) {
  const found = seed.scenarios.find((s) => s.id === id);
  if (!found) throw new Error(`Missing seed scenario ${id}`);
  return found;
}

describe("shared plain-language presentation module", () => {
  it("formats snake_case and kebab-case field keys into readable business labels", () => {
    expect(formatFieldLabel("amount_usd")).toBe("Amount (USD)");
    expect(formatFieldLabel("po_total_usd")).toBe("PO total (USD)");
    expect(formatFieldLabel("refund_amount_usd")).toBe("Refund amount (USD)");
    expect(formatFieldLabel("refund_window_days")).toBe("Refund window days");
    expect(formatFieldLabel("dpia_reviewed")).toBe("DPIA reviewed");
    expect(formatFieldLabel("split_po_count")).toBe("Split PO count");
    expect(formatFieldLabel("payment_type")).toBe("Payment type");
    expect(formatFieldLabel("Amount (USD)")).toBe("Amount (USD)");
    expect(formatFieldLabel("")).toBe("");
  });

  it("formats currency and numeric scalars with thousands separators", () => {
    expect(formatScalar("amount_usd", 12_000_000)).toBe("$12,000,000");
    expect(formatScalar("po_total_usd", 42_000)).toBe("$42,000");
    expect(formatScalar("amount_usd", -5_000)).toBe("-$5,000");
    expect(formatScalar("refund_window_days", 90)).toBe("90");
    expect(formatScalar("split_po_count", 1200)).toBe("1,200");
    expect(formatScalar("amount_usd", null)).toBe("missing");
    expect(formatScalar("payment_type", "interest")).toBe("interest");
  });

  it("formats clause operators into plain English phrases", () => {
    expect(formatOperatorPhrase("<")).toBe("less than");
    expect(formatOperatorPhrase("<=")).toBe("at most");
    expect(formatOperatorPhrase(">")).toBe("greater than");
    expect(formatOperatorPhrase(">=")).toBe("at least");
    expect(formatOperatorPhrase("==")).toBe("equal to");
    expect(formatOperatorPhrase("!=")).toBe("not equal to");
  });

  it("formats group slugs and capability tags without DIFC prefixes", () => {
    expect(formatGroupDisplay("treasury-principal-committee")).toBe("Treasury Principal Committee");
    expect(formatGroupDisplay("cfo-finance-office")).toBe("CFO Finance Office");
    expect(formatGroupDisplay("Treasury Principal Committee")).toBe("Treasury Principal Committee");

    expect(formatCapabilityLabel("D+:treasury-principal-override")).toBe(
      "Treasury Principal Override",
    );
    expect(formatCapabilityLabel("D-:restricted-pii")).toBe("Restricted PII");
    expect(formatCapabilityLabel("sec:treasury-confidential")).toBe("Treasury Confidential");
    expect(formatCapabilityLabel("cfo-spend-override")).toBe("CFO Spend Override");
  });
});

describe("plain-language summaries, escalation briefs, audit stamps, and Rovo policy audits", () => {
  it("formatActionSummary uses plain business language with no raw keys or engine jargon", async () => {
    const fin = getScenario("FIN-408");
    const finReport = await verify(fin.request, fin.policy);
    const finSummary = formatActionSummary(
      { title: fin.request.title, policyTitle: fin.policy.title },
      finReport,
    );

    expect(finSummary).toContain("Source: Live Atlassian");
    expect(finSummary).toContain("Amount (USD) is $894,000,000, requires at most $7,800,000");
    expect(finSummary).toContain("Missing Override Approvals: Treasury Principal Override");
    expect(finSummary).toContain("Eligible Approver Groups: Treasury Principal Committee");
    expect(finSummary).not.toContain("amount_usd");
    expect(finSummary).not.toContain("D+:");
    expect(finSummary).not.toContain("Honeychecker");
    expect(finSummary).not.toContain("Adapton Early-Cutoff");
    expect(finSummary).not.toContain("$0 LLM");

    const sup = getScenario("SUP-219");
    const supReport = await verify(sup.request, sup.policy, { fallbackUsed: true });
    const supSummary = formatActionSummary(
      { title: sup.request.title, policyTitle: sup.policy.title },
      supReport,
    );

    expect(supSummary).toContain("Source: Recorded Run");
    expect(supSummary).toContain("Retired Policy Rules Cited: B-2.1-r3");
    expect(supSummary).not.toContain("Honeychecker");
    expect(supSummary).not.toContain("refund_window_days");
    expect(supSummary).not.toContain("D+:");

    const hr = getScenario("HR-088");
    const hrReport = await verify(hr.request, hr.policy, { fallbackUsed: true });
    const hrSummary = formatActionSummary(
      { title: hr.request.title, policyTitle: hr.policy.title },
      hrReport,
    );

    expect(hrSummary).toContain("Policy Text Edit Only: v7 -> v8");
    expect(hrSummary).not.toContain("Adapton Early-Cutoff");
  });

  it("formatEscalationBrief outputs plain fields, formatted USD amounts, and no SHA-256 hashes", async () => {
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

    expect(brief).toContain("Source: Live Atlassian");
    expect(brief).toContain(
      "Rule broken (T-4.2): Amount (USD) is $894,000,000 (policy requires at most $7,800,000) (https://wiki.test/p#:~:text=T%2D4.2)",
    );
    expect(brief).toContain(
      "Next step: request override sign-off from Treasury Principal Committee.",
    );
    expect(brief).not.toContain("amount_usd");
    expect(brief).not.toContain("SHA-256");
    expect(brief).not.toContain("D+:");
    expect(brief).not.toContain("$0 LLM");
  });

  it("formatAuditStampAdf uses plain language without SHA-256 or $0 LLM labels", async () => {
    const fin = getScenario("FIN-408");
    const report = await verify(fin.request, fin.policy);
    const adf = formatAuditStampAdf(
      {
        title: fin.request.title,
        policyTitle: fin.policy.title,
        policyPageUrl: "https://wiki.test/p",
        payloadDigest: "abcdef1234567890",
        receiptHash: "1234567890abcdef1234",
      },
      report,
      "Escalated to Treasury Committee",
    );
    const serialized = JSON.stringify(adf);

    expect(serialized).toContain(
      "Amount (USD) is $894,000,000 (policy requires at most $7,800,000; needs override)",
    );
    expect(serialized).toContain("Override sign-off required from: Treasury Principal Committee");
    expect(serialized).toContain("abcdef123456");
    expect(serialized).toContain("1234567890abcdef");
    expect(serialized).not.toContain("amount_usd");
    expect(serialized).not.toContain("SHA-256");
    expect(serialized).not.toContain("$0 LLM");
    expect(serialized).not.toContain("D+:");
  });

  it("auditPolicyImpactAction returns plain-language policy status without KVS/JQL, SHA-256, or DIFC jargon", async () => {
    const pageV1 = {
      id: "9001",
      title: "Treasury Wire Release SOP",
      version: { number: 1, createdAt: "2026-12-01T00:00:00.000Z" },
      body: {
        atlas_doc_format: {
          value: {
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  {
                    type: "tableRow",
                    content: ["Clause", "Field", "Operator", "Value", "Escalation", "Section"].map(
                      (h) => ({
                        type: "tableHeader",
                        content: [{ type: "paragraph", content: [{ type: "text", text: h }] }],
                      }),
                    ),
                  },
                  {
                    type: "tableRow",
                    content: [
                      "T-4.2",
                      "amount_usd",
                      "<=",
                      "$7,800,000",
                      "treasury-principal-override",
                      "4-2",
                    ].map((c) => ({
                      type: "tableCell",
                      content: [{ type: "paragraph", content: [{ type: "text", text: c }] }],
                    })),
                  },
                  {
                    type: "tableRow",
                    content: [
                      "T-4.3",
                      "amount_usd",
                      "<=",
                      "$25,000,000",
                      "treasury-principal-override",
                      "4-3",
                    ].map((c) => ({
                      type: "tableCell",
                      content: [{ type: "paragraph", content: [{ type: "text", text: c }] }],
                    })),
                  },
                ],
              },
            ],
          },
        },
      },
      _links: { base: "https://site.test/wiki", webui: "/spaces/TREAS/pages/9001/SOP" },
    };

    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        }
        return { ok: true, status: 200, json: async () => pageV1 };
      },
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ total: 0, issues: [] }),
      }),
    } as never);

    try {
      const res = await auditPolicyImpactAction({ target: "9001" });
      expect(res.summary).toContain("Source: Live Atlassian");
      expect(res.summary).toContain("Superseded rules (covered by a stricter rule): T-4.3");
      expect(res.summary).toContain(
        "Unassigned override rules (no approver group listed): Treasury Principal Override",
      );
      expect(res.summary).toContain("Linked Jira issues: none linked to this policy yet.");
      expect(res.summary).not.toContain("KVS/JQL");
      expect(res.summary).not.toContain("SHA-256");
      expect(res.summary).not.toContain("Semantic diff");
      expect(res.summary).not.toContain("Orphaned escalation tags");
    } finally {
      userSpy.mockRestore();
    }
  });
});
