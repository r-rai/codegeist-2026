import { NeedsAuthenticationError } from "@forge/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Hydrated, PolicyInspection } from "../../src/adapter/hydrate";

const mockRequestJira = vi.fn();

vi.mock("@forge/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@forge/api")>();
  return {
    ...actual,
    default: {
      asUser: () => ({
        requestJira: mockRequestJira,
        requestConfluence: vi.fn(),
      }),
      asApp: () => ({
        requestJira: vi.fn(),
        requestConfluence: vi.fn(),
      }),
    },
  };
});

vi.mock("../../src/adapter/hydrate", () => ({
  hydrate: vi.fn(),
  hydratePolicyPage: vi.fn(),
  HYDRATE_DEADLINE_MS: 10_000,
}));

vi.mock("../../src/store", () => ({
  clearPolicyLink: vi.fn().mockResolvedValue(undefined),
  loadAuditReceipt: vi.fn().mockResolvedValue(null),
  recordPolicyLink: vi.fn().mockResolvedValue(undefined),
  recordPolicyLinks: vi.fn().mockResolvedValue(undefined),
  saveAuditReceipt: vi.fn().mockResolvedValue(undefined),
  searchLinkedIssuesForPolicy: vi.fn(),
}));

import { hydrate, hydratePolicyPage } from "../../src/adapter/hydrate";
import { auditPolicyImpactAction, handler, postAuditStampAction } from "../../src/index";
import { auditPolicyBlastRadius, CONSENT_PROMPT, verifyLiveOrRecorded } from "../../src/service";
import { searchLinkedIssuesForPolicy } from "../../src/store";

const mockedHydrate = vi.mocked(hydrate);
const mockedHydratePolicyPage = vi.mocked(hydratePolicyPage);
const mockedSearchLinked = vi.mocked(searchLinkedIssuesForPolicy);

function makeInspection(overrides: Partial<PolicyInspection> = {}): PolicyInspection {
  return {
    pageId: "77",
    title: "Treasury Wire Approval Policy",
    spaceKey: "FIN",
    pageUrl: "https://site.test/wiki/spaces/FIN/pages/77/Policy",
    version: 3,
    previousVersion: 2,
    currentDigest: "abcdef1234567890",
    previousDigest: "0987654321fedcba",
    earlyCutoff: false,
    semanticChanged: true,
    clauses: [
      {
        id: "T-4.2",
        field: "amount_usd",
        op: "<=",
        value: 500_000,
        anchor: "sec-4",
        text: "Wire amount must not exceed 500,000 USD without CFO endorsement",
        escalation: "CFO",
      },
    ],
    shadowedClauseIds: [],
    orphanedEscalations: [],
    retiredClauseIds: [],
    capabilityGrants: { "D+:CFO": ["Amina Patel"] },
    hasPolicyTable: true,
    ...overrides,
  };
}

function makeLiveHydrated(key: string, pageId: string, amountUsd: number): Hydrated {
  return {
    request: {
      key,
      title: `Wire request ${key}`,
      product: "jira",
      requester: { displayName: "Amina Patel", team: "Treasury" },
      payload: { amount_usd: amountUsd },
      citedClauseIds: [],
      labels: { secrecy: [], integrity: [] },
      destination: { secrecy: [], integrity: [] },
      approvals: [],
    },
    policy: {
      pageId,
      title: "Treasury Wire Approval Policy",
      spaceKey: "FIN",
      versions: [
        {
          version: 3,
          publishedAt: "2026-12-01T00:00:00Z",
          clauses: [
            {
              id: "T-4.2",
              field: "amount_usd",
              op: "<=",
              value: 500_000,
              anchor: "sec-4",
              text: "Wire amount must not exceed 500,000 USD without CFO endorsement",
              escalation: "CFO",
            },
          ],
        },
      ],
      capabilityGrants: {
        "D+:CFO": ["Amina Patel"],
      },
    },
    policyPageUrl: `https://site.test/wiki/spaces/FIN/pages/${pageId}/Policy`,
  };
}

beforeEach(() => {
  mockedHydrate.mockReset();
  mockedHydratePolicyPage.mockReset();
  mockedSearchLinked.mockReset();
  mockRequestJira.mockReset();
});

describe("auditPolicyBlastRadius and shared consent prompt", () => {
  it("stops early when hasPolicyTable is false without querying linked issues", async () => {
    const emptyInspection = makeInspection({ hasPolicyTable: false, clauses: [] });
    mockedHydratePolicyPage.mockResolvedValueOnce(emptyInspection);

    const res = await auditPolicyBlastRadius("77");
    expect(res).toEqual({ inspection: emptyInspection, liveReports: [], totalLinkedCount: 0 });
    expect(mockedSearchLinked).not.toHaveBeenCalled();
    expect(mockedHydrate).not.toHaveBeenCalled();
  });

  it("filters out fallback and mismatched-page issues in auditPolicyBlastRadius, inspectPolicyPage, and auditPolicyImpactAction", async () => {
    const inspection = makeInspection();
    const setupMocks = () => {
      mockedHydratePolicyPage.mockResolvedValueOnce(inspection);
      mockedSearchLinked.mockResolvedValueOnce({ keys: ["FIN-10", "FIN-11", "FIN-12"], total: 5 });
      mockedHydrate.mockImplementation(async (key: string) => {
        if (key === "FIN-10") return makeLiveHydrated("FIN-10", "77", 750_000);
        if (key === "FIN-11") return makeLiveHydrated("FIN-11", "99", 750_000); // re-linked to another policy
        return { fallbackReason: "no linked policy", labels: [] }; // fallbackUsed: true
      });
    };

    setupMocks();
    const direct = await auditPolicyBlastRadius("77");
    expect(mockedSearchLinked).toHaveBeenCalledWith("77", expect.anything(), 8);
    expect(direct.liveReports.map((r) => r.report.key)).toEqual(["FIN-10"]);
    expect(direct.totalLinkedCount).toBe(5);

    setupMocks();
    const bylineRes = (await handler(
      {
        call: { functionKey: "inspectPolicyPage", payload: {} },
        context: { extension: { content: { id: "77" } } },
      } as never,
      {} as never,
    )) as {
      inspection: PolicyInspection;
      affectedIssues: { key: string; verdict: string }[];
      totalLinkedCount?: number;
    };
    expect(bylineRes.inspection.pageId).toBe("77");
    expect(bylineRes.affectedIssues.map((i) => i.key)).toEqual(["FIN-10"]);
    expect(bylineRes.totalLinkedCount).toBe(5);

    setupMocks();
    const rovoRes = (await auditPolicyImpactAction({ target: "77" })) as {
      summary: string;
      totalLinkedCount?: number;
      affectedIssues?: { key: string; verdict: string }[];
    };
    expect(rovoRes.affectedIssues?.map((i) => i.key)).toEqual(["FIN-10"]);
    expect(rovoRes.totalLinkedCount).toBe(5);
    expect(rovoRes.summary).toContain("FIN-10");
    expect(rovoRes.summary).toContain("showing 1 of 5");
    expect(rovoRes.summary).not.toContain("FIN-11");
    expect(rovoRes.summary).not.toContain("FIN-12");
  });

  it("preserves trailing-period distinction for CONSENT_PROMPT between service fallback and Rovo catch blocks", async () => {
    mockedHydrate.mockRejectedValueOnce(new NeedsAuthenticationError("Auth required", "jira"));
    const recorded = await verifyLiveOrRecorded("FIN-10", true);
    expect(recorded.fallbackReason).toBe(CONSENT_PROMPT);
    expect(recorded.fallbackReason?.endsWith(".")).toBe(false);

    mockRequestJira.mockRejectedValueOnce(new NeedsAuthenticationError("Auth required", "jira"));
    const projectRes = await auditPolicyImpactAction({ target: "FIN" });
    expect(projectRes.summary).toBe(`${CONSENT_PROMPT}.`);

    mockedHydratePolicyPage.mockRejectedValueOnce(
      new NeedsAuthenticationError("Auth required", "confluence"),
    );
    const policyRes = await auditPolicyImpactAction({ target: "77" });
    expect(policyRes.summary).toBe(`${CONSENT_PROMPT}.`);

    mockedHydrate.mockResolvedValueOnce(makeLiveHydrated("FIN-10", "77", 100_000));
    mockRequestJira.mockRejectedValueOnce(new NeedsAuthenticationError("Auth required", "jira"));
    const stampRes = await postAuditStampAction({ issueKey: "FIN-10" });
    expect(stampRes).toEqual({ ok: false, summary: `${CONSENT_PROMPT}.` });
  });
});
