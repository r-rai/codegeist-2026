import api from "@forge/api";
import { kvs } from "@forge/kvs";
import { describe, expect, it, vi } from "vitest";
import { hydrate, hydratePolicyPage, type Requester } from "../../src/adapter/hydrate";
import * as parseMod from "../../src/adapter/parse";
import {
  type AdfNode,
  assemble,
  type ConfluencePage,
  type JiraIssue,
  normalize,
} from "../../src/adapter/parse";
import * as engine from "../../src/engine/index";
import { verify } from "../../src/engine/index";
import * as indexMod from "../../src/index";
import { postAuditComment, verifyLiveOrRecorded } from "../../src/service";
import { loadAuditReceipt, saveAuditReceipt } from "../../src/store";

function doc(nodes: AdfNode[]): AdfNode {
  return { type: "doc", content: nodes };
}

function p(text: string): AdfNode {
  return { type: "paragraph", content: [{ type: "text", text }] };
}

function table(headers: string[], rows: (string | AdfNode[])[][]): AdfNode {
  const cell = (type: "tableHeader" | "tableCell", val: string | AdfNode[]): AdfNode => ({
    type,
    content: Array.isArray(val) ? [{ type: "paragraph", content: val }] : [p(val)],
  });
  return {
    type: "table",
    content: [
      { type: "tableRow", content: headers.map((h) => cell("tableHeader", h)) },
      ...rows.map((r) => ({ type: "tableRow", content: r.map((c) => cell("tableCell", c)) })),
    ],
  };
}

function mention(id: string, text: string): AdfNode {
  return { type: "mention", attrs: { id, text } };
}

function basePolicyPage(opts?: {
  id?: string;
  version?: number;
  publishedAt?: string;
  webui?: string;
  capMentionId?: string;
  capPlain?: string;
  releaseRows?: string[][];
  clauses?: string[][];
}): ConfluencePage {
  const clauses = opts?.clauses ?? [
    ["T-4.1", "payment_type", "==", "interest", "—", "4-1"],
    ["T-4.2", "amount_usd", "<=", "$7,800,000", "treasury-principal-override", "4-2"],
  ];
  const holderNodes: AdfNode[] = [];
  if (opts?.capMentionId) holderNodes.push(mention(opts.capMentionId, "@Approver"));
  if (opts?.capPlain ?? (!opts?.capMentionId ? "Treasury Principal Committee" : "")) {
    holderNodes.push({ type: "text", text: opts?.capPlain ?? "Treasury Principal Committee" });
  }
  const releaseRows = opts?.releaseRows ?? [["Secrecy", "sec:treasury-confidential"]];
  return {
    id: opts?.id ?? "4096001",
    title: "Meridian Treasury — Wire Release SOP",
    version: {
      number: opts?.version ?? 1,
      createdAt: opts?.publishedAt ?? "2026-12-01T00:00:00.000Z",
    },
    body: {
      atlas_doc_format: {
        value: doc([
          table(["Clause", "Field", "Operator", "Value", "Escalation", "Section"], clauses),
          table(["Capability", "Holders"], [["D+:treasury-principal-override", holderNodes]]),
          table(["Release target", "Value"], releaseRows),
        ]),
      },
    },
    _links: {
      base: "https://site.test/wiki",
      webui: opts?.webui ?? "/spaces/TREAS/pages/4096001/SOP",
    },
  };
}

describe("Corporate Governance & Security Audit Controls (Observations #1-#10)", () => {
  it("#1 invalidates approvals posted before a Jira payload edit (changelog TOCTOU) and computes deterministic payload SHA-256", async () => {
    const computePayloadDigest = (engine as Record<string, unknown>).computePayloadDigest as
      | ((
          payload: Record<string, unknown>,
          cites?: string[],
          labels?: { secrecy: string[]; integrity: string[] },
        ) => Promise<string>)
      | undefined;
    expect(typeof computePayloadDigest).toBe("function");
    const d1 = await computePayloadDigest!({ b: 2, a: 1 }, ["T-4.2", "T-4.1"], {
      secrecy: ["s1"],
      integrity: [],
    });
    const d2 = await computePayloadDigest!({ a: 1, b: 2 }, ["T-4.1", "T-4.2"], {
      secrecy: ["s1"],
      integrity: [],
    });
    const d3 = await computePayloadDigest!({ a: 999, b: 2 }, ["T-4.1", "T-4.2"], {
      secrecy: ["s1"],
      integrity: [],
    });
    expect(d1).toBe(d2);
    expect(d1).not.toBe(d3);

    const issue = {
      key: "FIN-50",
      fields: {
        summary: "Wire release",
        reporter: { accountId: "req-1", displayName: "Dana" },
        description: doc([p("amount_usd: $7,500,000"), p("payment_type: interest")]),
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob Chen" },
              created: "2026-12-10T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
      changelog: {
        histories: [
          {
            created: "2026-12-10T10:05:00.000Z",
            author: { accountId: "req-1", displayName: "Dana" },
            items: [
              {
                field: "description",
                fromString: "amount_usd: $50,000",
                toString: "amount_usd: $7,500,000",
              },
            ],
          },
        ],
      },
    } as unknown as JiraIssue;

    const assembled = assemble(issue, [basePolicyPage()]);
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      expect(assembled.request.approvals).toHaveLength(0);
      expect((assembled as Record<string, unknown>).tamperedApprovers).toEqual(["Bob Chen"]);
      const report = await verify(assembled.request, assembled.policy);
      expect(report.verdict).toBe("unverified");
    }
  });

  it("#2 includes Capability | Holders and Release target changes in semantic policy SHA-256 digest", async () => {
    const v1 = basePolicyPage({
      version: 1,
      publishedAt: "2026-12-01T00:00:00.000Z",
      capMentionId: "user-a",
    });
    const v2 = basePolicyPage({
      version: 2,
      publishedAt: "2026-12-05T00:00:00.000Z",
      capMentionId: "user-b",
    });
    const issue: JiraIssue = {
      key: "FIN-51",
      fields: {
        summary: "In-policy wire",
        reporter: { accountId: "req-1", displayName: "Dana" },
        description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
        labels: ["sec:treasury-confidential"],
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob Chen" },
              created: "2026-12-02T00:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    };
    const assembled = assemble(issue, [v1, v2]);
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      const report = await verify(assembled.request, assembled.policy);
      expect(report.stalenessProof.earlyCutoff).toBe(false);
      expect(report.stalenessProof.stale).toBe(true);
      expect(report.verdict).toBe("stale");
    }
  });

  it("#3 rejects Confluence personal spaces (~*) and fails closed when multiple linked pages carry Clause tables", async () => {
    const personal = basePolicyPage({ webui: "/spaces/~712020attacker/pages/999/My+Lax+SOP" });
    const issue: JiraIssue = {
      key: "FIN-52",
      fields: {
        summary: "Personal space hijack attempt",
        description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
      },
    };
    const resPersonal = assemble(issue, [personal]);
    expect("fallbackReason" in resPersonal).toBe(true);
    if ("fallbackReason" in resPersonal) {
      expect(resPersonal.fallbackReason).toMatch(/personal Confluence space/i);
    }

    const pageA = basePolicyPage({ id: "101", webui: "/spaces/TREAS/pages/101/SOP-A" });
    const pageB = basePolicyPage({ id: "202", webui: "/spaces/FIN/pages/202/SOP-B" });
    const mockClient: Requester = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/TREAS/pages/101/SOP-A" } },
              { object: { url: "https://site.test/wiki/spaces/FIN/pages/202/SOP-B" } },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            key: "FIN-53",
            fields: {
              summary: "Two policies",
              description: doc([p("amount_usd: $100"), p("payment_type: interest")]),
              labels: [],
            },
          }),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        const pg = u.includes("/101") ? pageA : pageB;
        return { ok: true, status: 200, json: async () => pg };
      },
    } as unknown as Requester;

    const multi = await hydrate("FIN-53", mockClient);
    expect("fallbackReason" in multi).toBe(true);
    if ("fallbackReason" in multi) {
      expect(multi.fallbackReason).toMatch(/multiple Confluence policy pages/i);
    }
  });

  it("#4 orders decisions and pins policyVersion using max(comment.created, comment.updated)", () => {
    const v1 = basePolicyPage({ version: 1, publishedAt: "2026-12-01T00:00:00.000Z" });
    const v2 = basePolicyPage({ version: 2, publishedAt: "2026-12-03T00:00:00.000Z" });

    // Case A: earlier 10:00 comment edited to "Revoked" at 10:30 overrides 10:05 "Approved"
    const revokedByEdit = assemble(
      {
        key: "FIN-54",
        fields: {
          description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob" },
                created: "2026-12-02T10:00:00.000Z",
                updated: "2026-12-02T10:30:00.000Z",
                body: doc([p("Revoked")]),
              } as never,
              {
                author: { accountId: "app-1", displayName: "Bob" },
                created: "2026-12-02T10:05:00.000Z",
                updated: "2026-12-02T10:05:00.000Z",
                body: doc([p("Approved")]),
              } as never,
            ],
          },
        },
      },
      [v1, v2],
    );
    expect("request" in revokedByEdit && revokedByEdit.request.approvals).toEqual([]);

    // Case B: v1 comment edited to "Approved" after v2 published pins policyVersion = 2
    const editedToApprove = assemble(
      {
        key: "FIN-55",
        fields: {
          description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob" },
                created: "2026-12-02T10:00:00.000Z",
                updated: "2026-12-04T10:00:00.000Z",
                body: doc([p("Approved")]),
              } as never,
            ],
          },
        },
      },
      [v1, v2],
    );
    expect(
      "request" in editedToApprove && editedToApprove.request.approvals[0]?.policyVersion,
    ).toBe(2);
  });

  it("#5 enforces strict maker-checker by default and dual-control quorum when declared in Release target", async () => {
    const dualPage = basePolicyPage({
      releaseRows: [
        ["Secrecy", "sec:treasury-confidential"],
        ["Governance", "dual-control"],
      ],
    });
    const mkIssue = (approverIds: string[]): JiraIssue => ({
      key: "FIN-56",
      fields: {
        reporter: { accountId: "req-1", displayName: "Reporter Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
        comment: {
          comments: approverIds.map((id, i) => ({
            author: { accountId: id, displayName: `User ${id}` },
            created: `2026-12-05T10:0${i}:00.000Z`,
            body: doc([p("Approved")]),
          })),
        },
      },
    });

    // Strict default Maker-Checker: even without dual-control table row, reporter self-approval is rejected
    const solo = assemble(mkIssue(["req-1"]), [basePolicyPage()]);
    expect("request" in solo).toBe(true);
    if ("request" in solo) {
      expect((solo as Record<string, unknown>).selfApprovalBlocked).toBe(true);
      expect(solo.request.approvals).toHaveLength(0);
      const rSolo = await verify(solo.request, solo.policy);
      expect(rSolo.verdict).toBe("unverified");
    }

    // Default policy with 1 independent approver => verified
    const defaultIndependent = assemble(mkIssue(["app-1"]), [basePolicyPage()]);
    expect("request" in defaultIndependent).toBe(true);
    if ("request" in defaultIndependent) {
      expect((defaultIndependent as Record<string, unknown>).selfApprovalBlocked).toBe(false);
      const rInd = await verify(defaultIndependent.request, defaultIndependent.policy);
      expect(rInd.verdict).toBe("verified");
    }

    // Dual-control: reporter + 1 independent approver => reporter stripped, 1/2 quorum => blocked
    const oneValid = assemble(mkIssue(["req-1", "app-1"]), [dualPage]);
    expect("request" in oneValid).toBe(true);
    if ("request" in oneValid) {
      expect((oneValid as Record<string, unknown>).selfApprovalBlocked).toBe(true);
      const r1 = await verify(oneValid.request, oneValid.policy);
      expect(r1.verdict).toBe("blocked");
      expect(r1.quorumProof).toEqual({ ok: false, required: 2, satisfied: 1 });
    }

    // Dual-control: 2 distinct independent approvers => 2/2 quorum => verified
    const twoValid = assemble(mkIssue(["app-1", "app-2"]), [dualPage]);
    expect("request" in twoValid).toBe(true);
    if ("request" in twoValid) {
      const r2 = await verify(twoValid.request, twoValid.policy);
      expect(r2.verdict).toBe("verified");
      expect(r2.quorumProof).toEqual({ ok: true, required: 2, satisfied: 2 });
    }
  });

  it("#6 prevents a stale v1 override sign-off from endorsing a tighter v2 clause violation (stays blocked, not stale)", async () => {
    const v1 = basePolicyPage({
      version: 1,
      publishedAt: "2026-12-01T00:00:00.000Z",
      capMentionId: "chair-1",
      clauses: [["T-4.2", "amount_usd", "<=", "$10,000,000", "treasury-principal-override", "4-2"]],
    });
    const v2 = basePolicyPage({
      version: 2,
      publishedAt: "2026-12-05T00:00:00.000Z",
      capMentionId: "chair-1",
      clauses: [["T-4.2", "amount_usd", "<=", "$1,000,000", "treasury-principal-override", "4-2"]],
    });
    const assembled = assemble(
      {
        key: "FIN-57",
        fields: {
          reporter: { accountId: "req-1", displayName: "Dana" },
          labels: ["sec:treasury-confidential"],
          description: doc([p("amount_usd: $12,000,000")]),
          comment: {
            comments: [
              {
                author: { accountId: "chair-1", displayName: "Committee Chair" },
                created: "2026-12-02T00:00:00.000Z",
                body: doc([p("Approved")]),
              },
            ],
          },
        },
      },
      [v1, v2],
    );
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      const report = await verify(assembled.request, assembled.policy);
      expect(report.policyDiffProof.witnesses[0]?.endorsed).toBe(false);
      expect(report.verdict).toBe("blocked");
    }
  });

  it("#7 trips Honeychecker on unknown/truncated Cites: IDs absent from current policy and scans multi-version history in byline", async () => {
    const v25Only = basePolicyPage({ version: 25 });
    const assembled = assemble(
      {
        key: "SUP-99",
        fields: {
          labels: ["sec:treasury-confidential"],
          description: doc([
            p("amount_usd: $1,000,000"),
            p("payment_type: interest"),
            p("Cites: B-2.1-r3"),
          ]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob" },
                created: "2026-12-05T00:00:00.000Z",
                body: doc([p("Approved")]),
              },
            ],
          },
        },
      },
      [v25Only],
    );
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      const report = await verify(assembled.request, assembled.policy);
      expect(report.honeyReport.tripped).toBe(true);
      expect(report.honeyReport.retiredClauseIds).toContain("B-2.1-r3");
      expect(report.verdict).toBe("blocked");
    }

    // Byline scan: v1 had B-2.1-r3, v2 retired it, v3 only fixed prose -> hydratePolicyPage on v3 still lists B-2.1-r3
    const p1 = basePolicyPage({
      version: 1,
      clauses: [["B-2.1-r3", "refund_window_days", "<=", "90", "—", "2-1"]],
    });
    const p2 = basePolicyPage({
      version: 2,
      clauses: [["B-2.1", "refund_window_days", "<=", "30", "—", "2-1"]],
    });
    const p3 = basePolicyPage({
      version: 3,
      clauses: [["B-2.1", "refund_window_days", "<=", "30", "—", "2-1"]],
    });
    const client: Requester = {
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ number: 3 }, { number: 2 }, { number: 1 }] }),
          };
        }
        if (u.includes("version=1")) return { ok: true, status: 200, json: async () => p1 };
        if (u.includes("version=2")) return { ok: true, status: 200, json: async () => p2 };
        return { ok: true, status: 200, json: async () => p3 };
      },
      requestJira: async () => ({ ok: true, status: 200, json: async () => ({}) }),
    } as unknown as Requester;

    const inspection = await hydratePolicyPage("4096001", client);
    expect(inspection.retiredClauseIds).toContain("B-2.1-r3");
  });

  it("#8 surfaces totalLinkedCount when blast radius exceeds 8 issues and clears stale issue property on unlink", async () => {
    const kvsMap = new Map<string, unknown>([["issue-policy:FIN-88", "4096001"]]);
    const getSpy = vi
      .spyOn(kvs, "get")
      .mockImplementation(async (k: string) => kvsMap.get(k) as never);
    const delSpy = vi.spyOn(kvs, "delete").mockImplementation(async (k: string) => {
      kvsMap.delete(k);
    });
    const deletedProps: string[] = [];
    const appSpy = vi.spyOn(api, "asApp").mockReturnValue({
      requestJira: async (r: unknown, opts?: { method?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (opts?.method === "DELETE") deletedProps.push(u);
        return { ok: true, status: 204, json: async () => ({}) };
      },
    } as never);
    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/remotelink")) return { ok: true, status: 200, json: async () => [] };
        if (u.includes("/search/jql")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ total: 19, issues: [{ key: "FIN-1" }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            key: "FIN-88",
            fields: { summary: "Unlinked now", description: null, labels: [] },
          }),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    try {
      await verifyLiveOrRecorded("FIN-88", true);
      expect(deletedProps.some((u) => u.includes("/issue/FIN-88/properties/signetgate"))).toBe(
        true,
      );

      const bylineRes = (await indexMod.handler(
        {
          call: { functionKey: "inspectPolicyPage", payload: {} },
          context: { extension: { content: { id: "4096001" } } },
        } as never,
        {} as never,
      )) as { totalLinkedCount?: number };
      expect(bylineRes.totalLinkedCount).toBe(19);
    } finally {
      getSpy.mockRestore();
      delSpy.mockRestore();
      appSpy.mockRestore();
      userSpy.mockRestore();
    }
  });

  it("#9 detects edited Audit Stamp comments against app-private Forge KVS receipts and blocks workflow transitions via workflowValidatorHandler", async () => {
    const kvsStore = new Map<string, unknown>();
    let stampCommentBody: AdfNode | null = null;
    const receiptPropertyRequests: string[] = [];

    const getSpy = vi
      .spyOn(kvs, "get")
      .mockImplementation(async (k: string) => kvsStore.get(k) as never);
    const setSpy = vi.spyOn(kvs, "set").mockImplementation(async (k: string, v: unknown) => {
      kvsStore.set(k, v);
      return undefined;
    });

    const makeIssuePayload = (commentOverride?: AdfNode) => ({
      key: "FIN-90",
      fields: {
        summary: "Wire release",
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          p("amount_usd: $12,000,000"),
          p("payment_type: interest"),
          p("https://site.test/wiki/spaces/TREAS/pages/4096001/SOP"),
        ]),
        comment: {
          comments: [
            {
              id: "c-1",
              author: { accountId: "app-1", displayName: "Bob" },
              created: "2026-12-05T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
            ...(commentOverride
              ? [
                  {
                    id: "c-stamp-99",
                    author: { accountId: "app-1", displayName: "Bob" },
                    created: "2026-12-05T10:02:00.000Z",
                    body: commentOverride,
                  },
                ]
              : []),
          ],
        },
      },
    });

    const appSpy = vi.spyOn(api, "asApp").mockReturnValue({
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("signetgate_receipt")) {
          receiptPropertyRequests.push(u);
          return { ok: false, status: 404, json: async () => ({}) };
        }
        return { ok: true, status: 200, json: async () => makeIssuePayload() };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    let activeCommentOverride: AdfNode | undefined;
    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/comment") && opts?.method === "POST") {
          const parsed = JSON.parse(opts.body ?? "{}") as { body: AdfNode };
          stampCommentBody = parsed.body;
          return { ok: true, status: 201, json: async () => ({ id: "c-stamp-99" }) };
        }
        if (u.includes("/remotelink")) return { ok: true, status: 200, json: async () => [] };
        return { ok: true, status: 200, json: async () => makeIssuePayload(activeCommentOverride) };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    try {
      const posted = await postAuditComment("FIN-90");
      expect(posted.ok).toBe(true);
      expect(kvsStore.get("audit-receipt:FIN-90")).toBeDefined();
      expect(receiptPropertyRequests).toEqual([]);
      expect(stampCommentBody).not.toBeNull();

      // Untampered stamp comment -> receiptTampered is false
      activeCommentOverride = stampCommentBody!;
      const cleanVerify = await verifyLiveOrRecorded("FIN-90", true);
      expect((cleanVerify as unknown as Record<string, unknown>).receiptTampered).toBe(false);

      // Attacker edits comment text from BLOCKED -> VERIFIED -> receiptTampered is true!
      activeCommentOverride = doc([p("SignetGate Audit Stamp — VERIFIED (forged edit)")]);
      const tamperedVerify = await verifyLiveOrRecorded("FIN-90", true);
      expect((tamperedVerify as unknown as Record<string, unknown>).receiptTampered).toBe(true);
      expect(receiptPropertyRequests).toEqual([]);

      // Workflow validator blocks transition on BLOCKED issue
      const validator = (indexMod as Record<string, unknown>).workflowValidatorHandler as
        | ((arg: {
            issue?: { key?: string };
          }) => Promise<{ result: boolean; errorMessage?: string }>)
        | undefined;
      expect(typeof validator).toBe("function");
      const vRes = await validator!({ issue: { key: "FIN-90" } });
      expect(vRes.result).toBe(false);
      expect(vRes.errorMessage).toMatch(/BLOCKED/);
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
      appSpy.mockRestore();
      userSpy.mockRestore();
    }
  });

  it('#10 rejects European comma-decimals ("7,5" stays string instead of 75) and fails closed on non-USD currency for *_usd fields', async () => {
    expect(normalize("$7,800,000")).toBe(7_800_000);
    expect(normalize("USD 25,000,000.50")).toBe(25_000_000.5);
    expect(normalize("7,5")).toBe("7,5");
    expect(normalize("7,80")).toBe("7,80");
    expect(typeof parseMod).toBe("object");

    const eurIssue: JiraIssue = {
      key: "FIN-99",
      fields: {
        labels: ["sec:treasury-confidential"],
        description: doc([
          p("amount_usd: 5,000,000"),
          p("currency: EUR"),
          p("payment_type: interest"),
        ]),
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob" },
              created: "2026-12-05T00:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    };
    const assembled = assemble(eurIssue, [basePolicyPage()]);
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      const report = await verify(assembled.request, assembled.policy);
      expect(report.verdict).toBe("blocked");
    }
  });
});

describe("Regression suite (fixes #1-#4, #6-#9, #11)", () => {
  it("fix #1 rejects multi-line conditional/held approvals and keeps benign multi-line notes", () => {
    const conditional = assemble(
      {
        key: "FIN-101",
        fields: {
          reporter: { accountId: "req-1", displayName: "Dana" },
          description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob Chen" },
                created: "2026-12-05T10:00:00.000Z",
                body: doc([p("Approved\nConditional on CFO sign-off — hold release")]),
              },
            ],
          },
        },
      },
      [basePolicyPage()],
    );
    expect("request" in conditional).toBe(true);
    if ("request" in conditional) {
      expect(conditional.request.approvals).toEqual([]);
    }

    const benign = assemble(
      {
        key: "FIN-102",
        fields: {
          reporter: { accountId: "req-1", displayName: "Dana" },
          description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob Chen" },
                created: "2026-12-05T10:00:00.000Z",
                body: doc([p("Approved\nNo further concerns")]),
              },
            ],
          },
        },
      },
      [basePolicyPage()],
    );
    expect("request" in benign).toBe(true);
    if ("request" in benign) {
      expect(benign.request.approvals).toHaveLength(1);
      expect(benign.request.approvals[0]?.approver).toBe("Bob Chen");
    }
  });

  it("fix #2 clears TOCTOU tamperedApprovers when the approver re-approves or revokes after the edit", async () => {
    const mkIssue = (secondCommentText: "Approved" | "Revoked"): JiraIssue =>
      ({
        key: "FIN-103",
        fields: {
          reporter: { accountId: "req-1", displayName: "Dana" },
          labels: ["sec:treasury-confidential"],
          description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob Chen" },
                created: "2026-12-10T10:00:00.000Z",
                body: doc([p("Approved")]),
              },
              {
                author: { accountId: "app-1", displayName: "Bob Chen" },
                created: "2026-12-10T10:10:00.000Z",
                body: doc([p(secondCommentText)]),
              },
            ],
          },
        },
        changelog: {
          histories: [
            {
              created: "2026-12-10T10:05:00.000Z",
              author: { accountId: "req-1", displayName: "Dana" },
              items: [
                {
                  field: "description",
                  fromString: "amount_usd: $50,000",
                  toString: "amount_usd: $1,000,000",
                },
              ],
            },
          ],
        },
      }) as unknown as JiraIssue;

    const reApproved = assemble(mkIssue("Approved"), [basePolicyPage()]);
    expect("request" in reApproved).toBe(true);
    if ("request" in reApproved) {
      expect(reApproved.tamperedApprovers).toEqual([]);
      const report = await verify(reApproved.request, reApproved.policy);
      expect(report.verdict).toBe("verified");
    }

    const revoked = assemble(mkIssue("Revoked"), [basePolicyPage()]);
    expect("request" in revoked).toBe(true);
    if ("request" in revoked) {
      expect(revoked.tamperedApprovers).toEqual([]);
      expect(revoked.request.approvals).toEqual([]);
    }
  });

  it("fix #3 rejects non-USD currency from Field | Value table with capitalized Currency key", async () => {
    const issue: JiraIssue = {
      key: "FIN-104",
      fields: {
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          table(
            ["Field", "Value"],
            [
              ["amount_usd", "5,000,000"],
              ["Currency", "EUR"],
              ["payment_type", "interest"],
            ],
          ),
        ]),
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob Chen" },
              created: "2026-12-05T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    };
    const assembled = assemble(issue, [basePolicyPage()]);
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      const report = await verify(assembled.request, assembled.policy);
      expect(report.verdict).toBe("blocked");
    }
  });

  it("fix #4 invalidates approvals on changelog edits to standard Jira fields issuetype, duedate, and Component", async () => {
    const cases: {
      changelogField: string;
      clauseField: string;
      clauseValue: string;
      payloadLine: string;
    }[] = [
      {
        changelogField: "issuetype",
        clauseField: "issue_type",
        clauseValue: "Wire",
        payloadLine: "issue_type: Wire",
      },
      {
        changelogField: "duedate",
        clauseField: "due_date",
        clauseValue: "2026-12-20",
        payloadLine: "due_date: 2026-12-20",
      },
      {
        changelogField: "Component",
        clauseField: "components",
        clauseValue: "Treasury",
        payloadLine: "components: Treasury",
      },
    ];

    for (const c of cases) {
      const page = basePolicyPage({
        clauses: [["C-1", c.clauseField, "==", c.clauseValue, "—", "1"]],
      });
      const issue = {
        key: `FIN-105-${c.changelogField}`,
        fields: {
          reporter: { accountId: "req-1", displayName: "Dana" },
          labels: ["sec:treasury-confidential"],
          description: doc([p(c.payloadLine)]),
          comment: {
            comments: [
              {
                author: { accountId: "app-1", displayName: "Bob Chen" },
                created: "2026-12-10T10:00:00.000Z",
                body: doc([p("Approved")]),
              },
            ],
          },
        },
        changelog: {
          histories: [
            {
              created: "2026-12-10T10:05:00.000Z",
              author: { accountId: "req-1", displayName: "Dana" },
              items: [{ field: c.changelogField, fromString: "old", toString: "new" }],
            },
          ],
        },
      } as unknown as JiraIssue;

      const assembled = assemble(issue, [page]);
      expect("request" in assembled).toBe(true);
      if ("request" in assembled) {
        expect(assembled.request.approvals).toEqual([]);
        expect(assembled.tamperedApprovers).toEqual(["Bob Chen"]);
        const report = await verify(assembled.request, assembled.policy);
        expect(report.verdict).toBe("unverified");
      }
    }
  });

  it("fix #6 workflowValidatorHandler reports missing capability D-:... for DIFC-only block and policy changed after sign-off for stale endorsed ticket", async () => {
    const validator = indexMod.workflowValidatorHandler as (arg: {
      issue?: { key?: string };
    }) => Promise<{ result: boolean; errorMessage?: string }>;

    const difcPage = basePolicyPage({
      clauses: [["T-4.1", "payment_type", "==", "interest", "—", "4-1"]],
      releaseRows: [["Secrecy", ""]],
    });
    const makeDifcIssue = () => ({
      key: "FIN-106",
      fields: {
        summary: "DIFC secrecy leak",
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          p("payment_type: interest"),
          p("https://site.test/wiki/spaces/TREAS/pages/4096001/SOP"),
        ]),
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob Chen" },
              created: "2026-12-05T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    });

    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/remotelink")) return { ok: true, status: 200, json: async () => [] };
        if (u.includes("signetgate_receipt"))
          return { ok: false, status: 404, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => makeDifcIssue() };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => difcPage };
      },
    } as never);

    try {
      const difcRes = await validator({ issue: { key: "FIN-106" } });
      expect(difcRes.result).toBe(false);
      expect(difcRes.errorMessage).toContain("missing capability D-:treasury-confidential");
    } finally {
      userSpy.mockRestore();
    }

    const v1 = basePolicyPage({
      version: 1,
      publishedAt: "2026-12-01T00:00:00.000Z",
      capMentionId: "chair-1",
      clauses: [["T-4.2", "amount_usd", "<=", "$5,000,000", "treasury-principal-override", "4-2"]],
    });
    const v2 = basePolicyPage({
      version: 2,
      publishedAt: "2026-12-05T00:00:00.000Z",
      capMentionId: "chair-1",
      clauses: [["T-4.2", "amount_usd", "<=", "$10,000,000", "treasury-principal-override", "4-2"]],
    });
    const makeStaleIssue = () => ({
      key: "FIN-107",
      fields: {
        summary: "Stale endorsed ticket",
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          p("amount_usd: $12,000,000"),
          p("https://site.test/wiki/spaces/TREAS/pages/4096001/SOP"),
        ]),
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob Chen" },
              created: "2026-12-02T00:00:00.000Z",
              body: doc([p("Approved")]),
            },
            {
              author: { accountId: "chair-1", displayName: "Committee Chair" },
              created: "2026-12-06T00:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    });

    const userSpy2 = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/remotelink")) return { ok: true, status: 200, json: async () => [] };
        if (u.includes("signetgate_receipt"))
          return { ok: false, status: 404, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => makeStaleIssue() };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ number: 2 }, { number: 1 }] }),
          };
        }
        if (u.includes("version=1")) return { ok: true, status: 200, json: async () => v1 };
        return { ok: true, status: 200, json: async () => v2 };
      },
    } as never);

    try {
      const staleRes = await validator({ issue: { key: "FIN-107" } });
      expect(staleRes.result).toBe(false);
      expect(staleRes.errorMessage).toContain("STALE");
      expect(staleRes.errorMessage).toContain("policy changed after sign-off");
    } finally {
      userSpy2.mockRestore();
    }
  });

  it("fix #7 counts dual-control quorum by distinct accountId even when displayName matches", async () => {
    const dualPage = basePolicyPage({
      releaseRows: [
        ["Secrecy", "sec:treasury-confidential"],
        ["Governance", "dual-control"],
      ],
    });
    const issue: JiraIssue = {
      key: "FIN-108",
      fields: {
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([p("amount_usd: $1,000,000"), p("payment_type: interest")]),
        comment: {
          comments: [
            {
              author: { accountId: "acct-1", displayName: "Alex Kim" },
              created: "2026-12-05T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
            {
              author: { accountId: "acct-2", displayName: "Alex Kim" },
              created: "2026-12-05T10:01:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    };
    const assembled = assemble(issue, [dualPage]);
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      const report = await verify(assembled.request, assembled.policy);
      expect(report.verdict).toBe("verified");
      expect(report.quorumProof).toEqual({ ok: true, required: 2, satisfied: 2 });
    }
  });

  it("fix #8 queries /rest/api/3/search/approximate-count when /search/jql omits total and sets isLast: false", async () => {
    let approxCalled = false;
    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/search/jql")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ issues: [{ key: "FIN-1" }], isLast: false }),
          };
        }
        if (u.includes("/search/approximate-count")) {
          approxCalled = true;
          return {
            ok: true,
            status: 200,
            json: async () => ({ count: 42 }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    try {
      const bylineRes = (await indexMod.handler(
        {
          call: { functionKey: "inspectPolicyPage", payload: {} },
          context: { extension: { content: { id: "4096001" } } },
        } as never,
        {} as never,
      )) as { totalLinkedCount?: number };
      expect(approxCalled).toBe(true);
      expect(bylineRes.totalLinkedCount).toBe(42);
    } finally {
      userSpy.mockRestore();
    }
  });

  it('fix #9 treats an empty value cell in a Field | Value table as missing (actual: null) instead of ""', async () => {
    const issue: JiraIssue = {
      key: "FIN-109",
      fields: {
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          table(
            ["Field", "Value"],
            [
              ["amount_usd", ""],
              ["payment_type", "interest"],
            ],
          ),
        ]),
        comment: {
          comments: [
            {
              author: { accountId: "app-1", displayName: "Bob Chen" },
              created: "2026-12-05T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
          ],
        },
      },
    };
    const assembled = assemble(issue, [basePolicyPage()]);
    expect("request" in assembled).toBe(true);
    if ("request" in assembled) {
      expect("amount_usd" in assembled.request.payload).toBe(false);
      const report = await verify(assembled.request, assembled.policy);
      expect(report.verdict).toBe("blocked");
      const amtWitness = report.policyDiffProof.witnesses.find((w) => w.field === "amount_usd");
      expect(amtWitness?.actual).toBeNull();
    }
  });

  it("fix #11 avoids false receiptTampered when commentsTruncated hides the stamp and detects payloadDigest edits", async () => {
    const kvsStore = new Map<string, unknown>();
    let stampText = "";

    const getSpy = vi
      .spyOn(kvs, "get")
      .mockImplementation(async (k: string) => kvsStore.get(k) as never);
    const setSpy = vi.spyOn(kvs, "set").mockImplementation(async (k: string, v: unknown) => {
      kvsStore.set(k, v);
      return undefined;
    });

    const makeIssuePayload = (opts: { totalComments: number; comments: unknown[] }) => ({
      key: "FIN-111",
      fields: {
        summary: "Wire release",
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          p("amount_usd: $12,000,000"),
          p("payment_type: interest"),
          p("https://site.test/wiki/spaces/TREAS/pages/4096001/SOP"),
        ]),
        comment: {
          total: opts.totalComments,
          comments: opts.comments,
        },
      },
    });

    const baseComment = {
      id: "c-1",
      author: { accountId: "app-1", displayName: "Bob" },
      created: "2026-12-05T10:00:00.000Z",
      body: doc([p("Approved")]),
    };
    let currentIssuePayload = makeIssuePayload({ totalComments: 1, comments: [baseComment] });

    const appSpy = vi.spyOn(api, "asApp").mockReturnValue({
      requestJira: async () => ({ ok: true, status: 200, json: async () => currentIssuePayload }),
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/comment") && opts?.method === "POST") {
          const parsed = JSON.parse(opts.body ?? "{}") as { body: AdfNode };
          const walk = (n: AdfNode): string =>
            (n.text ?? "") + (n.content ?? []).map(walk).join("\n");
          stampText = walk(parsed.body);
          return { ok: true, status: 201, json: async () => ({ id: "c-stamp-old" }) };
        }
        if (u.includes("/comment?")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ comments: currentIssuePayload.fields.comment.comments }),
          };
        }
        if (u.includes("/remotelink")) return { ok: true, status: 200, json: async () => [] };
        return { ok: true, status: 200, json: async () => currentIssuePayload };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    try {
      const posted = await postAuditComment("FIN-111");
      expect(posted.ok).toBe(true);
      const savedReceipt = kvsStore.get("audit-receipt:FIN-111") as
        | Record<string, unknown>
        | undefined;
      expect(savedReceipt).toBeDefined();
      const origPayloadDigest = String(savedReceipt!.payloadDigest).slice(0, 12);

      // Stamp comment missing while total > 200 (commentsTruncated) -> NOT falsely flagged tampered
      currentIssuePayload = makeIssuePayload({ totalComments: 250, comments: [baseComment] });
      const truncatedVerify = await verifyLiveOrRecorded("FIN-111", true);
      expect(truncatedVerify.commentsTruncated).toBe(true);
      expect(truncatedVerify.receiptTampered).toBe(false);

      // Stamp comment present with header + receiptHash intact, but payloadDigest altered -> tampered!
      const alteredText = stampText.replace(origPayloadDigest, "deadbeef0000");
      expect(alteredText).not.toBe(stampText);
      currentIssuePayload = makeIssuePayload({
        totalComments: 2,
        comments: [
          baseComment,
          {
            id: "c-stamp-old",
            author: { accountId: "app-1", displayName: "Bob" },
            created: "2026-12-05T10:02:00.000Z",
            body: doc([p(alteredText)]),
          },
        ],
      });
      const tamperedDigestVerify = await verifyLiveOrRecorded("FIN-111", true);
      expect(tamperedDigestVerify.receiptTampered).toBe(true);
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
      appSpy.mockRestore();
      userSpy.mockRestore();
    }
  });

  it("keeps receiptTampered true when Jira issue property signetgate_receipt is deleted or forged and validates KVS records", async () => {
    const kvsStore = new Map<string, unknown>();
    const jiraIssueProperties = new Map<string, unknown>();
    let activeCommentOverride: AdfNode | undefined;

    const getSpy = vi
      .spyOn(kvs, "get")
      .mockImplementation(async (k: string) => kvsStore.get(k) as never);
    const setSpy = vi.spyOn(kvs, "set").mockImplementation(async (k: string, v: unknown) => {
      kvsStore.set(k, v);
      return undefined;
    });

    const makeIssuePayload = (commentOverride?: AdfNode) => ({
      key: "FIN-90",
      fields: {
        summary: "Wire release",
        reporter: { accountId: "req-1", displayName: "Dana" },
        labels: ["sec:treasury-confidential"],
        description: doc([
          p("amount_usd: $12,000,000"),
          p("payment_type: interest"),
          p("https://site.test/wiki/spaces/TREAS/pages/4096001/SOP"),
        ]),
        comment: {
          comments: [
            {
              id: "c-1",
              author: { accountId: "app-1", displayName: "Bob" },
              created: "2026-12-05T10:00:00.000Z",
              body: doc([p("Approved")]),
            },
            ...(commentOverride
              ? [
                  {
                    id: "c-stamp-99",
                    author: { accountId: "app-1", displayName: "Bob" },
                    created: "2026-12-05T10:02:00.000Z",
                    body: commentOverride,
                  },
                ]
              : []),
          ],
        },
      },
    });

    const appSpy = vi.spyOn(api, "asApp").mockReturnValue({
      requestJira: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        const propMatch = u.match(/\/issue\/([^/]+)\/properties\/([^/?]+)/);
        if (propMatch) {
          const propKey = `${propMatch[1]}:${propMatch[2]}`;
          if (opts?.method === "PUT") {
            jiraIssueProperties.set(propKey, JSON.parse(opts.body ?? "{}"));
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (opts?.method === "DELETE") {
            jiraIssueProperties.delete(propKey);
            return { ok: true, status: 204, json: async () => ({}) };
          }
          return jiraIssueProperties.has(propKey)
            ? {
                ok: true,
                status: 200,
                json: async () => ({ value: jiraIssueProperties.get(propKey) }),
              }
            : { ok: false, status: 404, json: async () => ({}) };
        }
        return { ok: true, status: 200, json: async () => makeIssuePayload(activeCommentOverride) };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    const userSpy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/comment") && opts?.method === "POST") {
          return { ok: true, status: 201, json: async () => ({ id: "c-stamp-99" }) };
        }
        if (u.includes("/remotelink")) return { ok: true, status: 200, json: async () => [] };
        return { ok: true, status: 200, json: async () => makeIssuePayload(activeCommentOverride) };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: [{ number: 1 }] }) };
        return { ok: true, status: 200, json: async () => basePolicyPage() };
      },
    } as never);

    try {
      // 1. Stamp issue via real entry point
      const posted = await postAuditComment("FIN-90");
      expect(posted.ok).toBe(true);
      expect(kvsStore.has("audit-receipt:FIN-90")).toBe(true);
      expect(jiraIssueProperties.has("FIN-90:signetgate_receipt")).toBe(false);

      // 2. Tamper with the Audit Stamp comment text
      activeCommentOverride = doc([
        p(
          "SignetGate Audit Stamp — VERIFIED | receipt=0000000000000000 | policy=111111111111 | payload=222222222222",
        ),
      ]);

      // 3. Simulate Jira user DELETE on /rest/api/3/issue/FIN-90/properties/signetgate_receipt
      jiraIssueProperties.delete("FIN-90:signetgate_receipt");
      const afterDelete = await verifyLiveOrRecorded("FIN-90", true);
      expect(afterDelete.receiptTampered).toBe(true);

      // 4. Simulate Jira user forged PUT on /rest/api/3/issue/FIN-90/properties/signetgate_receipt
      jiraIssueProperties.set("FIN-90:signetgate_receipt", {
        issueKey: "FIN-90",
        commentId: "c-stamp-99",
        verdict: "verified",
        policyPageId: "4096001",
        policyVersion: 1,
        policyDigest: "111111111111",
        payloadDigest: "222222222222",
        receiptHash: "0000000000000000",
        stampedAt: "2026-12-05T10:02:00.000Z",
      });
      const afterForge = await verifyLiveOrRecorded("FIN-90", true);
      expect(afterForge.receiptTampered).toBe(true);

      // 5. Never fall back to Jira issue properties when KVS entry is missing or malformed
      kvsStore.delete("audit-receipt:FIN-90");
      expect(await loadAuditReceipt("FIN-90")).toBeNull();
      kvsStore.set("audit-receipt:FIN-90", { commentId: "c-stamp-99" });
      expect(await loadAuditReceipt("FIN-90")).toBeNull();
      kvsStore.set("audit-receipt:FIN-90", { receiptHash: "0000000000000000" });
      expect(await loadAuditReceipt("FIN-90")).toBeNull();

      // 6. KVS write failure logs a warning without throwing
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      setSpy.mockRejectedValueOnce(new Error("kvs unavailable"));
      try {
        await expect(
          saveAuditReceipt("FIN-90", {
            issueKey: "FIN-90",
            commentId: "c-stamp-99",
            verdict: "blocked",
            policyPageId: "4096001",
            policyVersion: 1,
            policyDigest: "abc123456789",
            payloadDigest: "def123456789",
            receiptHash: "0123456789abcdef",
            stampedAt: "2026-12-05T10:02:00.000Z",
          }),
        ).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        warnSpy.mockRestore();
      }
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
      appSpy.mockRestore();
      userSpy.mockRestore();
    }
  });
});
