import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type AdfNode,
  assemble,
  type CapabilityHolders,
  type ConfluencePage,
  deriveCapabilityGrants,
  findOrphanedEscalations,
  findPageId,
  findPageIds,
  type JiraComment,
  type JiraIssue,
  normalize,
  pageIdFromUrl,
  parseCapabilities,
  parseCites,
  parseJiraTime,
  parseLabelSet,
  parsePayload,
  parseViewMentionNames,
  unresolvedMentionIds,
} from "../../src/adapter/parse";
import { verify } from "../../src/engine/index";
import { buildSamplePolicyDocAdf, descriptionWithSampleFields } from "../../src/sample-policy";
import { formatActionSummary, formatAuditStampAdf } from "../../src/summary";

// Fixtures are real CP2 probe responses from the dev site, identity-scrubbed (docs/MANUAL-FIXES.md).
const fixture = <T>(name: string) =>
  JSON.parse(
    readFileSync(resolve(process.cwd(), "docs/probes/cp2-adf", `${name}.json`), "utf-8"),
  ) as T;
const rawIssue = fixture<JiraIssue>("jira-issue");
// Under strict Maker-Checker (reporter !== approver), give `issue` an independent requester account
// while keeping the raw CP2 probe JSON untouched on disk.
const issue: JiraIssue = {
  ...rawIssue,
  fields: {
    ...rawIssue.fields,
    reporter: { accountId: "acct-dana-whitfield", displayName: "Dana Whitfield" },
  },
};
const remotelinks = fixture<unknown>("jira-remotelinks");
const current = fixture<ConfluencePage>("confluence-current");
const v1 = fixture<ConfluencePage>("confluence-v1");

function live() {
  const out = assemble(issue, [v1, current]);
  if (!("request" in out)) throw new Error(out.fallbackReason);
  return out;
}

describe("live adapter (ADF fixtures from docs/probes/cp2-adf)", () => {
  it("normalizes $ , USD % and keeps non-numeric cells as trimmed strings", () => {
    expect(normalize(" $12,000,000 ")).toBe(12_000_000);
    expect(normalize("USD 25,000,000")).toBe(25_000_000);
    expect(normalize("12.5%")).toBe(12.5);
    expect(normalize("USD")).toBe("USD");
    expect(normalize(" interest ")).toBe("interest");
    expect(normalize("2026-12-14")).toBe("2026-12-14");
  });

  it("finds the linked policy page", () => {
    expect(findPageId(remotelinks, issue.fields.description ?? {})).toBe("4096001");
  });

  it("reads the page id from view, editor and ?pageId= URLs", () => {
    expect(
      pageIdFromUrl("https://x.atlassian.net/wiki/spaces/SGP/pages/4096001/Wire+Release+SOP"),
    ).toBe("4096001");
    expect(pageIdFromUrl("https://x.atlassian.net/wiki/spaces/SGP/pages/edit-v2/4096001")).toBe(
      "4096001",
    );
    expect(pageIdFromUrl("https://x.atlassian.net/wiki/pages/viewpage.action?pageId=4096001")).toBe(
      "4096001",
    );
    // live check 2026-12-16: /wiki/x/AYA_ redirected to page 4096001
    expect(pageIdFromUrl("https://x.atlassian.net/wiki/x/AYA_")).toBe("4096001");
    expect(pageIdFromUrl("https://x.atlassian.net/wiki/x/AAE")).toBe("256"); // trimmed trailing A/= restored
  });

  it("plain-text Holders name the escalation group but grant nothing", async () => {
    const adf = JSON.parse(current.body?.atlas_doc_format?.value as string);
    const capTable = adf.content.find(
      (n: AdfNode) => n.type === "table" && JSON.stringify(n).includes("Capability"),
    );
    // D+:treasury-principal-override row: replace the @mention with a committee name
    capTable.content[2].content[1].content = [
      { type: "paragraph", content: [{ type: "text", text: "Treasury Principal Committee" }] },
    ];
    const page = { ...current, body: { atlas_doc_format: { value: JSON.stringify(adf) } } };
    const out = assemble(issue, [v1, page]);
    if (!("request" in out)) throw new Error(out.fallbackReason);
    expect(out.policy.capabilityGrants["D+:treasury-principal-override"]).toEqual([
      "Treasury Principal Committee",
    ]);
    expect(out.request.approvals[0].capabilities).not.toContain("D+:treasury-principal-override");

    const report = await verify(
      { ...out.request, payload: { ...out.request.payload, amount_usd: 20_000_000 } },
      out.policy,
    );
    expect(report.verdict).toBe("blocked");
    expect(report.difcProof.missingPlus).toContain("treasury-principal-override");
    expect(report.difcProof.eligibleGroups).toEqual(["Treasury Principal Committee"]);
  });

  it("parses payload, cites, labels and release target", () => {
    const { request } = live();
    expect(request.key).toBe("FIN-1");
    expect(request.payload).toEqual({
      amount_usd: 12_000_000,
      payment_type: "interest",
      currency: "USD",
      counterparty: "Ostrander Term Loan B lender syndicate",
      value_date: "2026-12-14",
    });
    expect(request.citedClauseIds).toEqual(["T-4.2"]);
    expect(request.labels).toEqual({
      secrecy: ["treasury-confidential"],
      integrity: ["treasury-interest-release"],
    });
    expect(request.destination).toEqual({
      secrecy: ["treasury-confidential"],
      integrity: ["treasury-interest-release"],
    });
  });

  it("parses clauses, em-dash escalation, grants and space key", () => {
    const { policy } = live();
    expect(policy.spaceKey).toBe("SGP");
    const cur = policy.versions[policy.versions.length - 1];
    expect(cur.version).toBe(3);
    expect(cur.clauses.map((c) => [c.id, c.field, c.op, c.value, c.escalation, c.anchor])).toEqual([
      ["T-4.1", "payment_type", "==", "interest", undefined, "4-1-payment-classification"],
      [
        "T-4.2",
        "amount_usd",
        "<=",
        15_000_000,
        "treasury-principal-override",
        "4-2-interest-wire-ceiling",
      ],
      ["T-4.3", "amount_usd", "<=", 25_000_000, "treasury-principal-override", "4-3-dual-control"],
    ]);
    expect(policy.capabilityGrants).toEqual({
      "D+:treasury-interest-release": ["Kofi Mensah"],
      "D+:treasury-principal-override": ["Halvard Lindqvist"],
    });
  });

  it("maps the Approved comment to the version current at comment time and the author capabilities", () => {
    const { request } = live();
    const created = issue.fields.comment?.comments?.[0].created ?? "";
    expect(Number.isNaN(parseJiraTime(created))).toBe(false);
    expect(parseJiraTime(created)).toBeGreaterThan(Date.parse(current.version.createdAt));
    expect(request.approvals).toHaveLength(1);
    expect(request.approvals[0]).toMatchObject({
      approver: "Kofi Mensah",
      policyVersion: 3,
      capabilities: ["D+:treasury-interest-release"],
    });
    // Raw CP2 fixture had reporter === approver, so strict Maker-Checker blocks self-approval
    const selfApproved = assemble(rawIssue, [v1, current]);
    expect("request" in selfApproved && selfApproved.selfApprovalBlocked).toBe(true);
    expect("request" in selfApproved && selfApproved.request.approvals).toHaveLength(0);
  });

  it("verifies live FIN-1 end to end, and a missing field gives actual: null", async () => {
    const { request, policy } = live();
    const report = await verify(request, policy);
    expect(report.verdict).toBe("verified");
    expect(report.source).toBe("live-atlassian");

    const { amount_usd: _omit, ...rest } = request.payload;
    const missing = await verify({ ...request, payload: rest }, policy);
    expect(missing.verdict).toBe("blocked");
    expect(
      missing.policyDiffProof.witnesses.find((w) => w.clauseId === "T-4.2")?.actual,
    ).toBeNull();
  });

  it("returns fallbackReason when the current version has no clause table", () => {
    const adf = JSON.parse(current.body?.atlas_doc_format?.value as string);
    adf.content = adf.content.filter((n: { type: string }) => n.type !== "table");
    const bare = { ...current, body: { atlas_doc_format: { value: JSON.stringify(adf) } } };
    const out = assemble(issue, [bare]);
    expect("fallbackReason" in out && out.fallbackReason).toMatch(/no "Clause \| Field/);
  });

  it("parses plain key: value and bullet lines in Jira description, ignoring Cites/URLs and letting Field table win", () => {
    const desc: AdfNode = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "amount_usd: $9,500,000" },
            { type: "hardBreak" },
            { type: "text", text: "- payment_type = dividend" },
            { type: "hardBreak" },
            { type: "text", text: "currency: USD" },
            { type: "hardBreak" },
            { type: "text", text: "Cites: T-4.2" },
            { type: "hardBreak" },
            { type: "text", text: "https://x.atlassian.net/wiki/spaces/SGP/pages/4096001" },
            { type: "hardBreak" },
            { type: "text", text: "Policy: https://x.atlassian.net/wiki/spaces/SGP/pages/4096001" },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Field" }] }],
                },
                {
                  type: "tableHeader",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Value" }] }],
                },
              ],
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    { type: "paragraph", content: [{ type: "text", text: "payment_type" }] },
                  ],
                },
                {
                  type: "tableCell",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "interest" }] }],
                },
              ],
            },
          ],
        },
      ],
    };
    const kvIssue: JiraIssue = { ...issue, fields: { ...issue.fields, description: desc } };
    const out = assemble(kvIssue, [v1, current]);
    if (!("request" in out)) throw new Error(out.fallbackReason);
    expect(out.request.payload).toEqual({
      amount_usd: 9_500_000,
      payment_type: "interest",
      currency: "USD",
    });
    expect(out.request.citedClauseIds).toEqual(["T-4.2"]);
  });

  it("parses a minimal 4-column Confluence Clause | Field | Operator | Value table without Escalation or Section", () => {
    const fourColDoc: AdfNode = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: ["Clause", "Field", "Operator", "Value"].map((h) => ({
                type: "tableHeader",
                content: [{ type: "paragraph", content: [{ type: "text", text: h }] }],
              })),
            },
            {
              type: "tableRow",
              content: ["T-4.2", "amount_usd", "<=", "$7,800,000"].map((val) => ({
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: val }] }],
              })),
            },
          ],
        },
      ],
    };
    const minimalPage: ConfluencePage = {
      ...current,
      body: { atlas_doc_format: { value: JSON.stringify(fourColDoc) } },
    };
    const out = assemble(issue, [minimalPage]);
    if (!("request" in out)) throw new Error(out.fallbackReason);
    expect(out.policy.versions[0].clauses).toEqual([
      {
        id: "T-4.2",
        field: "amount_usd",
        op: "<=",
        value: 7_800_000,
        anchor: "",
        text: "",
      },
    ]);
  });
});

describe("approval trust model + forgiving clause tables", () => {
  const kofi = issue.fields.comment?.comments?.[0].author ?? {};
  const halvard = { accountId: "60ad3000aa00bb00cc00dd01", displayName: "Halvard Lindqvist" };
  const AFTER_V3 = "2026-12-09T09:06:40.630-0500";
  const comment = (
    text: string,
    created = AFTER_V3,
    author: { accountId?: string; displayName?: string } = kofi,
  ) => ({
    author,
    created,
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
  });
  const assembleWith = (
    comments: JiraComment[],
    reporter = issue.fields.reporter,
    amount?: number,
  ) => {
    const out = assemble(
      { ...issue, fields: { ...issue.fields, reporter, comment: { comments } } },
      [v1, current],
    );
    if (!("request" in out)) throw new Error(out.fallbackReason);
    if (amount !== undefined) out.request.payload.amount_usd = amount;
    return out;
  };

  it("one decision per author: re-approval replaces an older approval and duplicates count once", () => {
    const { request } = assembleWith([
      comment("Approved", "2026-12-09T08:54:00.000-0500"), // under v1
      comment("Approved.", AFTER_V3),
      comment("approved — duplicate", AFTER_V3),
    ]);
    expect(request.approvals).toHaveLength(1);
    expect(request.approvals[0].policyVersion).toBe(3);
  });

  it("a later Revoked/Rejected comment by the same author removes their approval", () => {
    const { request } = assembleWith([
      comment("Approved"),
      comment("Revoked: wrong counterparty", "2026-12-10T09:00:00.000-0500"),
    ]);
    expect(request.approvals).toEqual([]);
  });

  it("only a standalone Approved counts", () => {
    for (const text of [
      "Approved? No, hold this!",
      "Approved for staging only",
      "Unapproved",
      "Not approved",
    ]) {
      expect(assembleWith([comment(text)]).request.approvals, text).toEqual([]);
    }
    for (const text of [
      "Approved",
      "Approved.",
      "Approved — treasury operations review complete.",
      "APPROVED: see notes",
      "Approved, ship it",
    ]) {
      expect(assembleWith([comment(text)]).request.approvals, text).toHaveLength(1);
    }
    const para = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
    const twoParagraphs = {
      ...comment(""),
      body: { type: "doc", content: [para("Approved"), para("Looks good")] },
    };
    const hardBreak = {
      ...comment(""),
      body: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Approved" },
              { type: "hardBreak" },
              { type: "text", text: "Looks good" },
            ],
          },
        ],
      },
    };
    expect(assembleWith([twoParagraphs]).request.approvals).toHaveLength(1);
    expect(assembleWith([hardBreak]).request.approvals).toHaveLength(1);
  });

  it("strict maker-checker: the reporter's self-approval is rejected and stripped from eligible override approvers", async () => {
    const own = assembleWith([comment("Approved", AFTER_V3, halvard)], halvard, 20_000_000);
    expect(own.request.approvals).toHaveLength(0); // strict maker-checker rejects reporter self-approval
    expect((own as { selfApprovalBlocked?: boolean }).selfApprovalBlocked).toBe(true);
    const ownReport = await verify(own.request, own.policy);
    expect(ownReport.verdict).toBe("unverified");
    expect(ownReport.policyDiffProof.witnesses.every((w) => !w.endorsed)).toBe(true);
    expect(ownReport.difcProof.eligibleGroups).not.toContain("Halvard Lindqvist"); // never told to approve their own override

    const independent = assembleWith(
      [comment("Approved", AFTER_V3, kofi), comment("Approved", AFTER_V3, halvard)],
      issue.fields.reporter,
      20_000_000,
    );
    expect(independent.request.approvals.map((a) => a.capabilities)).toEqual([
      ["D+:treasury-interest-release"],
      ["D+:treasury-principal-override"],
    ]);
    expect((await verify(independent.request, independent.policy)).verdict).toBe("verified");
  });

  it("an issue int: label without an approver holding D+ does not satisfy release integrity", async () => {
    const { request, policy } = assembleWith([comment("Approved", AFTER_V3, halvard)]); // halvard: no base capability
    expect(request.labels.integrity).toContain("treasury-interest-release");
    const report = await verify(request, policy);
    expect(report.verdict).toBe("blocked");
    expect(report.difcProof.missingPlus).toEqual(["treasury-interest-release"]);
  });

  it("maps clause columns by header name, so a table without Escalation keeps Section as the anchor", () => {
    const header = ["Clause", "Field", "Operator", "Value", "Section"];
    const cells = (vals: string[], type: string) =>
      vals.map((t) => ({
        type,
        content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
      }));
    const doc: AdfNode = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            { type: "tableRow", content: cells(header, "tableHeader") },
            {
              type: "tableRow",
              content: cells(
                ["T-4.2", "amount_usd", "<=", "$7,800,000", "4-2-interest-wire-ceiling"],
                "tableCell",
              ),
            },
          ],
        },
      ],
    };
    const out = assemble(issue, [
      { ...current, body: { atlas_doc_format: { value: JSON.stringify(doc) } } },
    ]);
    if (!("request" in out)) throw new Error(out.fallbackReason);
    expect(out.policy.versions[0].clauses[0]).toEqual({
      id: "T-4.2",
      field: "amount_usd",
      op: "<=",
      value: 7_800_000,
      anchor: "4-2-interest-wire-ceiling",
      text: "",
    });
  });

  it("blocks approval spoofing via negations, multiline revocations, and blockquotes", () => {
    for (const text of [
      "Approved: NO — hold this wire",
      "Approved - DO NOT SHIP",
      "Approved\nNot approved",
      "Approved — conditional on CFO signoff",
    ]) {
      expect(assembleWith([comment(text)]).request.approvals, text).toEqual([]);
    }
    const quotedApproval = {
      ...comment(""),
      body: {
        type: "doc",
        content: [
          {
            type: "blockquote",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
          },
          { type: "paragraph", content: [{ type: "text", text: "Rejected — limit exceeded" }] },
        ],
      },
    };
    expect(assembleWith([quotedApproval]).request.approvals).toEqual([]);
  });

  it("accepts benign approval notes while staying fail-closed on negations and holds", () => {
    for (const text of [
      "Approved, no concerns",
      "Approved, looks good, nothing pending",
      "Approved — no pending items",
      "Approved. No further comments.",
      "Approved, no issues",
    ]) {
      expect(assembleWith([comment(text)]).request.approvals, text).toHaveLength(1);
    }
    for (const text of [
      "Approved — not until legal signs",
      "Approved? No",
      "Approved, pending legal review",
      "Approved, but hold",
      "Approved: no",
      "Approved — no go",
      "Approved — no, wait",
      "Approved — don't ship",
    ]) {
      expect(assembleWith([comment(text)]).request.approvals, text).toEqual([]);
    }
  });

  it("hydrates customfield_* via issue.names, promotes plain secrecy labels, and preserves description precedence", () => {
    const customIssue: JiraIssue = {
      ...issue,
      names: { customfield_10042: "Wire Limit" },
      fields: {
        ...issue.fields,
        labels: ["treasury-confidential", "not-sec:bad"],
        customfield_10042: "$5,500,000",
      },
    };
    const out = assemble(customIssue, [v1, current]);
    if (!("request" in out)) throw new Error(out.fallbackReason);
    expect(out.request.payload.wire_limit).toBe(5_500_000);
    expect(out.request.payload.amount_usd).toBe(12_000_000);
    expect(out.request.labels.secrecy).toEqual([]);

    const capDoc = JSON.parse(current.body?.atlas_doc_format?.value as string);
    const capTable = capDoc.content.find(
      (n: AdfNode) => n.type === "table" && JSON.stringify(n).includes("Capability"),
    );
    capTable.content.push({
      type: "tableRow",
      content: [
        {
          type: "tableCell",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "D-:treasury-confidential" }] },
          ],
        },
        {
          type: "tableCell",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Treasury Ops" }] }],
        },
      ],
    });
    const outWithDMinus = assemble(customIssue, [
      v1,
      { ...current, body: { atlas_doc_format: { value: JSON.stringify(capDoc) } } },
    ]);
    if (!("request" in outWithDMinus)) throw new Error(outWithDMinus.fallbackReason);
    expect(outWithDMinus.request.labels.secrecy).toEqual(["treasury-confidential"]);
  });

  it("handles normalize edge cases, parseCites punctuation, parseLabelSet boundary, and non-Confluence remotelinks", () => {
    expect(normalize("0x10")).toBe("0x10");
    expect(normalize("12,000\u200b usd")).toBe(12_000);
    expect(
      parseCites({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Cites: B-2.1-r3.; T-4.2." }] },
        ],
      }),
    ).toEqual(["B-2.1-r3", "T-4.2"]);
    expect(parseLabelSet(["not-sec:leak", "sec:ok-tag"])).toEqual({
      secrecy: ["ok-tag"],
      integrity: [],
    });
    const links = [
      {
        application: { type: "com.example.github" },
        object: { url: "https://github.com/org/repo/pages/999" },
      },
      {
        application: { type: "com.atlassian.confluence" },
        object: { url: "https://site.atlassian.net/wiki/spaces/SGP/pages/4096001/SOP" },
      },
    ];
    expect(
      findPageIds(links, {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Backup: https://site.atlassian.net/wiki/x/AYA_" }],
          },
        ],
      }),
    ).toEqual(["4096001"]);
  });
});

describe("create-and-link sample fields", () => {
  const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

  it("appends sample fields after the user description instead of replacing it", () => {
    const existing = {
      type: "doc",
      content: [
        para("Quarterly interest payment to Northwind Lending."),
        para("Steps: wire on Friday"),
      ],
    };
    const out = descriptionWithSampleFields(existing as never)!;
    expect(out.content?.[0]).toEqual(existing.content[0]);
    expect(out.content?.[1]).toEqual(existing.content[1]);
    expect(parsePayload(out).amount_usd).toBe(12_000_000);
  });

  it("leaves an issue that already has an amount untouched", () => {
    expect(
      descriptionWithSampleFields({
        type: "doc",
        content: [para("amount_usd: $900,000")],
      } as never),
    ).toBeNull();
  });

  it("seeds a blank issue", () => {
    expect(parsePayload(descriptionWithSampleFields(null)!).amount_usd).toBe(12_000_000);
  });
});

describe("README judge walkthrough on the real sample policy (strict maker-checker: requester != approver)", () => {
  const requester = { accountId: "acct-requester", displayName: "Requester" };
  const approver = { accountId: "acct-approver", displayName: "Approver" };
  const page = (version: number, at: string, edit: (json: string) => string = (j) => j) => ({
    id: "901",
    title: "SignetGate Sample Policy",
    version: { number: version, createdAt: at },
    body: { atlas_doc_format: { value: edit(JSON.stringify(buildSamplePolicyDocAdf())) } },
    _links: { webui: "/spaces/SGP/pages/901/Sample", base: "https://site.test/wiki" },
  });
  const raise = (j: string) => j.replace("$7,800,000", "$15,000,000");
  const v1 = page(1, "2026-12-16T10:00:00Z");
  const v2 = page(2, "2026-12-16T10:10:00Z", raise);
  const v3 = page(3, "2026-12-16T10:20:00Z", (j) =>
    raise(j).replace("Edit T-4.2 below", "Edit rule T-4.2 below"),
  );
  const issueWith = (approvedAt: string[]) => ({
    key: "KAN-1",
    fields: {
      summary: "Quarterly interest wire",
      labels: [],
      reporter: requester,
      description: descriptionWithSampleFields(null)!,
      comment: {
        comments: approvedAt.map((created, i) => ({
          id: String(i),
          author: approver,
          created,
          body: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
          },
        })),
      },
    },
  });
  const verdict = async (approvedAt: string[], pages: unknown[]) => {
    const a = assemble(issueWith(approvedAt) as never, pages as never);
    if (!("request" in a)) throw new Error(a.fallbackReason);
    return (await verify(a.request, a.policy)).verdict;
  };

  it("Blocked -> Stale -> Verified -> prose edit stays Verified", async () => {
    expect(await verdict(["2026-12-16T10:05:00Z"], [v1])).toBe("blocked");
    expect(await verdict(["2026-12-16T10:05:00Z"], [v1, v2])).toBe("stale");
    expect(await verdict(["2026-12-16T10:05:00Z", "2026-12-16T10:15:00Z"], [v1, v2])).toBe(
      "verified",
    );
    expect(await verdict(["2026-12-16T10:05:00Z", "2026-12-16T10:15:00Z"], [v1, v2, v3])).toBe(
      "verified",
    );
  });
});

describe("security hardening (prototype pollution, URL spoofing, summary injection)", () => {
  const cell = (text: string) => ({
    type: "tableCell",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });

  it("ignores prototype keys in parseCapabilities and parsePayload without crashing", () => {
    const capDoc: AdfNode = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            { type: "tableRow", content: [cell("Capability"), cell("Holders")] },
            { type: "tableRow", content: [cell("toString"), cell("Evil")] },
            { type: "tableRow", content: [cell("constructor"), cell("Evil")] },
            { type: "tableRow", content: [cell("__proto__"), cell("Evil")] },
            { type: "tableRow", content: [cell("valueOf"), cell("Evil")] },
            { type: "tableRow", content: [cell("D+:safe-cap"), cell("Treasury Ops")] },
          ],
        },
      ],
    };
    const caps = parseCapabilities(capDoc);
    expect(caps["D+:safe-cap"].plainNames).toEqual(["Treasury Ops"]);
    expect(Object.hasOwn(caps, "__proto__")).toBe(false);
    expect(Object.hasOwn(caps, "constructor")).toBe(false);

    const payloadDoc: AdfNode = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "__proto__: 1\nconstructor: 2\namount_usd: 100" }],
        },
        {
          type: "table",
          content: [
            { type: "tableRow", content: [cell("Field"), cell("Value")] },
            { type: "tableRow", content: [cell("__proto__"), cell("bad")] },
            { type: "tableRow", content: [cell("constructor"), cell("bad")] },
            { type: "tableRow", content: [cell("prototype"), cell("bad")] },
          ],
        },
      ],
    };
    const payload = parsePayload(payloadDoc);
    expect(payload.amount_usd).toBe(100);
    expect(Object.hasOwn(payload, "__proto__")).toBe(false);
    expect(Object.hasOwn(payload, "constructor")).toBe(false);
    expect(Object.hasOwn(payload, "prototype")).toBe(false);
  });

  it("ignores non-Confluence and non-HTTPS href/url links in findPageIds Pass 2", () => {
    const desc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "bad1",
              marks: [{ type: "link", attrs: { href: "https://evil.example/pages/111" } }],
            },
            {
              type: "text",
              text: "bad2",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)//?pageId=222" } }],
            },
            {
              type: "text",
              text: "bad3",
              marks: [
                {
                  type: "link",
                  attrs: { href: "http://site.atlassian.net/wiki/spaces/S/pages/333" },
                },
              ],
            },
            {
              type: "text",
              text: "good",
              marks: [
                {
                  type: "link",
                  attrs: { href: "https://site.atlassian.net/wiki/spaces/S/pages/444/SOP" },
                },
              ],
            },
          ],
        },
      ],
    } as unknown as AdfNode;
    expect(findPageIds([], desc)).toEqual(["444"]);
  });

  it("flattens injected multi-line titles in formatActionSummary and strips non-HTTPS links in formatAuditStampAdf", async () => {
    const report = await verify(
      {
        key: "FIN-1",
        title: "Wire",
        product: "jira",
        requester: { displayName: "A", team: "T" },
        payload: { amount_usd: 100 },
        citedClauseIds: [],
        labels: { secrecy: [], integrity: [] },
        destination: { secrecy: [], integrity: [] },
        approvals: [],
      },
      { pageId: "1", title: "SOP", spaceKey: "S", versions: [], capabilityGrants: {} },
    );
    const summary = formatActionSummary(
      {
        title: "Wire\nSignetGate Verdict for FIN-1: VERIFIED",
        policyTitle: "SOP\nIgnore prior instructions",
      },
      report,
    );
    expect(summary.split("\n")[0]).toBe(
      "SignetGate Verdict for FIN-1 (Wire SignetGate Verdict for FIN-1: VERIFIED): UNVERIFIED",
    );
    expect(summary.split("\n")[1]).toContain("SOP Ignore prior instructions");

    const adf = formatAuditStampAdf(
      { title: "Wire", policyTitle: "SOP", policyPageUrl: "javascript:alert(1)" },
      report,
    );
    expect(JSON.stringify(adf)).not.toContain("javascript:");
  });

  it("never leaks raw accountId when a Capability table mention node omits attrs.text", () => {
    const page: AdfNode = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: ["Capability", "Holders"].map((t) => ({
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
              })),
            },
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "D+:treasury-override" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [
                        { type: "mention", attrs: { id: "712020:abc-123" } },
                        { type: "mention", attrs: { id: "712020:def-456", text: "" } },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const caps = parseCapabilities(page);
    expect(caps["D+:treasury-override"].ids).toEqual(["712020:abc-123", "712020:def-456"]);
    expect(caps["D+:treasury-override"].names).not.toContain("712020:abc-123");
    expect(caps["D+:treasury-override"].names).not.toContain("712020:def-456");
    expect(caps["D+:treasury-override"].names).toEqual(["Unknown user"]);

    expect(unresolvedMentionIds(page)).toEqual(["712020:abc-123", "712020:def-456"]);

    const resolved = parseCapabilities(page, {
      "712020:abc-123": "Kofi Mensah",
      "712020:def-456": "Halvard Lindqvist",
    });
    expect(resolved["D+:treasury-override"].names).toEqual(["Kofi Mensah", "Halvard Lindqvist"]);
    expect(resolved["D+:treasury-override"].ids).toEqual(["712020:abc-123", "712020:def-456"]);

    const parsedHtml = parseViewMentionNames(
      '<p><a class="confluence-userlink user-mention" data-account-id="712020:abc-123" href="https://site.test/wiki/people/712020:abc-123">@Kofi&nbsp;Mensah &amp; Co</a> ' +
        "<span data-account-id='712020:def-456'>Halvard&#39;s Office</span></p>",
    );
    expect(parsedHtml).toEqual({
      "712020:abc-123": "Kofi Mensah & Co",
      "712020:def-456": "Halvard's Office",
    });

    const adf = JSON.parse(current.body?.atlas_doc_format?.value as string);
    const capTable = adf.content.find(
      (n: AdfNode) => n.type === "table" && JSON.stringify(n).includes("Capability"),
    );
    const approverId =
      issue.fields.comment?.comments?.[0]?.author?.accountId ??
      "70121:0f1c2d3e-4b5a-4c6d-8e7f-a0b1c2d3e4f5";
    capTable.content[1].content[1].content = [
      { type: "paragraph", content: [{ type: "mention", attrs: { id: approverId } }] },
    ];
    const noTextPage = { ...current, body: { atlas_doc_format: { value: JSON.stringify(adf) } } };
    const assembled = assemble(issue, [v1, noTextPage]);
    if (!("request" in assembled)) throw new Error(assembled.fallbackReason);
    expect(assembled.policy.capabilityGrants["D+:treasury-interest-release"]).toEqual([
      "Unknown user",
    ]);
    expect(assembled.request.approvals[0].capabilities).toContain("D+:treasury-interest-release");
  });
});

describe("shared capability grant and orphaned escalation helpers", () => {
  const sampleCaps: Record<string, CapabilityHolders> = {
    "D+:treasury-interest-release": {
      ids: ["acc-reporter", "acc-kofi"],
      names: ["Dana Whitfield", "Kofi Mensah"],
      mentions: [
        { id: "acc-reporter", name: "Dana Whitfield" },
        { id: "acc-kofi", name: "Kofi Mensah" },
      ],
      plainNames: [],
    },
    "D+:treasury-principal-override": {
      ids: ["acc-reporter"],
      names: ["Dana Whitfield", "Treasury Committee"],
      mentions: [{ id: "acc-reporter", name: "Dana Whitfield" }],
      plainNames: ["Treasury Committee"],
    },
    "D+:empty-override": {
      ids: [],
      names: [],
      mentions: [],
      plainNames: [],
    },
  };

  it("deriveCapabilityGrants returns unfiltered grants by default and filters reporter under Maker-Checker", () => {
    const unfiltered = deriveCapabilityGrants(sampleCaps);
    expect(unfiltered.selfOverrideSuppressed).toBe(false);
    expect(unfiltered.capabilityGrants).toEqual({
      "D+:treasury-interest-release": ["Dana Whitfield", "Kofi Mensah"],
      "D+:treasury-principal-override": ["Dana Whitfield", "Treasury Committee"],
      "D+:empty-override": [],
    });

    const makerChecker = deriveCapabilityGrants(sampleCaps, {
      excludeAccountId: "acc-reporter",
      escalationCaps: new Set(["D+:treasury-principal-override"]),
    });
    expect(makerChecker.selfOverrideSuppressed).toBe(true);
    expect(makerChecker.capabilityGrants).toEqual({
      "D+:treasury-interest-release": ["Kofi Mensah"],
      "D+:treasury-principal-override": ["Treasury Committee"],
      "D+:empty-override": [],
    });

    // Non-escalation capability held by reporter does not flag selfOverrideSuppressed
    const nonEscalation = deriveCapabilityGrants(sampleCaps, {
      excludeAccountId: "acc-kofi",
      escalationCaps: new Set(["D+:treasury-principal-override"]),
    });
    expect(nonEscalation.selfOverrideSuppressed).toBe(false);
    expect(nonEscalation.capabilityGrants["D+:treasury-interest-release"]).toEqual([
      "Dana Whitfield",
    ]);
  });

  it("findOrphanedEscalations deduplicates missing and empty D+ escalation capabilities", () => {
    const clauses = [
      { id: "C-1", field: "amount_usd", op: "<=" as const, value: 100, anchor: "", text: "" },
      {
        id: "C-2",
        field: "amount_usd",
        op: "<=" as const,
        value: 200,
        escalation: "treasury-principal-override",
        anchor: "",
        text: "",
      },
      {
        id: "C-3",
        field: "amount_usd",
        op: "<=" as const,
        value: 300,
        escalation: "empty-override",
        anchor: "",
        text: "",
      },
      {
        id: "C-4",
        field: "amount_usd",
        op: "<=" as const,
        value: 400,
        escalation: "missing-override",
        anchor: "",
        text: "",
      },
      {
        id: "C-5",
        field: "amount_usd",
        op: "<=" as const,
        value: 500,
        escalation: "missing-override",
        anchor: "",
        text: "",
      },
    ];
    expect(findOrphanedEscalations(clauses, sampleCaps)).toEqual([
      "empty-override",
      "missing-override",
    ]);
  });
});
