import api, { NeedsAuthenticationError } from "@forge/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/adapter/hydrate", () => ({
  hydrate: vi.fn(),
  hydratePolicyPage: vi.fn(),
  HYDRATE_DEADLINE_MS: 10_000,
}));

import { hydrate, hydratePolicyPage } from "../../src/adapter/hydrate";
import { type AdfNode, assemble, type ConfluencePage } from "../../src/adapter/parse";
import { verify } from "../../src/engine/index";
import {
  auditPolicyImpactAction,
  contextStatusHandler,
  handler,
  postAuditStampAction,
  simulateWhatIfAction,
  verifyApprovalAction,
} from "../../src/index";

const mockedHydrate = vi.mocked(hydrate);
const mockedHydratePolicyPage = vi.mocked(hydratePolicyPage);

function invokePanel(issueKey?: string, payloadIssueKey?: string) {
  return handler(
    {
      call: {
        functionKey: "verifyIssue",
        payload: payloadIssueKey ? { issueKey: payloadIssueKey } : {},
      },
      context: { extension: issueKey ? { issue: { key: issueKey } } : {} },
    } as never,
    {} as never,
  );
}

beforeEach(() => {
  mockedHydrate.mockReset();
  mockedHydratePolicyPage.mockReset();
});

describe("Forge resolver and Rovo action handlers", () => {
  it("follows fallback precedence: seed:<ID> label -> same key -> FIN-408", async () => {
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no linked policy",
      labels: ["seed:SUP-219"],
    });
    const byLabel = (await invokePanel("FIN-1")) as {
      report: { key: string; fallbackUsed: boolean };
    };
    expect(byLabel.report.key).toBe("SUP-219");
    expect(byLabel.report.fallbackUsed).toBe(true);

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no linked policy",
      labels: [],
    });
    const byKey = (await invokePanel("HR-088")) as { report: { key: string } };
    expect(byKey.report.key).toBe("HR-088");

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no linked policy",
      labels: [],
    });
    const byDefault = (await invokePanel("NOPE-99")) as { report: { key: string } };
    expect(byDefault.report.key).toBe("FIN-408");
  });

  it("falls back to FIN-408 when issueKey is missing in both panel and Rovo action", async () => {
    const panelRes = (await invokePanel(undefined)) as {
      report: { key: string; fallbackUsed: boolean; source: string };
      fallbackReason?: string;
    };
    expect(panelRes.report.key).toBe("FIN-408");
    expect(panelRes.report.fallbackUsed).toBe(true);
    expect(panelRes.report.source).toBe("recorded-run");
    expect(panelRes.fallbackReason).toBe("no issue key in context");

    const rovoRes = await verifyApprovalAction({});
    expect(rovoRes.report.key).toBe("FIN-408");
    expect(rovoRes.report.fallbackUsed).toBe(true);
    expect(rovoRes.fallbackReason).toBe("no issue key in context");
    expect(mockedHydrate).not.toHaveBeenCalled();
  });

  it("verifyIssue rethrows NeedsAuthenticationError so Forge shows the consent prompt", async () => {
    mockedHydrate.mockRejectedValueOnce(
      new NeedsAuthenticationError("Authentication Required", "jira"),
    );
    await expect(invokePanel("FIN-1")).rejects.toBeInstanceOf(NeedsAuthenticationError);
  });

  it("verifyApprovalAction catches NeedsAuthenticationError and returns a Recorded Run", async () => {
    mockedHydrate.mockRejectedValueOnce(
      new NeedsAuthenticationError("Authentication Required", "jira"),
    );
    const res = await verifyApprovalAction({ issueKey: "fin-1" });
    expect(res.report.fallbackUsed).toBe(true);
    expect(res.report.source).toBe("recorded-run");
    expect(res.requestedKey).toBe("FIN-1");
    expect(res.fallbackReason).toContain("Allow access");
    expect(res.summary).toContain("Recorded Run");
  });

  it("simulateWhatIfAction computes safe boundary and reports transition deterministically", async () => {
    const res = await simulateWhatIfAction({});
    expect(res.field).toBe("amount_usd");
    expect(res.simulatedValue).toBe(7_800_000);
    expect(res.simulatedVerdict).toBe("verified");
    expect(res.summary.split("\n")[0]).toMatch(/^Recorded Run of FIN-408 \(live data unavailable/);
    expect(res.summary).toContain("Current: Amount (USD) is $894,000,000");
    expect(res.summary).toContain("Simulated: Amount (USD) is $7,800,000");
    expect(res.summary).not.toContain("amount_usd");
  });

  it("postAuditStampAction refuses to post when on Recorded Run fallback", async () => {
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no Confluence policy page linked",
      labels: [],
    });
    const res = await postAuditStampAction({ issueKey: "FIN-4" });
    expect(res.ok).toBe(false);
    expect(res.summary).toContain("Cannot post an audit stamp on Recorded Run");
  });

  it("contextStatusHandler returns Setup on fallback and Allow access on NeedsAuthenticationError", async () => {
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: "no policy", labels: [] });
    const setupRes = await contextStatusHandler({ extension: { issue: { key: "PROJ-1" } } });
    expect(setupRes.status.value.label).toBe("Setup");

    mockedHydrate.mockRejectedValueOnce(new NeedsAuthenticationError("Auth required", "jira"));
    const authRes = await contextStatusHandler({ extension: { issue: { key: "PROJ-1" } } });
    expect(authRes.status.value.label).toBe("Allow access");

    const auditEmpty = await auditPolicyImpactAction({});
    expect(auditEmpty.summary).toContain("Please provide");
  });

  it("locks Forge resolvers to host context and rejects forged URLs and malformed keys", async () => {
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: "no policy", labels: [] });
    await invokePanel("FIN-1", "OTHER-99");
    expect(mockedHydrate).toHaveBeenCalledWith("FIN-1");

    mockedHydrate.mockClear();
    const emptyCtx = (await invokePanel(undefined, "FIN-1")) as { fallbackReason?: string };
    expect(emptyCtx.fallbackReason).toBe("no issue key in context");
    expect(mockedHydrate).not.toHaveBeenCalled();

    await expect(
      handler(
        {
          call: { functionKey: "inspectPolicyPage", payload: { pageId: "4096001" } },
          context: { extension: {} },
        } as never,
        {} as never,
      ),
    ).rejects.toThrow("No Confluence pageId in context");

    await expect(
      handler(
        {
          call: { functionKey: "insertSamplePolicyTables", payload: { pageId: "4096001" } },
          context: { extension: { content: { id: "not-a-number" } } },
        } as never,
        {} as never,
      ),
    ).rejects.toThrow("No Confluence pageId in context");

    for (const badUrl of [
      "javascript:alert(1)//?pageId=123",
      "https://evil.example/pages/123",
      "http://site.atlassian.net/wiki/spaces/SGP/pages/123/SOP",
    ]) {
      await expect(
        handler(
          {
            call: { functionKey: "linkExistingPolicy", payload: { pageUrl: badUrl } },
            context: { extension: { issue: { key: "FIN-1" } } },
          } as never,
          {} as never,
        ),
      ).rejects.toThrow("valid HTTPS Confluence page link");
    }

    mockedHydrate.mockClear();
    const badStamp = await postAuditStampAction({ issueKey: "../../etc" });
    expect(badStamp.ok).toBe(false);
    expect(badStamp.summary).toContain("missing Jira issue key");
    expect(mockedHydrate).not.toHaveBeenCalled();
  });

  it("contextStatusHandler clears its 4.5s timer on completion and returns Unavailable on timeout", async () => {
    vi.useFakeTimers();
    try {
      mockedHydrate.mockResolvedValueOnce({ fallbackReason: "no policy", labels: [] });
      const fastRes = await contextStatusHandler({ extension: { issue: { key: "PROJ-1" } } });
      expect(fastRes.status.value.label).toBe("Setup");
      expect(vi.getTimerCount()).toBe(0);

      mockedHydrate.mockImplementationOnce(() => new Promise(() => undefined));
      const pending = contextStatusHandler({ extension: { issue: { key: "PROJ-2" } } });
      await vi.advanceTimersByTimeAsync(4500);
      const timedOut = await pending;
      expect(timedOut.status.value.label).toBe("Unavailable");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("project triage never attributes a Recorded Run seed verdict to an unlinked live issue", async () => {
    const spy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ issues: [{ key: "FIN-4" }] }),
      }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no Confluence policy page linked from FIN-4",
      labels: [],
    });
    try {
      const res = (await auditPolicyImpactAction({ target: "FIN" })) as {
        summary: string;
        issues: {
          key: string;
          verdict: string;
          witnesses: string[];
          approvers: string[];
          source: string;
        }[];
      };
      expect(res.issues).toEqual([
        expect.objectContaining({
          key: "FIN-4",
          verdict: "unlinked",
          witnesses: [],
          approvers: [],
          source: "recorded-run",
        }),
      ]);
      expect(res.summary).toContain("FIN-4: UNLINKED");
    } finally {
      spy.mockRestore();
    }
  });

  it("createAndLinkSamplePolicy prefers the space matching the Jira project key and falls back cleanly", async () => {
    const invokeCreate = (issueKey: string) =>
      handler(
        {
          call: { functionKey: "createAndLinkSamplePolicy", payload: {} },
          context: { extension: { issue: { key: issueKey } } },
        } as never,
        {} as never,
      ) as Promise<{ createdSpaceName?: string; createdSpaceKey?: string }>;

    // Case 1: FIN space exists alongside earlier EO space -> FIN wins.
    const createdSpaceIds1: string[] = [];
    const spy1 = vi.spyOn(api, "asUser").mockReturnValue({
      requestConfluence: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (opts?.method === "POST" && u.includes("/wiki/api/v2/pages")) {
          const body = JSON.parse(opts.body ?? "{}") as { spaceId: string; title: string };
          createdSpaceIds1.push(body.spaceId);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: "501",
              title: body.title,
              _links: { base: "https://site.test/wiki", webui: "/spaces/FIN/pages/501/Sample" },
            }),
          };
        }
        if (u.includes("keys=FIN")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ id: "2", key: "FIN", name: "Finance Policies" }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              { id: "1", key: "EO", name: "Employee Onboarding" },
              { id: "2", key: "FIN", name: "Finance Policies" },
            ],
          }),
        };
      },
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ fields: { description: null } }),
      }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: "stub verify after create", labels: [] });
    try {
      const res = await invokeCreate("FIN-42");
      expect(createdSpaceIds1).toEqual(["2"]);
      expect(res.createdSpaceKey).toBe("FIN");
      expect(res.createdSpaceName).toBe("Finance Policies");
    } finally {
      spy1.mockRestore();
    }

    // Case 2: matching space returns 403 on POST -> falls back to EO.
    const createdSpaceIds2: string[] = [];
    const spy2 = vi.spyOn(api, "asUser").mockReturnValue({
      requestConfluence: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (opts?.method === "POST" && u.includes("/wiki/api/v2/pages")) {
          const body = JSON.parse(opts.body ?? "{}") as { spaceId: string; title: string };
          createdSpaceIds2.push(body.spaceId);
          if (body.spaceId === "2") {
            return { ok: false, status: 403, json: async () => ({}) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: "502",
              title: body.title,
              _links: { base: "https://site.test/wiki", webui: "/spaces/EO/pages/502/Sample" },
            }),
          };
        }
        if (u.includes("keys=FIN")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ id: "2", key: "FIN", name: "Finance Policies" }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [{ id: "1", key: "EO", name: "Employee Onboarding" }],
          }),
        };
      },
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ fields: { description: null } }),
      }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "stub verify after fallback",
      labels: [],
    });
    try {
      const res = await invokeCreate("FIN-43");
      expect(createdSpaceIds2).toEqual(["2", "1"]);
      expect(res.createdSpaceKey).toBe("EO");
      expect(res.createdSpaceName).toBe("Employee Onboarding");
    } finally {
      spy2.mockRestore();
    }
  });

  it("createAndLinkSamplePolicy seeds 2-version Support retired-rule trap and 1-version HR typo-safe presets end-to-end", async () => {
    const runPreset = async (preset: "support" | "hr", issueKey: string) => {
      const confVersions: ConfluencePage[] = [];
      let jiraDesc: AdfNode | null = null;
      const spy = vi.spyOn(api, "asUser").mockReturnValue({
        requestConfluence: async (r: unknown, opts?: { method?: string; body?: string }) => {
          const u = String((r as { value?: string }).value ?? r);
          if (opts?.method === "POST" && u.includes("/wiki/api/v2/pages")) {
            const body = JSON.parse(opts.body ?? "{}") as {
              title: string;
              body: { value: string };
            };
            confVersions.push({
              id: "610",
              title: body.title,
              version: { number: 1, createdAt: "2026-12-19T10:00:00.000Z" },
              body: { atlas_doc_format: { value: body.body.value } },
              _links: { base: "https://site.test/wiki", webui: "/spaces/OPS/pages/610/Sample" },
            });
            return {
              ok: true,
              status: 200,
              json: async () => ({
                id: "610",
                title: body.title,
                _links: { base: "https://site.test/wiki", webui: "/spaces/OPS/pages/610/Sample" },
              }),
            };
          }
          if (opts?.method === "PUT" && u.includes("/wiki/api/v2/pages/610")) {
            const body = JSON.parse(opts.body ?? "{}") as {
              title: string;
              version: { number: number };
              body: { value: string };
            };
            confVersions.push({
              id: "610",
              title: body.title,
              version: { number: body.version.number, createdAt: "2026-12-19T10:00:02.000Z" },
              body: { atlas_doc_format: { value: body.body.value } },
              _links: { base: "https://site.test/wiki", webui: "/spaces/OPS/pages/610/Sample" },
            });
            return { ok: true, status: 200, json: async () => ({ id: "610" }) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ id: "9", key: "OPS", name: "Operations" }] }),
          };
        },
        requestJira: async (_r: unknown, opts?: { method?: string; body?: string }) => {
          if (opts?.method === "PUT") {
            const parsed = JSON.parse(opts.body ?? "{}") as { fields?: { description?: AdfNode } };
            jiraDesc = parsed.fields?.description ?? null;
          }
          return { ok: true, status: 200, json: async () => ({ fields: { description: null } }) };
        },
      } as never);
      mockedHydrate.mockResolvedValueOnce({ fallbackReason: "stub verify", labels: [] });
      try {
        const res = (await handler(
          {
            call: { functionKey: "createAndLinkSamplePolicy", payload: { preset } },
            context: { extension: { issue: { key: issueKey } } },
          } as never,
          {} as never,
        )) as { createdPreset?: string };
        return { res, confVersions, jiraDesc };
      } finally {
        spy.mockRestore();
      }
    };

    // 1. Support preset creates v1 (B-2.1-r3) + v2 (retired B-2.1-r3) and trips Honeychecker upon approval
    const sup = await runPreset("support", "SUP-1");
    expect(sup.res.createdPreset).toBe("support");
    expect(sup.confVersions).toHaveLength(2);
    const supAssembled = assemble(
      {
        key: "SUP-1",
        fields: {
          summary: "Support refund check",
          description: sup.jiraDesc,
          comment: {
            comments: [
              {
                author: { accountId: "judge-1", displayName: "Alex Rivera" },
                created: "2026-12-19T10:01:00.000Z",
                body: {
                  type: "doc",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
                },
              },
            ],
          },
        },
      },
      sup.confVersions,
    );
    expect("request" in supAssembled).toBe(true);
    if ("request" in supAssembled) {
      const supReport = await verify(supAssembled.request, supAssembled.policy);
      expect(supReport.verdict).toBe("blocked");
      expect(supReport.honeyReport.tripped).toBe(true);
      expect(supReport.honeyReport.retiredClauseIds).toEqual(["B-2.1-r3"]);
    }

    // 2. HR preset creates v1 PTO policy that verifies for a solo judge without @mentions, and stays verified on typo edit v2
    const hr = await runPreset("hr", "HR-1");
    expect(hr.res.createdPreset).toBe("hr");
    expect(hr.confVersions).toHaveLength(1);
    const typoFixedV2: ConfluencePage = {
      ...hr.confVersions[0],
      version: { number: 2, createdAt: "2026-12-19T10:05:00.000Z" },
      body: {
        atlas_doc_format: {
          value: String(hr.confVersions[0].body?.atlas_doc_format?.value ?? "").replace(
            "calender",
            "calendar",
          ),
        },
      },
    };
    const hrAssembled = assemble(
      {
        key: "HR-1",
        fields: {
          summary: "PTO carryover check",
          description: hr.jiraDesc,
          comment: {
            comments: [
              {
                author: { accountId: "judge-1", displayName: "Alex Rivera" },
                created: "2026-12-19T10:01:00.000Z",
                body: {
                  type: "doc",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
                },
              },
            ],
          },
        },
      },
      [hr.confVersions[0], typoFixedV2],
    );
    expect("request" in hrAssembled).toBe(true);
    if ("request" in hrAssembled) {
      const hrReport = await verify(hrAssembled.request, hrAssembled.policy);
      expect(hrReport.verdict).toBe("verified");
      expect(hrReport.stalenessProof.earlyCutoff).toBe(true);
    }
  });

  it("fix #5 createAndLinkSamplePolicy skips personal spaces and throws when only personal spaces exist", async () => {
    const invokeCreate = (issueKey: string) =>
      handler(
        {
          call: { functionKey: "createAndLinkSamplePolicy", payload: {} },
          context: { extension: { issue: { key: issueKey } } },
        } as never,
        {} as never,
      ) as Promise<{ createdSpaceName?: string; createdSpaceKey?: string }>;

    // Case 1: personal spaces (~* and type: 'personal') are skipped in favor of shared global space.
    const createdSpaceIds: string[] = [];
    const spy1 = vi.spyOn(api, "asUser").mockReturnValue({
      requestConfluence: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (opts?.method === "POST" && u.includes("/wiki/api/v2/pages")) {
          const body = JSON.parse(opts.body ?? "{}") as { spaceId: string; title: string };
          createdSpaceIds.push(body.spaceId);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: "701",
              title: body.title,
              _links: { base: "https://site.test/wiki", webui: "/spaces/SHARED/pages/701/Sample" },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              { id: "1", key: "~712020personal", name: "Personal Space", type: "global" },
              { id: "2", key: "PERS", name: "Another Personal", type: "personal" },
              { id: "3", key: "SHARED", name: "Shared Policies", type: "global" },
            ],
          }),
        };
      },
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ fields: { description: null } }),
      }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: "stub verify after create", labels: [] });
    try {
      const res = await invokeCreate("FIN-201");
      expect(createdSpaceIds).toEqual(["3"]);
      expect(res.createdSpaceKey).toBe("SHARED");
      expect(res.createdSpaceName).toBe("Shared Policies");
    } finally {
      spy1.mockRestore();
    }

    // Case 2: only personal spaces available -> throws explicit error.
    const spy2 = vi.spyOn(api, "asUser").mockReturnValue({
      requestConfluence: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            { id: "1", key: "~712020personal", name: "Personal Space", type: "personal" },
            { id: "2", key: "PERS", name: "Personal Typed", type: "personal" },
          ],
        }),
      }),
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ fields: { description: null } }),
      }),
    } as never);
    try {
      await expect(invokeCreate("FIN-202")).rejects.toThrow(
        "No accessible shared (non-personal) Confluence space found for your account",
      );
    } finally {
      spy2.mockRestore();
    }
  });

  it("fix #10 auditPolicyImpactAction accepts underscore project and issue keys (FIN_OPS, FIN_OPS-1)", async () => {
    const spy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ issues: [{ key: "FIN_OPS-1" }] }),
      }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no Confluence policy page linked",
      labels: [],
    });
    try {
      const projRes = (await auditPolicyImpactAction({ target: "FIN_OPS" })) as {
        summary: string;
        issues: { key: string; verdict: string }[];
      };
      expect(mockedHydrate).toHaveBeenCalledWith("FIN_OPS-1", undefined, expect.any(Map));
      expect(projRes.issues).toEqual([
        expect.objectContaining({ key: "FIN_OPS-1", verdict: "unlinked" }),
      ]);
      expect(projRes.summary).toContain("FIN_OPS-1: UNLINKED");
    } finally {
      spy.mockRestore();
    }

    mockedHydrate.mockClear();
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no Confluence policy page linked",
      labels: [],
    });
    const issueRes = await auditPolicyImpactAction({ target: "FIN_OPS-1" });
    expect(mockedHydrate).toHaveBeenCalledWith("FIN_OPS-1", undefined, expect.any(Map));
    expect(issueRes.summary).toContain("No live Confluence policy linked to FIN_OPS-1");
  });

  it("passes one fresh request-scoped PolicyCache per batch in inspectPolicyPage and auditPolicyImpactAction (Case A & Case B)", async () => {
    const spy = vi.spyOn(api, "asUser").mockReturnValue({
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          issues: [{ key: "FIN-1" }, { key: "FIN-2" }, { key: "FIN-3" }],
          total: 3,
        }),
      }),
    } as never);
    mockedHydrate.mockResolvedValue({ fallbackReason: "stub batch", labels: [] });
    mockedHydratePolicyPage.mockResolvedValue({
      pageId: "77",
      title: "Policy",
      spaceKey: "SGP",
      version: 2,
      currentDigest: "abc123def456",
      earlyCutoff: false,
      semanticChanged: false,
      clauses: [],
      shadowedClauseIds: [],
      orphanedEscalations: [],
      retiredClauseIds: [],
      capabilityGrants: {},
      hasPolicyTable: true,
    });

    try {
      // 1. inspectPolicyPage shares one Map between hydratePolicyPage and all batch hydrate() calls
      await handler(
        {
          call: { functionKey: "inspectPolicyPage", payload: {} },
          context: { extension: { content: { id: "77" } } },
        } as never,
        {} as never,
      );
      const inspectCache = mockedHydratePolicyPage.mock.calls[0]?.[2];
      expect(inspectCache).toBeInstanceOf(Map);
      expect(mockedHydrate).toHaveBeenCalledTimes(3);
      for (const call of mockedHydrate.mock.calls) {
        expect(call[2]).toBe(inspectCache);
      }

      // 2. auditPolicyImpactAction Case A (project triage) uses a fresh Map shared across the batch
      mockedHydrate.mockClear();
      await auditPolicyImpactAction({ target: "FIN" });
      const caseACache = mockedHydrate.mock.calls[0]?.[2];
      expect(caseACache).toBeInstanceOf(Map);
      expect(caseACache).not.toBe(inspectCache);
      expect(mockedHydrate).toHaveBeenCalledTimes(3);
      for (const call of mockedHydrate.mock.calls) {
        expect(call[2]).toBe(caseACache);
      }

      // 3. auditPolicyImpactAction Case B (Confluence policy audit) uses a fresh Map shared between hydratePolicyPage and batch hydrate()
      mockedHydrate.mockClear();
      mockedHydratePolicyPage.mockClear();
      await auditPolicyImpactAction({ target: "77" });
      const caseBCache = mockedHydratePolicyPage.mock.calls[0]?.[2];
      expect(caseBCache).toBeInstanceOf(Map);
      expect(caseBCache).not.toBe(inspectCache);
      expect(caseBCache).not.toBe(caseACache);
      expect(mockedHydrate).toHaveBeenCalledTimes(3);
      for (const call of mockedHydrate.mock.calls) {
        expect(call[2]).toBe(caseBCache);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("propagates typed fallbackKind from verifyLiveOrRecorded and maps lozenges in contextStatusHandler", async () => {
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "no Confluence policy page linked from FIN-10",
      fallbackKind: "unlinked_policy",
      labels: [],
    });
    const unlinkedRes = (await invokePanel("FIN-10")) as { fallbackKind?: string };
    expect(unlinkedRes.fallbackKind).toBe("unlinked_policy");

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason:
        "you can't open the linked Confluence policy page (restricted or deleted; HTTP 403)",
      fallbackKind: "no_access",
      labels: [],
    });
    const noAccessRes = (await invokePanel("FIN-11")) as { fallbackKind?: string };
    expect(noAccessRes.fallbackKind).toBe("no_access");

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "Confluence page returned HTTP 500",
      fallbackKind: "transient_error",
      labels: [],
    });
    const transientRes = (await invokePanel("FIN-12")) as { fallbackKind?: string };
    expect(transientRes.fallbackKind).toBe("transient_error");

    mockedHydrate.mockRejectedValueOnce(
      new NeedsAuthenticationError("Authentication Required", "jira"),
    );
    const consentRovo = (await verifyApprovalAction({ issueKey: "FIN-13" })) as {
      report: { fallbackUsed: boolean };
      fallbackReason?: string;
    };
    expect(consentRovo.report.fallbackUsed).toBe(true);
    expect(consentRovo.fallbackReason).toContain("Allow access");

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: "live hydrate exceeded 10s",
      fallbackKind: "transient_error",
      labels: [],
    });
    const unavailableLozenge = await contextStatusHandler({
      extension: { issue: { key: "FIN-12" } },
    });
    expect(unavailableLozenge.status.value.label).toBe("Unavailable");

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason:
        "you can't open the linked Confluence policy page (restricted or deleted; HTTP 403)",
      fallbackKind: "no_access",
      labels: [],
    });
    const noAccessLozenge = await contextStatusHandler({ extension: { issue: { key: "FIN-11" } } });
    expect(noAccessLozenge.status.value.label).toBe("No access");
  });
});
