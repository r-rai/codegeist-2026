import { NeedsAuthenticationError } from "@forge/api";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HYDRATE_DEADLINE_MS,
  hydrate,
  hydratePolicyPage,
  type PolicyCache,
} from "../../src/adapter/hydrate";
import {
  assemble,
  type ConfluencePage,
  findTable,
  type JiraIssue,
  NO_CLAUSE_TABLE,
  parseCites,
  parseNativeFields,
} from "../../src/adapter/parse";
import { verify } from "../../src/engine/index";
import { mapWithConcurrency } from "../../src/service";

type Res = { ok: boolean; status: number; json: () => Promise<unknown> };
const ok = (body: unknown): Promise<Res> =>
  Promise.resolve({ ok: true, status: 200, json: async () => body });
const issue = {
  key: "SUP-1",
  fields: {
    summary: "Retroactive bereavement fare refund",
    labels: ["seed:SUP-219"],
    description: { type: "doc", content: [] },
  },
};
const remotelinks = [{ object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" } }];

function client(confluence: () => Promise<Res>) {
  return {
    requestJira: (r: unknown) =>
      String((r as { value?: string }).value ?? r).includes("remotelink")
        ? ok(remotelinks)
        : ok(issue),
    requestConfluence: confluence,
  } as unknown as Parameters<typeof hydrate>[1];
}

afterEach(() => vi.useRealTimers());

describe("hydrate (fake Forge client)", () => {
  it("rethrows NeedsAuthenticationError so Forge can show the consent prompt", async () => {
    const c = client(() =>
      Promise.reject(new NeedsAuthenticationError("Authentication Required", "confluence")),
    );
    await expect(hydrate("SUP-1", c)).rejects.toBeInstanceOf(NeedsAuthenticationError);
  });

  it("keeps the seed label when a later fetch fails (SPEC §3 label -> key -> FIN-408)", async () => {
    const h = await hydrate(
      "SUP-1",
      client(() => Promise.resolve({ ok: false, status: 403, json: async () => ({}) })),
    );
    expect(h).toMatchObject({
      fallbackReason:
        "you can't open the linked Confluence policy page (restricted or deleted; HTTP 403)",
      labels: ["seed:SUP-219"],
    });
  });

  it("only Confluence 403/404 read as no page access; other failures keep the HTTP status", async () => {
    const h = await hydrate(
      "SUP-1",
      client(() => Promise.resolve({ ok: false, status: 500, json: async () => ({}) })),
    );
    expect(h).toMatchObject({ fallbackReason: "Confluence page returned HTTP 500" });
  });

  it("falls back after the single 10s deadline", async () => {
    vi.useFakeTimers();
    const p = hydrate(
      "SUP-1",
      client(() => new Promise<Res>(() => undefined)),
    );
    await vi.advanceTimersByTimeAsync(HYDRATE_DEADLINE_MS);
    expect(await p).toMatchObject({
      fallbackReason: "live hydrate exceeded 10s",
      labels: ["seed:SUP-219"],
    });
  });

  it("survives a /remotelink 500 via description link and preserves seed label on later Confluence failure", async () => {
    const issueWithLink = {
      ...issue,
      fields: {
        ...issue.fields,
        description: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "Policy",
                  marks: [
                    {
                      type: "link",
                      attrs: { href: "https://site.test/wiki/spaces/SGP/pages/77/Policy" },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    };
    const page77 = {
      id: "77",
      title: "Policy",
      version: { number: 1, createdAt: "2026-12-01T00:00:00Z" },
      body: {
        atlas_doc_format: {
          value: JSON.stringify({
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  {
                    type: "tableRow",
                    content: ["Clause", "Field", "Operator", "Value", "Escalation", "Section"].map(
                      (t) => ({
                        type: "tableCell",
                        content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
                      }),
                    ),
                  },
                  {
                    type: "tableRow",
                    content: ["B-1", "refund_window_days", "<=", "30", "-", "sec-1"].map((t) => ({
                      type: "tableCell",
                      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
                    })),
                  },
                ],
              },
            ],
          }),
        },
      },
      _links: { webui: "/spaces/SGP/pages/77/Policy", base: "https://site.test/wiki" },
    };
    const okClient = {
      requestJira: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("remotelink")
          ? Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
          : ok(issueWithLink),
      requestConfluence: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("/versions")
          ? ok({ results: [{ number: 1 }] })
          : ok(page77),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hOk = await hydrate("SUP-1", okClient);
    expect("request" in hOk && hOk.policy.pageId).toBe("77");

    const failConfluenceClient = {
      requestJira: okClient.requestJira,
      requestConfluence: () => Promise.resolve({ ok: false, status: 403, json: async () => ({}) }),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hFail = await hydrate("SUP-1", failConfluenceClient);
    expect(hFail).toMatchObject({
      fallbackReason:
        "you can't open the linked Confluence policy page (restricted or deleted; HTTP 403)",
      labels: ["seed:SUP-219"],
    });
  });

  it("rethrows NeedsAuthenticationError from /remotelink", async () => {
    const c = {
      requestJira: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("remotelink")
          ? Promise.reject(new NeedsAuthenticationError("Authentication Required", "jira"))
          : ok(issue),
      requestConfluence: () => ok({}),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    await expect(hydrate("SUP-1", c)).rejects.toBeInstanceOf(NeedsAuthenticationError);
  });

  it("fetches /comment?maxResults=100 when total exceeds embedded comments", async () => {
    const pagedIssue = {
      ...issue,
      fields: {
        ...issue.fields,
        comment: { total: 60, comments: [] },
      },
    };
    const page77 = {
      id: "77",
      title: "Policy",
      version: { number: 1, createdAt: "2026-12-01T00:00:00Z" },
      body: {
        atlas_doc_format: {
          value: JSON.stringify({
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  {
                    type: "tableRow",
                    content: ["Clause", "Field", "Operator", "Value", "Escalation", "Section"].map(
                      (t) => ({
                        type: "tableCell",
                        content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
                      }),
                    ),
                  },
                  {
                    type: "tableRow",
                    content: ["B-1", "refund_window_days", "<=", "30", "-", "sec-1"].map((t) => ({
                      type: "tableCell",
                      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
                    })),
                  },
                ],
              },
            ],
          }),
        },
      },
      _links: { webui: "/spaces/SGP/pages/77/Policy", base: "https://site.test/wiki" },
    };
    const seenUrls: string[] = [];
    const c = {
      requestJira: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        seenUrls.push(u);
        if (u.includes("remotelink")) return ok(remotelinks);
        if (u.includes("/comment?")) {
          return ok({
            comments: [
              {
                author: { accountId: "acc-1", displayName: "Imani Okafor" },
                created: "2026-12-05T10:00:00Z",
                body: {
                  type: "doc",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
                },
              },
            ],
          });
        }
        return ok(pagedIssue);
      },
      requestConfluence: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("/versions")
          ? ok({ results: [{ number: 1 }] })
          : ok(page77),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const h = await hydrate("SUP-1", c);
    expect(seenUrls.some((u) => u.includes("/comment?orderBy=-created&maxResults=100"))).toBe(true);
    expect("request" in h && h.request.approvals).toHaveLength(1);
    expect("request" in h && h.request.approvals[0].approver).toBe("Imani Okafor");

    // a failed comment fetch fails closed so newer revocations cannot be silently missed
    const embedded = {
      ...pagedIssue,
      fields: {
        ...pagedIssue.fields,
        comment: {
          total: 60,
          comments: [
            {
              author: { accountId: "acc-2", displayName: "Kofi Mensah" },
              created: "2026-12-05T11:00:00Z",
              body: {
                type: "doc",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
              },
            },
          ],
        },
      },
    };
    const failComments = {
      requestJira: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("remotelink")) return ok(remotelinks);
        if (u.includes("/comment?"))
          return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
        return ok(embedded);
      },
      requestConfluence: c.requestConfluence,
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const h2 = await hydrate("SUP-1", failComments);
    expect("fallbackReason" in h2 && h2.fallbackReason).toBe("Jira comments returned HTTP 500");
  });

  it("requests descending Confluence versions, skips non-policy first link, and survives single old-version 404", async () => {
    const pageWithoutTable = {
      id: "55",
      title: "Runbook",
      version: { number: 1, createdAt: "2026-12-01T00:00:00Z" },
      body: { atlas_doc_format: { value: JSON.stringify({ type: "doc", content: [] }) } },
    };
    const policyPage = {
      id: "77",
      title: "Policy",
      version: { number: 21, createdAt: "2026-12-02T00:00:00Z" },
      body: {
        atlas_doc_format: {
          value: JSON.stringify({
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  {
                    type: "tableRow",
                    content: ["Clause", "Field", "Operator", "Value"].map((t) => ({
                      type: "tableCell",
                      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
                    })),
                  },
                  {
                    type: "tableRow",
                    content: ["B-1", "refund_window_days", "<=", "30"].map((t) => ({
                      type: "tableCell",
                      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
                    })),
                  },
                ],
              },
            ],
          }),
        },
      },
      _links: { webui: "/spaces/SGP/pages/77/Policy", base: "https://site.test/wiki" },
    };
    const twoLinks = [
      {
        application: { type: "com.atlassian.confluence" },
        object: { url: "https://site.test/wiki/spaces/SGP/pages/55/Runbook" },
      },
      {
        application: { type: "com.atlassian.confluence" },
        object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" },
      },
    ];
    const seenConfUrls: string[] = [];
    const c = {
      requestJira: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("remotelink")
          ? ok(twoLinks)
          : ok(issue),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        seenConfUrls.push(u);
        if (u.includes("/pages/55")) {
          return u.includes("/versions") ? ok({ results: [{ number: 1 }] }) : ok(pageWithoutTable);
        }
        if (u.includes("/versions")) {
          return ok({ results: [{ number: 21 }, { number: 20 }] });
        }
        if (u.includes("version=20")) {
          return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
        }
        return ok(policyPage);
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const h = await hydrate("SUP-1", c);
    expect(seenConfUrls.some((u) => u.includes("sort=-modified-date"))).toBe(true);
    expect("request" in h && h.policy.pageId).toBe("77");
  });
});

describe("ADF edge cases", () => {
  it("splits Cites on a hardBreak (Shift+Enter)", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Cites: B-2.1-r3" },
            { type: "hardBreak" },
            { type: "text", text: "Reviewed by care ops" },
          ],
        },
      ],
    };
    expect(parseCites(doc)).toEqual(["B-2.1-r3"]);
  });

  it("finds a table nested in a layout", () => {
    const cellOf = (t: string) => ({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
    });
    const doc = {
      type: "doc",
      content: [
        {
          type: "layoutSection",
          content: [
            {
              type: "layoutColumn",
              content: [
                {
                  type: "table",
                  content: [
                    { type: "tableRow", content: [cellOf("Clause"), cellOf("Field")] },
                    { type: "tableRow", content: [cellOf("T-4.2"), cellOf("amount_usd")] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(findTable(doc, "Clause")).toHaveLength(1);
  });
});

describe("fail closed (red-team v3.0.0)", () => {
  const cellsRow = (cells: string[]) => ({
    type: "tableRow",
    content: cells.map((t) => ({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
    })),
  });
  const policy = (id: string, version: number, rows: string[][]) => ({
    id,
    title: "Policy",
    version: { number: version, createdAt: "2026-12-02T00:00:00Z" },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [
            {
              type: "table",
              content: [cellsRow(["Clause", "Field", "Operator", "Value"]), ...rows.map(cellsRow)],
            },
          ],
        }),
      },
    },
    _links: { webui: `/spaces/SGP/pages/${id}/Policy`, base: "https://site.test/wiki" },
  });
  const twoLinks = ["55", "77"].map((id) => ({
    object: { url: `https://site.test/wiki/spaces/SGP/pages/${id}/P` },
  }));
  const fail = (status: number) => Promise.resolve({ ok: false, status, json: async () => ({}) });
  const jira =
    (links: unknown, iss: unknown = issue) =>
    (r: unknown) =>
      String((r as { value?: string }).value ?? r).includes("remotelink") ? ok(links) : ok(iss);

  it("a restricted first policy link never falls through to a laxer second link", async () => {
    const c = {
      requestJira: jira(twoLinks),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/pages/55")) return fail(403);
        return u.includes("/versions")
          ? ok({ results: [{ number: 1 }] })
          : ok(policy("77", 1, [["L-1", "amount_usd", "<=", "999999999"]]));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const h = await hydrate("SUP-1", c);
    expect("request" in h).toBe(false);
    expect(h).toMatchObject({ fallbackReason: expect.stringContaining("HTTP 403") });
  });

  it("a throttled older version (429) falls back instead of skipping a retired-clause trap", async () => {
    const c = {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) return ok({ results: [{ number: 2 }, { number: 1 }] });
        if (u.includes("version=1")) return fail(429);
        return ok(policy("77", 2, [["B-1", "refund_window_days", "<=", "30"]]));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    expect(await hydrate("SUP-1", c)).toMatchObject({
      fallbackReason: expect.stringContaining("HTTP 429"),
    });
  });

  it("a native Jira field beats a description line with the same key", async () => {
    const iss = {
      key: "FIN-9",
      names: { customfield_10050: "Amount USD" },
      fields: {
        summary: "Wire",
        labels: [],
        customfield_10050: 12_000_000,
        description: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "amount_usd: 1" }] }],
        },
      },
    };
    const c = {
      requestJira: jira([twoLinks[1]], iss),
      requestConfluence: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("/versions")
          ? ok({ results: [{ number: 1 }] })
          : ok(policy("77", 1, [["T-4.2", "amount_usd", "<=", "7800000"]])),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const h = await hydrate("FIN-9", c);
    expect("request" in h && h.request.payload.amount_usd).toBe(12_000_000);
  });

  it("a duplicated clause id falls back instead of silently dropping a rule", async () => {
    const c = {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("/versions")
          ? ok({ results: [{ number: 1 }] })
          : ok(
              policy("77", 1, [
                ["C-1", "amount_usd", "<=", "100"],
                ["C-1", "currency", "==", "USD"],
              ]),
            ),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    expect(await hydrate("SUP-1", c)).toMatchObject({
      fallbackReason: "clause C-1 appears twice in the policy table",
    });
  });

  it("resolves text-less Capability mentions via one ?body-format=view fetch, falls back safely, and skips fetch when attrs.text is present", async () => {
    const makeCapPage = (mentionAttrs: Record<string, unknown>) => ({
      id: "77",
      title: "Policy",
      version: { number: 1, createdAt: "2026-12-01T00:00:00Z" },
      body: {
        atlas_doc_format: {
          value: JSON.stringify({
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  cellsRow(["Clause", "Field", "Operator", "Value", "Escalation", "Section"]),
                  cellsRow(["C-1", "amount_usd", "<=", "100", "override", "sec-1"]),
                ],
              },
              {
                type: "table",
                content: [
                  cellsRow(["Capability", "Holders"]),
                  {
                    type: "tableRow",
                    content: [
                      {
                        type: "tableCell",
                        content: [
                          { type: "paragraph", content: [{ type: "text", text: "D+:override" }] },
                        ],
                      },
                      {
                        type: "tableCell",
                        content: [
                          {
                            type: "paragraph",
                            content: [{ type: "mention", attrs: mentionAttrs }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          }),
        },
      },
      _links: { webui: "/spaces/SGP/pages/77/Policy", base: "https://site.test/wiki" },
    });

    // 1. Missing attrs.text -> one ?body-format=view lookup resolves display name.
    const viewCalls: string[] = [];
    const cResolved = {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) return ok({ results: [{ number: 1 }] });
        if (u.includes("body-format=view")) {
          viewCalls.push(u);
          return ok({
            body: {
              view: {
                value:
                  '<a class="confluence-userlink user-mention" data-account-id="712020:abc-123">Kofi Mensah</a>',
              },
            },
          });
        }
        return ok(makeCapPage({ id: "712020:abc-123" }));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hResolved = await hydrate("SUP-1", cResolved);
    expect(viewCalls).toHaveLength(1);
    expect("request" in hResolved && hResolved.policy.capabilityGrants["D+:override"]).toEqual([
      "Kofi Mensah",
    ]);

    // 2. Lookup failure -> still succeeds and falls back to "Unknown user", never raw accountId.
    const cFail = {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) return ok({ results: [{ number: 1 }] });
        if (u.includes("body-format=view")) return fail(403);
        return ok(makeCapPage({ id: "712020:abc-123" }));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hFail = await hydrate("SUP-1", cFail);
    expect("request" in hFail && hFail.policy.capabilityGrants["D+:override"]).toEqual([
      "Unknown user",
    ]);

    // 3. Populated attrs.text -> zero ?body-format=view calls.
    const skipCalls: string[] = [];
    const cPopulated = {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) return ok({ results: [{ number: 1 }] });
        if (u.includes("body-format=view")) {
          skipCalls.push(u);
          return ok({});
        }
        return ok(makeCapPage({ id: "712020:abc-123", text: "@Kofi Mensah" }));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hPopulated = await hydrate("SUP-1", cPopulated);
    expect(skipCalls).toHaveLength(0);
    expect("request" in hPopulated && hPopulated.policy.capabilityGrants["D+:override"]).toEqual([
      "Kofi Mensah",
    ]);
  });

  it("returns typed fallbackKind for unlinked_policy, no_access, and transient_error", async () => {
    // 1. Unlinked issue -> unlinked_policy
    const unlinkedClient = {
      requestJira: jira([]),
      requestConfluence: () => ok({}),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hUnlinked = await hydrate("SUP-1", unlinkedClient);
    expect(hUnlinked).toMatchObject({
      fallbackKind: "unlinked_policy",
      fallbackReason: expect.stringContaining("no Confluence policy page linked"),
    });

    // 2. Restricted linked page (403) -> no_access (fail closed, never falls through)
    const restrictedClient = {
      requestJira: jira(twoLinks),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/pages/55")) return fail(403);
        return ok(policy("77", 1, [["L-1", "amount_usd", "<=", "999999999"]]));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hNoAccess = await hydrate("SUP-1", restrictedClient);
    expect(hNoAccess).toMatchObject({
      fallbackKind: "no_access",
      fallbackReason: expect.stringContaining("HTTP 403"),
    });

    // 3. Confluence HTTP 500 -> transient_error
    const serverErrClient = {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: () => fail(500),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    const hTransient = await hydrate("SUP-1", serverErrClient);
    expect(hTransient).toMatchObject({
      fallbackKind: "transient_error",
      fallbackReason: "Confluence page returned HTTP 500",
    });

    // 4. 10s deadline timeout -> transient_error
    vi.useFakeTimers();
    const pending = hydrate("SUP-1", {
      requestJira: jira([twoLinks[1]]),
      requestConfluence: () => new Promise<Res>(() => undefined),
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>);
    await vi.advanceTimersByTimeAsync(HYDRATE_DEADLINE_MS);
    expect(await pending).toMatchObject({
      fallbackKind: "transient_error",
      fallbackReason: "live hydrate exceeded 10s",
    });
  });
});

describe("request-scoped policy hydration cache (batch audits)", () => {
  const cellsRow = (cells: string[]) => ({
    type: "tableRow",
    content: cells.map((t) => ({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
    })),
  });
  const makePolicyPage = (id: string, version: number, limit = "1000") => ({
    id,
    title: `Policy ${id}`,
    version: {
      number: version,
      createdAt: `2026-12-${String(Math.min(version, 28)).padStart(2, "0")}T00:00:00Z`,
    },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [
            {
              type: "table",
              content: [
                cellsRow(["Clause", "Field", "Operator", "Value", "Escalation", "Section"]),
                cellsRow([`C-${id}`, "amount_usd", "<=", limit, "-", "sec-1"]),
              ],
            },
          ],
        }),
      },
    },
    _links: { webui: `/spaces/SGP/pages/${id}/Policy`, base: "https://site.test/wiki" },
  });

  const makeIssue = (key: string, amountUsd: number, approver: string) => ({
    key,
    fields: {
      summary: `Request ${key}`,
      labels: [],
      description: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: `amount_usd: ${amountUsd}` }] },
        ],
      },
      comment: {
        total: 1,
        comments: [
          {
            id: `c-${key}`,
            author: { accountId: `acc-${key}`, displayName: approver },
            created: "2026-12-25T10:00:00Z",
            body: {
              type: "doc",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
            },
          },
        ],
      },
    },
  });

  const tick = () => new Promise<void>((r) => setTimeout(r, 2));

  it("reuses hydratePolicyPage fetch and bounds concurrency across an 8-issue blast-radius audit on a 20-version policy", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = Array.from({ length: 20 }, (_, i) => ({ number: 20 - i }));
    let totalConfluenceCalls = 0;
    let inFlight = 0;
    let peakInFlight = 0;

    const countingClient = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const match = u.match(/\/issue\/(FIN-\d+)/);
        const key = match?.[1] ?? "FIN-1";
        const idx = Number(key.split("-")[1]);
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" } },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => makeIssue(key, idx * 250, `Approver ${idx}`),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        totalConfluenceCalls++;
        inFlight++;
        peakInFlight = Math.max(peakInFlight, inFlight);
        try {
          await tick();
          if (u.includes("/versions"))
            return { ok: true, status: 200, json: async () => ({ results: versions }) };
          const verMatch = u.match(/version=(\d+)/);
          const ver = verMatch ? Number(verMatch[1]) : 20;
          return { ok: true, status: 200, json: async () => makePolicyPage("77", ver) };
        } finally {
          inFlight--;
        }
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const inspection = await hydratePolicyPage("77", countingClient, cache);
    expect(inspection.hasPolicyTable).toBe(true);
    expect(inspection.version).toBe(20);

    const results = await mapWithConcurrency(keys, 4, (k) => hydrate(k, countingClient, cache));
    expect(totalConfluenceCalls).toBeLessThanOrEqual(21);
    expect(peakInFlight).toBeLessThanOrEqual(4);
    expect(results).toHaveLength(8);
    results.forEach((h, i) => {
      expect("request" in h).toBe(true);
      if ("request" in h) {
        expect(h.request.key).toBe(`FIN-${i + 1}`);
        expect(h.request.payload.amount_usd).toBe((i + 1) * 250);
        expect(h.request.approvals[0]?.approver).toBe(`Approver ${i + 1}`);
        expect(h.policy.versions).toHaveLength(20);
      }
    });
  });

  it("deduplicates concurrent in-flight policy fetches on a cold cache and caps in-flight Confluence requests at 4", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = Array.from({ length: 20 }, (_, i) => ({ number: 20 - i }));
    let totalConfluenceCalls = 0;
    let inFlight = 0;
    let peakInFlight = 0;

    const countingClient = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
        const idx = Number(key.split("-")[1]);
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" } },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => makeIssue(key, idx * 250, `Approver ${idx}`),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        totalConfluenceCalls++;
        inFlight++;
        peakInFlight = Math.max(peakInFlight, inFlight);
        try {
          await tick();
          if (u.includes("/versions"))
            return { ok: true, status: 200, json: async () => ({ results: versions }) };
          const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 20);
          return { ok: true, status: 200, json: async () => makePolicyPage("77", ver) };
        } finally {
          inFlight--;
        }
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const results = await mapWithConcurrency(keys, 4, (k) => hydrate(k, countingClient, cache));
    expect(totalConfluenceCalls).toBe(21);
    expect(peakInFlight).toBeLessThanOrEqual(4);
    expect(results.every((h) => "request" in h && h.policy.versions.length === 20)).toBe(true);
  });

  it("fails closed across all dependent issues on HTTP 429 for a historical version and propagates NeedsAuthenticationError", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = [5, 4, 3, 2, 1].map((number) => ({ number }));

    // 1. HTTP 429 on version=2 fails closed across all 8 issues in the batch.
    let calls429 = 0;
    const client429 = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" } },
            ],
          };
        }
        return { ok: true, status: 200, json: async () => makeIssue(key, 1500, "Approver") };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        calls429++;
        await tick();
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: versions }) };
        if (u.includes("version=2")) return { ok: false, status: 429, json: async () => ({}) };
        const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 5);
        return { ok: true, status: 200, json: async () => makePolicyPage("77", ver) };
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache429: PolicyCache = new Map();
    // Even if hydratePolicyPage ran first and degraded gracefully on 429, it must NOT cache the 429 version as missing.
    const inspection = await hydratePolicyPage("77", client429, cache429);
    expect(inspection.hasPolicyTable).toBe(true);
    await expect(cache429.get("77")?.versionPages.get(2)).rejects.toThrow("HTTP 429");

    calls429 = 0;
    const batch429 = await mapWithConcurrency(keys, 4, (k) => hydrate(k, client429, cache429));
    expect(calls429).toBeLessThanOrEqual(6);
    for (const h of batch429) {
      expect("request" in h).toBe(false);
      expect(h).toMatchObject({ fallbackReason: expect.stringContaining("HTTP 429") });
    }

    // 2. NeedsAuthenticationError propagates across all concurrent batch callers sharing the cache.
    let authCalls = 0;
    const authClient = {
      requestJira: client429.requestJira,
      requestConfluence: async () => {
        authCalls++;
        await tick();
        throw new NeedsAuthenticationError("Authentication Required", "confluence");
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cacheAuth: PolicyCache = new Map();
    const settled = await Promise.allSettled(keys.map((k) => hydrate(k, authClient, cacheAuth)));
    expect(authCalls).toBe(1); // Stage 1 fetches only current page before /versions
    for (const outcome of settled) {
      expect(outcome.status).toBe("rejected");
      if (outcome.status === "rejected") {
        expect(outcome.reason).toBeInstanceOf(NeedsAuthenticationError);
      }
    }
  });

  it("multi-policy project triage (Case A) fetches each distinct policy page only once across 8 issues", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = [5, 4, 3, 2, 1].map((number) => ({ number }));
    const callsByPage: Record<string, number> = { "77": 0, "88": 0 };

    const multiClient = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
        const idx = Number(key.split("-")[1]);
        const targetPage = idx <= 4 ? "77" : "88";
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: `https://site.test/wiki/spaces/SGP/pages/${targetPage}/Policy` } },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => makeIssue(key, idx * 100, `Approver ${idx}`),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const pageId = u.match(/\/pages\/(\d+)/)?.[1] ?? "77";
        callsByPage[pageId] = (callsByPage[pageId] ?? 0) + 1;
        await tick();
        if (u.includes("/versions"))
          return { ok: true, status: 200, json: async () => ({ results: versions }) };
        const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 5);
        return {
          ok: true,
          status: 200,
          json: async () => makePolicyPage(pageId, ver, pageId === "77" ? "1000" : "2000"),
        };
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const results = await mapWithConcurrency(keys, 4, (k) => hydrate(k, multiClient, cache));
    // Each 5-version policy is fetched lazily once: 1 current + 1 versions = 2 calls each (4 total, not 48).
    expect(callsByPage["77"]).toBe(2);
    expect(callsByPage["88"]).toBe(2);
    expect(results).toHaveLength(8);
    results.forEach((h, i) => {
      expect("request" in h).toBe(true);
      if ("request" in h) {
        expect(h.policy.pageId).toBe(i < 4 ? "77" : "88");
      }
    });
  });

  it("Scenario 1: 8-issue triage with 24 unique 20-version non-policy pages makes 24 Confluence calls (0 /versions, 0 older, 0 view)", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = Array.from({ length: 20 }, (_, i) => ({ number: 20 - i }));
    let currentCalls = 0;
    let versionsCalls = 0;
    let olderCalls = 0;
    let viewCalls = 0;

    const makeNonPolicyPage = (id: string, version: number) => ({
      id,
      title: `Runbook ${id}`,
      version: {
        number: version,
        createdAt: `2026-12-${String(Math.min(version, 28)).padStart(2, "0")}T00:00:00Z`,
      },
      body: {
        atlas_doc_format: {
          value: JSON.stringify({
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "No policy table." }] }],
          }),
        },
      },
      _links: { webui: `/spaces/ENG/pages/${id}/Runbook`, base: "https://site.test/wiki" },
    });

    const client = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
        const idx = Number(key.split("-")[1]);
        if (u.includes("remotelink")) {
          const base = idx * 10;
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: `https://site.test/wiki/spaces/ENG/pages/${base + 1}/Doc` } },
              { object: { url: `https://site.test/wiki/spaces/ENG/pages/${base + 2}/Doc` } },
              { object: { url: `https://site.test/wiki/spaces/ENG/pages/${base + 3}/Doc` } },
            ],
          };
        }
        return { ok: true, status: 200, json: async () => makeIssue(key, 500, `Approver ${idx}`) };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const pageId = u.match(/\/pages\/(\d+)/)?.[1] ?? "11";
        if (u.includes("/versions")) {
          versionsCalls++;
          return { ok: true, status: 200, json: async () => ({ results: versions }) };
        }
        if (u.includes("body-format=view")) {
          viewCalls++;
          return { ok: true, status: 200, json: async () => ({ body: { view: { value: "" } } }) };
        }
        if (u.includes("version=")) {
          olderCalls++;
          const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 1);
          return { ok: true, status: 200, json: async () => makeNonPolicyPage(pageId, ver) };
        }
        currentCalls++;
        return { ok: true, status: 200, json: async () => makeNonPolicyPage(pageId, 20) };
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const results = await mapWithConcurrency(keys, 4, (k) => hydrate(k, client, cache));
    expect(currentCalls).toBe(24);
    expect(versionsCalls).toBe(0);
    expect(olderCalls).toBe(0);
    expect(viewCalls).toBe(0);
    expect(results).toHaveLength(8);
    for (const h of results) {
      expect("request" in h).toBe(false);
      expect(h).toMatchObject({ fallbackReason: NO_CLAUSE_TABLE });
    }
  });

  it("Scenario 2: 1-issue batch hydration on a 20-version ~alice personal-space page makes 1 Confluence call with exact fallback reason", async () => {
    const versions = Array.from({ length: 20 }, (_, i) => ({ number: 20 - i }));
    let currentCalls = 0;
    let versionsCalls = 0;
    let olderCalls = 0;

    const personalPage = (ver: number) => ({
      ...makePolicyPage("901", ver),
      _links: { webui: "/spaces/~alice/pages/901/PersonalPolicy", base: "https://site.test/wiki" },
    });

    const client = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/~alice/pages/901/PersonalPolicy" } },
            ],
          };
        }
        return { ok: true, status: 200, json: async () => makeIssue("FIN-1", 500, "Approver 1") };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          versionsCalls++;
          return { ok: true, status: 200, json: async () => ({ results: versions }) };
        }
        if (u.includes("version=")) {
          olderCalls++;
          return { ok: true, status: 200, json: async () => personalPage(1) };
        }
        currentCalls++;
        return { ok: true, status: 200, json: async () => personalPage(20) };
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const h = await hydrate("FIN-1", client, cache);
    expect(currentCalls).toBe(1);
    expect(versionsCalls).toBe(0);
    expect(olderCalls).toBe(0);
    expect("request" in h).toBe(false);
    expect(h).toMatchObject({
      fallbackReason:
        "personal Confluence spaces (~*) cannot govern Jira approvals; move the policy to a shared governance space",
    });

    // hydratePolicyPage also skips /versions and reuses Stage 1 from cache (0 additional calls).
    const inspection = await hydratePolicyPage("901", client, cache);
    expect(currentCalls).toBe(1);
    expect(versionsCalls).toBe(0);
    expect(olderCalls).toBe(0);
    expect(inspection.hasPolicyTable).toBe(false);
    expect(inspection.error).toBe(
      "Personal Confluence spaces (~*) cannot govern Jira approvals; move this policy to a shared space.",
    );
  });

  it("Scenario 3: 8-issue blast-radius audit on a 20-version policy with text-less Capability @mention makes 22 Confluence calls (1 view render)", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = Array.from({ length: 20 }, (_, i) => ({ number: 20 - i }));
    let currentCalls = 0;
    let versionsCalls = 0;
    let olderCalls = 0;
    let viewCalls = 0;

    const makeMentionPolicyPage = (ver: number) => ({
      id: "77",
      title: "Treasury Policy",
      version: {
        number: ver,
        createdAt: `2026-12-${String(Math.min(ver, 28)).padStart(2, "0")}T00:00:00Z`,
      },
      body: {
        atlas_doc_format: {
          value: JSON.stringify({
            type: "doc",
            content: [
              {
                type: "table",
                content: [
                  cellsRow(["Clause", "Field", "Operator", "Value", "Escalation", "Section"]),
                  cellsRow(["C-77", "amount_usd", "<=", "1000", "cfo-override", "sec-1"]),
                ],
              },
              {
                type: "table",
                content: [
                  cellsRow(["Capability", "Holders"]),
                  {
                    type: "tableRow",
                    content: [
                      {
                        type: "tableCell",
                        content: [
                          {
                            type: "paragraph",
                            content: [{ type: "text", text: "D+:cfo-override" }],
                          },
                        ],
                      },
                      {
                        type: "tableCell",
                        content: [
                          {
                            type: "paragraph",
                            content: [{ type: "mention", attrs: { id: "acc-cfo" } }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          }),
        },
      },
      _links: { webui: "/spaces/SGP/pages/77/Policy", base: "https://site.test/wiki" },
    });

    const client = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
        const idx = Number(key.split("-")[1]);
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" } },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => makeIssue(key, idx * 250, `Approver ${idx}`),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        await tick();
        if (u.includes("/versions")) {
          versionsCalls++;
          return { ok: true, status: 200, json: async () => ({ results: versions }) };
        }
        if (u.includes("body-format=view")) {
          viewCalls++;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              body: {
                view: {
                  value: '<a data-account-id="acc-cfo">@Priya Raman</a>',
                },
              },
            }),
          };
        }
        if (u.includes("version=")) {
          olderCalls++;
          const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 1);
          return { ok: true, status: 200, json: async () => makeMentionPolicyPage(ver) };
        }
        currentCalls++;
        return { ok: true, status: 200, json: async () => makeMentionPolicyPage(20) };
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const inspection = await hydratePolicyPage("77", client, cache);
    expect(inspection.hasPolicyTable).toBe(true);
    expect(inspection.capabilityGrants).toEqual({ "D+:cfo-override": ["Priya Raman"] });

    const results = await mapWithConcurrency(keys, 4, (k) => hydrate(k, client, cache));
    expect(currentCalls).toBe(1);
    expect(versionsCalls).toBe(1);
    expect(olderCalls).toBe(19);
    expect(viewCalls).toBe(1);
    expect(currentCalls + versionsCalls + olderCalls + viewCalls).toBe(22);
    expect(results).toHaveLength(8);
    for (const h of results) {
      expect("request" in h).toBe(true);
      if ("request" in h) {
        expect(h.policy.capabilityGrants["D+:cfo-override"]).toEqual(["Priya Raman"]);
      }
    }
  });

  it("Scenario 4: 8-issue cold-cache triage on a valid 20-version policy passing on current version makes 2 Confluence calls (0 older versions)", async () => {
    const keys = Array.from({ length: 8 }, (_, i) => `FIN-${i + 1}`);
    const versions = Array.from({ length: 20 }, (_, i) => ({ number: 20 - i }));
    let currentCalls = 0;
    let versionsCalls = 0;
    let olderCalls = 0;
    let viewCalls = 0;

    const client = {
      requestJira: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        const key = u.match(/\/issue\/(FIN-\d+)/)?.[1] ?? "FIN-1";
        const idx = Number(key.split("-")[1]);
        if (u.includes("remotelink")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { object: { url: "https://site.test/wiki/spaces/SGP/pages/77/Policy" } },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => makeIssue(key, idx * 100, `Approver ${idx}`),
        };
      },
      requestConfluence: async (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        await tick();
        if (u.includes("/versions")) {
          versionsCalls++;
          return { ok: true, status: 200, json: async () => ({ results: versions }) };
        }
        if (u.includes("body-format=view")) {
          viewCalls++;
          return { ok: true, status: 200, json: async () => ({ body: { view: { value: "" } } }) };
        }
        if (u.includes("version=")) {
          olderCalls++;
          const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 1);
          return { ok: true, status: 200, json: async () => makePolicyPage("77", ver) };
        }
        currentCalls++;
        return { ok: true, status: 200, json: async () => makePolicyPage("77", 20) };
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const cache: PolicyCache = new Map();
    const results = await mapWithConcurrency(keys, 4, (k) => hydrate(k, client, cache));
    expect(currentCalls).toBe(1);
    expect(versionsCalls).toBe(1);
    expect(olderCalls).toBe(0);
    expect(viewCalls).toBe(0);
    expect(results.every((h) => "request" in h && h.policy.versions.length === 20)).toBe(true);
  });
});

describe("lazy history fetch and single-pass ADF parsing (V = 20 versions)", () => {
  const V = 20;
  const cellsRow = (cells: string[]) => ({
    type: "tableRow",
    content: cells.map((t) => ({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
    })),
  });
  const versionCreatedAt = (v: number) => `2026-12-${String(v).padStart(2, "0")}T00:00:00.000Z`;
  const versionsPayload = () => ({
    results: Array.from({ length: V }, (_, idx) => {
      const n = V - idx;
      return { number: n, createdAt: versionCreatedAt(n) };
    }),
  });
  const nonPolicyPage = (id: string, version: number): ConfluencePage => ({
    id,
    title: `Runbook ${id}`,
    version: { number: version, createdAt: versionCreatedAt(version) },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Notes without a Clause table." }],
            },
          ],
        }),
      },
    },
    _links: { webui: `/spaces/SGP/pages/${id}/Runbook`, base: "https://site.test/wiki" },
  });
  const policyPage = (
    id: string,
    version: number,
    rows: string[][],
    extraNote?: string,
  ): ConfluencePage => ({
    id,
    title: `Policy ${id}`,
    version: { number: version, createdAt: versionCreatedAt(version) },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [
            ...(extraNote
              ? [{ type: "paragraph", content: [{ type: "text", text: extraNote }] }]
              : []),
            {
              type: "table",
              content: [
                cellsRow(["Clause", "Field", "Operator", "Value", "Escalation", "Section"]),
                ...rows.map(cellsRow),
              ],
            },
          ],
        }),
      },
    },
    _links: { webui: `/spaces/SGP/pages/${id}/Policy`, base: "https://site.test/wiki" },
  });

  const makeIssue = (opts: {
    descriptionText: string;
    approvedAt?: string;
    extraFields?: Record<string, unknown>;
    names?: Record<string, string>;
  }): JiraIssue => ({
    key: "FIN-408",
    names: opts.names,
    fields: {
      summary: "Wire release",
      labels: [],
      reporter: { accountId: "acc-requester", displayName: "Dana Whitfield" },
      description: {
        type: "doc",
        content: opts.descriptionText.split("\n").map((line) => ({
          type: "paragraph",
          content: [{ type: "text", text: line }],
        })),
      },
      comment: {
        total: opts.approvedAt ? 1 : 0,
        comments: opts.approvedAt
          ? [
              {
                id: "c-1",
                author: { accountId: "acc-approver", displayName: "Kofi Mensah" },
                created: opts.approvedAt,
                body: {
                  type: "doc",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Approved" }] }],
                },
              },
            ]
          : [],
      },
      ...opts.extraFields,
    },
  });

  const linkFor = (id: string) => ({
    application: { type: "com.atlassian.confluence" },
    object: { url: `https://site.test/wiki/spaces/SGP/pages/${id}/Page-${id}` },
  });

  const makeCountingClient = (opts: {
    jiraIssue: JiraIssue;
    links: unknown[];
    pagesById: Record<string, (version: number | null) => ConfluencePage>;
  }) => {
    const jiraUrls: string[] = [];
    const confluenceUrls: string[] = [];
    const mockClient = {
      requestJira: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        jiraUrls.push(u);
        if (u.includes("remotelink")) return ok(opts.links);
        return ok(opts.jiraIssue);
      },
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        confluenceUrls.push(u);
        const pageMatch = u.match(/\/pages\/(\d+)/);
        const pageId = pageMatch?.[1] ?? "";
        if (u.includes("/versions")) return ok(versionsPayload());
        const verMatch = u.match(/[?&]version=(\d+)/);
        const ver = verMatch ? Number(verMatch[1]) : null;
        return ok(opts.pagesById[pageId](ver));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;
    return { mockClient, jiraUrls, confluenceUrls };
  };

  const baseClauses = [["C-1", "amount_usd", "<=", "15000000", "-", "sec-1"]];

  it("2 non-policy links before 1 valid 20-version policy link (clean current approval) issues 4 Confluence calls", async () => {
    const jiraIssue = makeIssue({
      descriptionText: "amount_usd: 12000000",
      approvedAt: "2026-12-20T12:00:00Z",
    });
    const { mockClient, confluenceUrls } = makeCountingClient({
      jiraIssue,
      links: [linkFor("101"), linkFor("102"), linkFor("200")],
      pagesById: {
        "101": (v) => nonPolicyPage("101", v ?? V),
        "102": (v) => nonPolicyPage("102", v ?? V),
        "200": (v) => policyPage("200", v ?? V, baseClauses),
      },
    });

    const h = await hydrate("FIN-408", mockClient);
    expect(confluenceUrls).toHaveLength(4);
    expect("request" in h).toBe(true);
    if (!("request" in h)) return;
    expect(h.policy.pageId).toBe("200");
    const report = await verify(h.request, h.policy);
    expect(report.verdict).toBe("verified");
  });

  it("3 non-policy links issues 3 Confluence calls and returns NO_CLAUSE_TABLE", async () => {
    const jiraIssue = makeIssue({
      descriptionText: "amount_usd: 12000000",
      approvedAt: "2026-12-20T12:00:00Z",
    });
    const { mockClient, confluenceUrls } = makeCountingClient({
      jiraIssue,
      links: [linkFor("101"), linkFor("102"), linkFor("103")],
      pagesById: {
        "101": (v) => nonPolicyPage("101", v ?? V),
        "102": (v) => nonPolicyPage("102", v ?? V),
        "103": (v) => nonPolicyPage("103", v ?? V),
      },
    });

    const h = await hydrate("FIN-408", mockClient);
    expect(confluenceUrls).toHaveLength(3);
    expect("fallbackReason" in h && h.fallbackReason).toBe(NO_CLAUSE_TABLE);
  });

  it("clean current-version verified issue on a 20-version policy issues 2 Confluence calls and parses current ADF once", async () => {
    const jiraIssue = makeIssue({
      descriptionText: "amount_usd: 12000000",
      approvedAt: "2026-12-20T12:00:00Z",
    });
    const currentPage = policyPage("200", V, baseClauses);
    const currentBodyStr = currentPage.body?.atlas_doc_format?.value as string;
    const { mockClient, confluenceUrls } = makeCountingClient({
      jiraIssue,
      links: [linkFor("200")],
      pagesById: {
        "200": (v) => (v === null ? currentPage : policyPage("200", v, baseClauses)),
      },
    });

    const parseSpy = vi.spyOn(JSON, "parse");
    try {
      const h = await hydrate("FIN-408", mockClient);
      const currentBodyParses = parseSpy.mock.calls.filter(([arg]) => arg === currentBodyStr);
      expect(confluenceUrls).toHaveLength(2);
      expect(currentBodyParses).toHaveLength(1);
      expect("request" in h).toBe(true);
      if (!("request" in h)) return;
      expect(h.policy.versions).toHaveLength(V);
      const report = await verify(h.request, h.policy);
      expect(report.verdict).toBe("verified");
      expect(report.stalenessProof.approvedVersion).toBe(V);
      expect(report.stalenessProof.currentVersion).toBe(V);
      expect(report.stalenessProof.stale).toBe(false);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it("stale approval on v12 with clean payload and no citations issues 3 Confluence calls (current, /versions, v12) and matches full-history Adapton early-cutoff", async () => {
    const jiraIssue = makeIssue({
      descriptionText: "amount_usd: 12000000",
      approvedAt: "2026-12-12T12:00:00Z", // maps to v12
    });
    // Case A: cosmetic edit only between v12 and v20 -> Adapton early-cutoff -> verified
    const allPagesCosmetic = Array.from({ length: V }, (_, idx) =>
      policyPage("200", idx + 1, baseClauses, `Revision prose ${idx + 1}`),
    );
    const { mockClient: cosmeticClient, confluenceUrls: cosmeticUrls } = makeCountingClient({
      jiraIssue,
      links: [linkFor("200")],
      pagesById: {
        "200": (v) => allPagesCosmetic[(v ?? V) - 1],
      },
    });

    const lazyCosmetic = await hydrate("FIN-408", cosmeticClient);
    expect(cosmeticUrls).toHaveLength(3);
    expect(cosmeticUrls.some((u) => u.includes("version=12"))).toBe(true);
    expect("request" in lazyCosmetic).toBe(true);
    if (!("request" in lazyCosmetic)) return;

    const eagerCosmetic = assemble(jiraIssue, allPagesCosmetic);
    expect("request" in eagerCosmetic).toBe(true);
    if (!("request" in eagerCosmetic)) return;

    const lazyCosmeticReport = await verify(lazyCosmetic.request, lazyCosmetic.policy);
    const eagerCosmeticReport = await verify(eagerCosmetic.request, eagerCosmetic.policy);
    expect({ ...lazyCosmeticReport, latencyMs: 0 }).toEqual({
      ...eagerCosmeticReport,
      latencyMs: 0,
    });
    expect(lazyCosmeticReport.verdict).toBe("verified");
    expect(lazyCosmeticReport.stalenessProof.approvedVersion).toBe(12);
    expect(lazyCosmeticReport.stalenessProof.earlyCutoff).toBe(true);
    expect(lazyCosmeticReport.stalenessProof.stale).toBe(false);

    // Case B: semantic clause change after v12 -> stale
    const allPagesSemantic = Array.from({ length: V }, (_, idx) => {
      const ver = idx + 1;
      const rows =
        ver <= 12 ? [["C-1", "amount_usd", "<=", "20000000", "-", "sec-1"]] : baseClauses;
      return policyPage("200", ver, rows);
    });
    const { mockClient: semanticClient, confluenceUrls: semanticUrls } = makeCountingClient({
      jiraIssue,
      links: [linkFor("200")],
      pagesById: {
        "200": (v) => allPagesSemantic[(v ?? V) - 1],
      },
    });

    const lazySemantic = await hydrate("FIN-408", semanticClient);
    expect(semanticUrls).toHaveLength(3);
    expect("request" in lazySemantic).toBe(true);
    if (!("request" in lazySemantic)) return;

    const eagerSemantic = assemble(jiraIssue, allPagesSemantic);
    expect("request" in eagerSemantic).toBe(true);
    if (!("request" in eagerSemantic)) return;

    const lazySemanticReport = await verify(lazySemantic.request, lazySemantic.policy);
    const eagerSemanticReport = await verify(eagerSemantic.request, eagerSemantic.policy);
    expect({ ...lazySemanticReport, latencyMs: 0 }).toEqual({
      ...eagerSemanticReport,
      latencyMs: 0,
    });
    expect(lazySemanticReport.verdict).toBe("stale");
    expect(lazySemanticReport.stalenessProof.stale).toBe(true);
    expect(lazySemanticReport.stalenessProof.earlyCutoff).toBe(false);
  });

  it("Honeywords regression: citing a retired clause or failing an unendorsed clause fetches older versions and trips honeyReport.tripped", async () => {
    const allPages = Array.from({ length: V }, (_, idx) => {
      const ver = idx + 1;
      // v1..v10 had retired clause C-LEGACY allowing up to 25M; v11..v20 replaced it with C-1 <= 15M.
      const rows =
        ver <= 10 ? [["C-LEGACY", "amount_usd", "<=", "25000000", "-", "sec-legacy"]] : baseClauses;
      return policyPage("200", ver, rows);
    });

    // Subcase 1: issue cites retired clause C-LEGACY
    const citedIssue = makeIssue({
      descriptionText: "amount_usd: 12000000\nCites: C-LEGACY",
      approvedAt: "2026-12-20T12:00:00Z",
    });
    const { mockClient: citedClient, confluenceUrls: citedUrls } = makeCountingClient({
      jiraIssue: citedIssue,
      links: [linkFor("200")],
      pagesById: { "200": (v) => allPages[(v ?? V) - 1] },
    });
    const hCited = await hydrate("FIN-408", citedClient);
    expect(citedUrls).toHaveLength(V + 1); // current + /versions + 19 older versions
    expect("request" in hCited).toBe(true);
    if (!("request" in hCited)) return;
    const eagerCited = assemble(citedIssue, allPages);
    expect("request" in eagerCited).toBe(true);
    if (!("request" in eagerCited)) return;
    const citedReport = await verify(hCited.request, hCited.policy);
    const eagerCitedReport = await verify(eagerCited.request, eagerCited.policy);
    expect({ ...citedReport, latencyMs: 0 }).toEqual({ ...eagerCitedReport, latencyMs: 0 });
    expect(citedReport.verdict).toBe("blocked");
    expect(citedReport.honeyReport.tripped).toBe(true);
    expect(citedReport.honeyReport.retiredClauseIds).toContain("C-LEGACY");

    // Subcase 2: issue violates current C-1 (amount_usd: 20M > 15M) without citation, matching retired C-LEGACY (<= 25M)
    const violatedIssue = makeIssue({
      descriptionText: "amount_usd: 20000000",
      approvedAt: "2026-12-20T12:00:00Z",
    });
    const { mockClient: violatedClient, confluenceUrls: violatedUrls } = makeCountingClient({
      jiraIssue: violatedIssue,
      links: [linkFor("200")],
      pagesById: { "200": (v) => allPages[(v ?? V) - 1] },
    });
    const hViolated = await hydrate("FIN-408", violatedClient);
    expect(violatedUrls).toHaveLength(V + 1);
    expect("request" in hViolated).toBe(true);
    if (!("request" in hViolated)) return;
    const eagerViolated = assemble(violatedIssue, allPages);
    expect("request" in eagerViolated).toBe(true);
    if (!("request" in eagerViolated)) return;
    const violatedReport = await verify(hViolated.request, hViolated.policy);
    const eagerViolatedReport = await verify(eagerViolated.request, eagerViolated.policy);
    expect({ ...violatedReport, latencyMs: 0 }).toEqual({ ...eagerViolatedReport, latencyMs: 0 });
    expect(violatedReport.verdict).toBe("blocked");
    expect(violatedReport.honeyReport.tripped).toBe(true);
    expect(violatedReport.honeyReport.retiredClauseIds).toContain("C-LEGACY");
  });

  it("excludes heavy unused Jira navigable fields while parseNativeFields still extracts customfield_* and the 5 standard fields", async () => {
    const jiraIssue = makeIssue({
      descriptionText: "note: native fields test",
      approvedAt: "2026-12-20T12:00:00Z",
      names: { customfield_10050: "Amount USD" },
      extraFields: {
        customfield_10050: 12_000_000,
        priority: { name: "High" },
        issuetype: { name: "Task" },
        status: { name: "In Review" },
        duedate: "2026-12-31",
        components: [{ name: "Treasury" }],
      },
    });
    const { mockClient, jiraUrls } = makeCountingClient({
      jiraIssue,
      links: [linkFor("200")],
      pagesById: {
        "200": (v) => policyPage("200", v ?? V, baseClauses),
      },
    });

    const h = await hydrate("FIN-408", mockClient);
    expect("request" in h).toBe(true);

    const issueUrl = jiraUrls.find((u) => u.includes("/rest/api/3/issue/FIN-408?"));
    expect(issueUrl).toBeDefined();
    expect(issueUrl).toContain("*navigable");
    expect(issueUrl).toContain("expand=names,changelog");
    for (const excluded of [
      "-attachment",
      "-issuelinks",
      "-subtasks",
      "-worklog",
      "-watches",
      "-votes",
      "-timetracking",
      "-aggregateprogress",
      "-progress",
      "-environment",
    ]) {
      expect(issueUrl).toContain(excluded);
    }

    const native = parseNativeFields(
      jiraIssue,
      new Set(["priority", "issue_type", "status", "due_date", "components"]),
    );
    expect(native).toEqual({
      amount_usd: 12_000_000,
      priority: "High",
      issue_type: "Task",
      status: "In Review",
      due_date: "2026-12-31",
      components: "Treasury",
    });
  });
});

describe("shared Confluence fetch and capability helpers (fail-closed vs degraded inspection)", () => {
  const cell = (text: string) => ({
    type: "tableCell",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });
  const makePolicyWithEscalations = (version: number): ConfluencePage => ({
    id: "77",
    title: "Treasury Policy",
    version: { number: version, createdAt: `2026-12-0${version}T00:00:00Z` },
    body: {
      atlas_doc_format: {
        value: JSON.stringify({
          type: "doc",
          content: [
            {
              type: "table",
              content: [
                {
                  type: "tableRow",
                  content: ["Clause", "Field", "Operator", "Value", "Escalation", "Section"].map(
                    cell,
                  ),
                },
                {
                  type: "tableRow",
                  content: ["C-1", "amount_usd", "<=", "100", "cfo-override", "sec-1"].map(cell),
                },
                {
                  type: "tableRow",
                  content: ["C-2", "amount_usd", "<=", "500", "missing-override", "sec-2"].map(
                    cell,
                  ),
                },
                {
                  type: "tableRow",
                  content: ["C-3", "amount_usd", "<=", "900", "missing-override", "sec-3"].map(
                    cell,
                  ),
                },
              ],
            },
            {
              type: "table",
              content: [
                { type: "tableRow", content: ["Capability", "Holders"].map(cell) },
                {
                  type: "tableRow",
                  content: [
                    cell("D+:cfo-override"),
                    {
                      type: "tableCell",
                      content: [
                        {
                          type: "paragraph",
                          content: [
                            { type: "mention", attrs: { id: "acc-cfo", text: "@Halvard" } },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
    },
    _links: { webui: "/spaces/SGP/pages/77/Policy", base: "https://site.test/wiki" },
  });

  it("hydrate fails closed when /versions returns HTTP 500 in single-issue mode", async () => {
    const c = {
      requestJira: (r: unknown) =>
        String((r as { value?: string }).value ?? r).includes("remotelink")
          ? ok(remotelinks)
          : ok(issue),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
        }
        return ok(makePolicyWithEscalations(2));
      },
    } as unknown as NonNullable<Parameters<typeof hydrate>[1]>;

    const h = await hydrate("SUP-1", c);
    expect("request" in h).toBe(false);
    expect(h).toMatchObject({
      fallbackKind: "transient_error",
      fallbackReason: "Confluence versions returned HTTP 500",
    });
  });

  it("hydratePolicyPage degrades on /versions HTTP 500 without caching, rethrows NeedsAuthenticationError, and derives unfiltered grants + orphaned escalations", async () => {
    const cache500: PolicyCache = new Map();
    const client500 = {
      requestJira: () => ok({}),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
        }
        return ok(makePolicyWithEscalations(2));
      },
    } as unknown as NonNullable<Parameters<typeof hydratePolicyPage>[1]>;

    const degraded = await hydratePolicyPage("77", client500, cache500);
    expect(degraded.hasPolicyTable).toBe(true);
    expect(degraded.previousVersion).toBeUndefined();
    expect(degraded.capabilityGrants).toEqual({ "D+:cfo-override": ["Halvard"] });
    expect(degraded.orphanedEscalations).toEqual(["missing-override"]);
    await expect(cache500.get("77")?.versions).rejects.toThrow("HTTP 500");

    const authClient = {
      requestJira: () => ok({}),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return Promise.reject(
            new NeedsAuthenticationError("Authentication Required", "confluence"),
          );
        }
        return ok(makePolicyWithEscalations(2));
      },
    } as unknown as NonNullable<Parameters<typeof hydratePolicyPage>[1]>;

    await expect(hydratePolicyPage("77", authClient)).rejects.toBeInstanceOf(
      NeedsAuthenticationError,
    );
  });

  it("hydratePolicyPage skips purged 404 historical versions while still caching complete history", async () => {
    const cache404: PolicyCache = new Map();
    const client404 = {
      requestJira: () => ok({}),
      requestConfluence: (r: unknown) => {
        const u = String((r as { value?: string }).value ?? r);
        if (u.includes("/versions")) {
          return ok({ results: [{ number: 3 }, { number: 2 }, { number: 1 }] });
        }
        if (u.includes("version=2")) {
          return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
        }
        const ver = Number(u.match(/version=(\d+)/)?.[1] ?? 3);
        return ok(makePolicyWithEscalations(ver));
      },
    } as unknown as NonNullable<Parameters<typeof hydratePolicyPage>[1]>;

    const inspected = await hydratePolicyPage("77", client404, cache404);
    expect(inspected.hasPolicyTable).toBe(true);
    expect(cache404.has("77")).toBe(true);
    const entry = cache404.get("77");
    const stage1 = await entry?.stage1;
    expect(stage1?.current.version.number).toBe(3);
    expect((await entry?.versionPages.get(1))?.version.number).toBe(1);
    expect(await entry?.versionPages.get(2)).toBeNull();
  });
});
