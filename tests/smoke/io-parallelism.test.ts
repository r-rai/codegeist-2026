import { NeedsAuthenticationError } from "@forge/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

const LATENCY_MS = 20;

interface RecordedCall {
  label: string;
  startMs: number;
  endMs: number;
}

const recordedCalls: RecordedCall[] = [];
const kvsStore = new Map<string, unknown>();
const kvsGetCalls: string[] = [];
const kvsSetCalls: { key: string; value: unknown }[] = [];

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function traceIo<T>(label: string, fn: () => Promise<T> | T): Promise<T> {
  const startMs = performance.now();
  await delay(LATENCY_MS);
  try {
    return await fn();
  } finally {
    const endMs = performance.now();
    recordedCalls.push({ label, startMs, endMs });
  }
}

/** Group overlapping I/O calls into causal serial waves. */
function computeWaves(calls: RecordedCall[]): RecordedCall[][] {
  if (calls.length === 0) return [];
  const sorted = [...calls].sort((a, b) => a.startMs - b.startMs);
  const waves: RecordedCall[][] = [];
  let currentWave: RecordedCall[] = [sorted[0]];
  let waveEnd = sorted[0].endMs;

  for (let i = 1; i < sorted.length; i++) {
    const c = sorted[i];
    if (c.startMs < waveEnd) {
      currentWave.push(c);
      waveEnd = Math.max(waveEnd, c.endMs);
    } else {
      waves.push(currentWave);
      currentWave = [c];
      waveEnd = c.endMs;
    }
  }
  waves.push(currentWave);
  return waves;
}

const mockUserRequestJira = vi.fn();
const mockUserRequestConfluence = vi.fn();
const mockAppRequestJira = vi.fn();
const mockKvsGet = vi.fn();
const mockKvsSet = vi.fn();
const mockKvsDelete = vi.fn();

vi.mock("@forge/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@forge/api")>();
  return {
    ...actual,
    default: {
      asUser: () => ({
        requestJira: mockUserRequestJira,
        requestConfluence: mockUserRequestConfluence,
      }),
      asApp: () => ({
        requestJira: mockAppRequestJira,
        requestConfluence: vi.fn(),
      }),
    },
  };
});

vi.mock("@forge/kvs", () => ({
  kvs: {
    get: (...args: unknown[]) => mockKvsGet(...args),
    set: (...args: unknown[]) => mockKvsSet(...args),
    delete: (...args: unknown[]) => mockKvsDelete(...args),
  },
}));

import { hydrate } from "../../src/adapter/hydrate";
import { auditPolicyImpactAction, contextStatusHandler } from "../../src/index";
import { auditPolicyBlastRadius, verifyLiveOrRecorded } from "../../src/service";
import { recordPolicyLink, searchLinkedIssuesForPolicy } from "../../src/store";

type MockRes = { ok: boolean; status: number; json: () => Promise<unknown> };
const okJson = (body: unknown): MockRes => ({
  ok: true,
  status: 200,
  json: async () => body,
});

function cellsRow(cells: string[]) {
  return {
    type: "tableRow",
    content: cells.map((t) => ({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
    })),
  };
}

function makePolicyPage(pageId: string, version = 1) {
  return {
    id: pageId,
    title: `Policy ${pageId}`,
    version: { number: version, createdAt: "2026-12-01T00:00:00.000Z" },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [
            {
              type: "table",
              content: [
                cellsRow(["Clause", "Field", "Operator", "Value", "Escalation", "Section"]),
                cellsRow(["C-1", "amount_usd", "<=", "10000", "-", "sec-1"]),
              ],
            },
          ],
        }),
      },
    },
    _links: { webui: `/spaces/FIN/pages/${pageId}/Policy`, base: "https://site.test/wiki" },
  };
}

function makeNonPolicyPage(pageId: string) {
  return {
    id: pageId,
    title: `Runbook ${pageId}`,
    version: { number: 1, createdAt: "2026-12-01T00:00:00.000Z" },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "No clause table." }] }],
        }),
      },
    },
    _links: { webui: `/spaces/FIN/pages/${pageId}/Runbook`, base: "https://site.test/wiki" },
  };
}

function makeIssue(key: string, opts: { totalComments?: number; amountUsd?: number } = {}) {
  const total = opts.totalComments ?? 1;
  return {
    key,
    fields: {
      summary: `Request ${key}`,
      labels: [],
      reporter: { accountId: "acc-req", displayName: "Dana Whitfield" },
      description: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: `amount_usd: ${opts.amountUsd ?? 5000}` }],
          },
        ],
      },
      comment: {
        total,
        comments:
          total <= 20
            ? [
                {
                  id: `c-${key}`,
                  author: { accountId: "acc-app", displayName: "Kofi Mensah" },
                  created: "2026-12-05T10:00:00.000Z",
                  body: {
                    type: "doc",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
                  },
                },
              ]
            : Array.from({ length: 20 }, (_, i) => ({
                id: `emb-${i}`,
                author: { accountId: "acc-other", displayName: "Commenter" },
                created: "2026-12-04T10:00:00.000Z",
                body: {
                  type: "doc",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Note" }] }],
                },
              })),
      },
    },
  };
}

function resetMocks() {
  recordedCalls.length = 0;
  kvsStore.clear();
  kvsGetCalls.length = 0;
  kvsSetCalls.length = 0;
  mockUserRequestJira.mockReset();
  mockUserRequestConfluence.mockReset();
  mockAppRequestJira.mockReset();
  mockKvsGet.mockReset();
  mockKvsSet.mockReset();
  mockKvsDelete.mockReset();

  mockKvsGet.mockImplementation((key: string) =>
    traceIo(`kvs.get:${key}`, () => {
      kvsGetCalls.push(key);
      return kvsStore.get(key);
    }),
  );
  mockKvsSet.mockImplementation((key: string, value: unknown) =>
    traceIo(`kvs.set:${key}`, () => {
      kvsSetCalls.push({ key, value });
      kvsStore.set(key, value);
    }),
  );
  mockKvsDelete.mockImplementation((key: string) =>
    traceIo(`kvs.delete:${key}`, () => {
      kvsStore.delete(key);
    }),
  );
  mockAppRequestJira.mockImplementation((r: unknown) => {
    const u = String((r as { value?: string }).value ?? r);
    return traceIo(`app.jira:${u}`, () => okJson({}));
  });
}

beforeEach(() => {
  resetMocks();
});

describe("I/O parallelism and batched policy link writes", () => {
  it("single-issue verifyLiveOrRecorded with 150 comments runs in <= 5 serial waves (down from 8+)", async () => {
    // Seed warm top-of-list state in KVS
    kvsStore.set("policy-dependents:77", { issueKeys: ["FIN-150"] });
    kvsStore.set("issue-policy:FIN-150", "77");

    mockUserRequestJira.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/remotelink")) {
        return traceIo("jira:remotelink", () =>
          okJson([{ object: { url: "https://site.test/wiki/spaces/FIN/pages/77/Policy" } }]),
        );
      }
      if (u.includes("startAt=100")) {
        return traceIo("jira:comments-page-2", () =>
          okJson({
            comments: [
              {
                id: "c-page-2-approval",
                author: { accountId: "acc-app", displayName: "Kofi Mensah" },
                created: "2026-12-05T10:00:00.000Z",
                body: {
                  type: "doc",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
                },
              },
            ],
          }),
        );
      }
      if (u.includes("/comment?")) {
        return traceIo("jira:comments-page-1", () => okJson({ comments: [] }));
      }
      return traceIo("jira:issue", () => okJson(makeIssue("FIN-150", { totalComments: 150 })));
    });

    mockUserRequestConfluence.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/versions")) {
        return traceIo("conf:versions", () => okJson({ results: [{ number: 1 }] }));
      }
      return traceIo("conf:page-77", () => okJson(makePolicyPage("77", 1)));
    });

    const result = await verifyLiveOrRecorded("FIN-150");
    expect(result.report.verdict).toBe("verified");
    expect(result.report.fallbackUsed).toBe(false);

    const waves = computeWaves(recordedCalls);
    // Wave 1: issue + remotelink + audit-receipt
    // Wave 2: comments-page-1 + comments-page-2 + conf:page-77
    // Wave 3: conf:versions
    // Wave 4: kvs.get(policy-dependents:77) + kvs.get(issue-policy:FIN-150)
    expect(waves.length).toBeLessThanOrEqual(5);
    expect(waves[0].map((c) => c.label)).toEqual(
      expect.arrayContaining(["jira:issue", "jira:remotelink", "kvs.get:audit-receipt:FIN-150"]),
    );
    expect(waves[1].map((c) => c.label)).toEqual(
      expect.arrayContaining(["jira:comments-page-1", "jira:comments-page-2", "conf:page-77"]),
    );
  });

  it("overlaps up to 3 candidate Confluence fetches with comment pagination while preserving fail-closed order", async () => {
    const makeClient = (confHandler: (u: string) => Promise<MockRes>) =>
      ({
        requestJira: (r: unknown) => {
          const u = String((r as { value?: string }).value ?? r);
          if (u.includes("/remotelink")) {
            return traceIo("jira:remotelink", () =>
              okJson([
                { object: { url: "https://site.test/wiki/spaces/FIN/pages/55/Runbook" } },
                { object: { url: "https://site.test/wiki/spaces/FIN/pages/66/Notes" } },
                { object: { url: "https://site.test/wiki/spaces/FIN/pages/77/Policy" } },
              ]),
            );
          }
          if (u.includes("startAt=100")) {
            return traceIo("jira:comments-page-2", () => okJson({ comments: [] }));
          }
          if (u.includes("/comment?")) {
            return traceIo("jira:comments-page-1", () => okJson({ comments: [] }));
          }
          return traceIo("jira:issue", () => okJson(makeIssue("FIN-3", { totalComments: 150 })));
        },
        requestConfluence: (r: unknown) =>
          confHandler(String((r as { value?: string }).value ?? r)),
      }) as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    // Case 1: 2 non-policy pages + 1 valid policy page -> all 3 pages + both comment pages overlap in Wave 2
    const okClient = makeClient((u) => {
      if (u.includes("/versions"))
        return traceIo("conf:versions", () => okJson({ results: [{ number: 1 }] }));
      if (u.includes("/pages/55"))
        return traceIo("conf:page-55", () => okJson(makeNonPolicyPage("55")));
      if (u.includes("/pages/66"))
        return traceIo("conf:page-66", () => okJson(makeNonPolicyPage("66")));
      return traceIo("conf:page-77", () => okJson(makePolicyPage("77")));
    });
    const hOk = await hydrate("FIN-3", okClient);
    expect("request" in hOk && hOk.policy.pageId).toBe("77");
    const waves = computeWaves(recordedCalls);
    expect(waves[1].map((c) => c.label)).toEqual(
      expect.arrayContaining([
        "jira:comments-page-1",
        "jira:comments-page-2",
        "conf:page-55",
        "conf:page-66",
        "conf:page-77",
      ]),
    );

    // Case 2: First link 403, second link 500, third link valid -> fails closed with first link's 403
    recordedCalls.length = 0;
    const failOrderClient = makeClient((u) => {
      if (u.includes("/pages/55")) {
        return traceIo("conf:page-55", () => ({ ok: false, status: 403, json: async () => ({}) }));
      }
      if (u.includes("/pages/66")) {
        return traceIo("conf:page-66", () => ({ ok: false, status: 500, json: async () => ({}) }));
      }
      return traceIo("conf:page-77", () => okJson(makePolicyPage("77")));
    });
    const hFail = await hydrate("FIN-3", failOrderClient);
    expect("fallbackReason" in hFail).toBe(true);
    expect(hFail).toMatchObject({
      fallbackKind: "no_access",
      fallbackReason: expect.stringContaining("HTTP 403"),
    });
  });

  it("recordPolicyLink takes 1 wave (warm top), 2 waves (warm non-top), and 3 waves (cold)", async () => {
    // 1. Warm top-of-list -> 1 wave
    kvsStore.set("policy-dependents:77", { issueKeys: ["FIN-1", "FIN-2"] });
    kvsStore.set("issue-policy:FIN-1", "77");
    recordedCalls.length = 0;
    await recordPolicyLink("77", "FIN-1");
    expect(computeWaves(recordedCalls)).toHaveLength(1);

    // 2. Warm non-top -> 2 waves
    kvsStore.set("issue-policy:FIN-2", "77");
    recordedCalls.length = 0;
    await recordPolicyLink("77", "FIN-2");
    expect(computeWaves(recordedCalls)).toHaveLength(2);
    expect((kvsStore.get("policy-dependents:77") as { issueKeys: string[] }).issueKeys).toEqual([
      "FIN-2",
      "FIN-1",
    ]);

    // 3. Cold -> 3 waves (parallel gets -> parallel kvs.set + Jira PUT -> kvs.set marker)
    recordedCalls.length = 0;
    await recordPolicyLink("77", "FIN-3");
    const coldWaves = computeWaves(recordedCalls);
    expect(coldWaves).toHaveLength(3);
    expect(coldWaves[0].map((c) => c.label)).toEqual(
      expect.arrayContaining(["kvs.get:policy-dependents:77", "kvs.get:issue-policy:FIN-3"]),
    );
    expect(coldWaves[1].map((c) => c.label)).toEqual(
      expect.arrayContaining([
        "kvs.set:policy-dependents:77",
        expect.stringContaining("/properties/signetgate"),
      ]),
    );
    expect(coldWaves[2].map((c) => c.label)).toEqual(["kvs.set:issue-policy:FIN-3"]);
  });

  it("searchLinkedIssuesForPolicy overlaps KVS getDependentIssues and JQL search in 1 wave with exact merged order and total", async () => {
    kvsStore.set("policy-dependents:77", { issueKeys: ["FIN-1", "FIN-2"] });
    const client = {
      requestJira: (r: unknown) =>
        traceIo(`jira:${String((r as { value?: string }).value ?? r)}`, () =>
          okJson({
            issues: [{ key: "FIN-2" }, { key: "FIN-3" }],
            total: 10,
          }),
        ),
      requestConfluence: vi.fn(),
    } as unknown as Parameters<typeof searchLinkedIssuesForPolicy>[1];

    const res = await searchLinkedIssuesForPolicy("77", client, 8);
    expect(res).toEqual({ keys: ["FIN-1", "FIN-2", "FIN-3"], total: 10 });
    const waves = computeWaves(recordedCalls);
    expect(waves).toHaveLength(1);
    expect(waves[0].map((c) => c.label)).toEqual(
      expect.arrayContaining([
        "kvs.get:policy-dependents:77",
        expect.stringContaining("/search/jql"),
      ]),
    );
  });

  it("8-issue auditPolicyBlastRadius issues exactly 1 kvs.set for policy-dependents:{pageId} retaining all 8 keys", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    mockUserRequestJira.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/search/jql")) {
        return traceIo("jira:search", () =>
          okJson({ issues: keys.map((key) => ({ key })), total: 8 }),
        );
      }
      const match = u.match(/\/issue\/(FIN-\d+)/);
      const key = match?.[1] ?? "FIN-1";
      if (u.includes("/remotelink")) {
        return traceIo(`jira:remotelink:${key}`, () =>
          okJson([{ object: { url: "https://site.test/wiki/spaces/FIN/pages/77/Policy" } }]),
        );
      }
      return traceIo(`jira:issue:${key}`, () => okJson(makeIssue(key)));
    });
    mockUserRequestConfluence.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/versions")) {
        return traceIo("conf:versions", () => okJson({ results: [{ number: 1 }] }));
      }
      return traceIo("conf:page-77", () => okJson(makePolicyPage("77", 1)));
    });

    const client = {
      requestJira: mockUserRequestJira,
      requestConfluence: mockUserRequestConfluence,
    } as unknown as Parameters<typeof auditPolicyBlastRadius>[1];

    const res = await auditPolicyBlastRadius("77", client);
    expect(res.liveReports).toHaveLength(8);
    expect(res.totalLinkedCount).toBe(8);

    const depSets = kvsSetCalls.filter((c) => c.key === "policy-dependents:77");
    expect(depSets).toHaveLength(1);
    const savedKeys = (depSets[0].value as { issueKeys: string[] }).issueKeys;
    expect(savedKeys).toHaveLength(8);
    expect(new Set(savedKeys)).toEqual(new Set(keys));

    // All 8 cold issues received Jira property PUTs
    expect(mockAppRequestJira).toHaveBeenCalledTimes(8);

    // Second run with warm markers skips all Jira property PUTs and policy-dependents rewrite
    kvsSetCalls.length = 0;
    mockAppRequestJira.mockClear();
    await auditPolicyBlastRadius("77", client);
    expect(mockAppRequestJira).not.toHaveBeenCalled();
    expect(kvsSetCalls.filter((c) => c.key === "policy-dependents:77")).toHaveLength(0);
  });

  it("auditPolicyImpactAction project triage batches policy-dependents writes across multiple issues", async () => {
    const keys = ["FIN-1", "FIN-2", "FIN-3", "FIN-4"];
    mockUserRequestJira.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/search/jql")) {
        return traceIo("jira:search", () => okJson({ issues: keys.map((key) => ({ key })) }));
      }
      const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
      if (u.includes("/remotelink")) {
        return traceIo(`jira:remotelink:${key}`, () =>
          okJson([{ object: { url: "https://site.test/wiki/spaces/FIN/pages/77/Policy" } }]),
        );
      }
      return traceIo(`jira:issue:${key}`, () => okJson(makeIssue(key)));
    });
    mockUserRequestConfluence.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/versions"))
        return traceIo("conf:versions", () => okJson({ results: [{ number: 1 }] }));
      return traceIo("conf:page-77", () => okJson(makePolicyPage("77", 1)));
    });

    const res = (await auditPolicyImpactAction({ target: "FIN" })) as {
      issues?: { key: string; verdict: string }[];
    };
    expect(res.issues).toHaveLength(4);
    const depSets = kvsSetCalls.filter((c) => c.key === "policy-dependents:77");
    expect(depSets).toHaveLength(1);
    expect(new Set((depSets[0].value as { issueKeys: string[] }).issueKeys)).toEqual(new Set(keys));
  });

  it("contextStatusHandler returns verified lozenge and background loadAuditReceipt rejection never emits unhandledRejection", async () => {
    kvsStore.set("policy-dependents:77", { issueKeys: ["FIN-9"] });
    kvsStore.set("issue-policy:FIN-9", "77");
    mockUserRequestJira.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/remotelink")) {
        return traceIo("jira:remotelink", () =>
          okJson([{ object: { url: "https://site.test/wiki/spaces/FIN/pages/77/Policy" } }]),
        );
      }
      return traceIo("jira:issue", () => okJson(makeIssue("FIN-9")));
    });
    mockUserRequestConfluence.mockImplementation((r: unknown) => {
      const u = String((r as { value?: string }).value ?? r);
      if (u.includes("/versions"))
        return traceIo("conf:versions", () => okJson({ results: [{ number: 1 }] }));
      return traceIo("conf:page-77", () => okJson(makePolicyPage("77", 1)));
    });

    const lozenge = await contextStatusHandler({ extension: { issue: { key: "FIN-9" } } });
    expect(lozenge.status.value.label).toBe("Verified");

    // Verify background loadAuditReceipt rejection is safely caught when hydrate throws NeedsAuthenticationError
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      mockKvsGet.mockImplementationOnce(async () => {
        await delay(5);
        throw new Error("KVS unavailable");
      });
      mockUserRequestJira.mockRejectedValueOnce(
        new NeedsAuthenticationError("Auth required", "jira"),
      );
      await expect(verifyLiveOrRecorded("FIN-AUTH")).rejects.toBeInstanceOf(
        NeedsAuthenticationError,
      );
      await delay(20);
      expect(unhandled).toHaveLength(0);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
