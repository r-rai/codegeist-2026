import api, { NeedsAuthenticationError, route } from "@forge/api";
import { makeResolver } from "@forge/resolver";
import { HYDRATE_DEADLINE_MS, hydrate, hydratePolicyPage } from "./adapter/hydrate";
import {
  type ConfluencePage,
  isConfluenceUrl,
  type JiraIssue,
  pageAdf,
  pageIdFromUrl,
  parseClauses,
} from "./adapter/parse";
import type { Verdict } from "./engine/contracts";
import { verify } from "./engine/index";
import {
  buildSamplePolicyTablesAdf,
  buildSamplePolicyVersionsAdf,
  descriptionWithSampleFields,
  normalizeSamplePreset,
  samplePolicyPageTitle,
} from "./sample-policy";
import {
  ISSUE_KEY_RE,
  mapWithConcurrency,
  PAGE_ID_RE,
  postAuditComment,
  verifyLiveOrRecorded,
  withDeadline,
} from "./service";
import { recordPolicyLink, searchLinkedIssuesForPolicy } from "./store";

export {
  auditPolicyImpactAction,
  postAuditStampAction,
  simulateWhatIfAction,
  verifyApprovalAction,
} from "./rovo";

const LOZENGE_APPEARANCE: Record<
  Verdict,
  { label: string; type: "success" | "removed" | "moved" | "default" }
> = {
  verified: { label: "Verified", type: "success" },
  blocked: { label: "Blocked", type: "removed" },
  stale: { label: "Stale", type: "moved" },
  unverified: { label: "Unverified", type: "default" },
};

function contextIssueKey(req: { context?: { extension?: unknown } }): string | undefined {
  const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
  const key = ext.issue?.key?.trim().toUpperCase();
  return key && ISSUE_KEY_RE.test(key) ? key : undefined;
}

function contextPageId(req: { context?: { extension?: unknown } }): string | undefined {
  const ext = (req.context?.extension ?? {}) as { content?: { id?: string } };
  const id = ext.content?.id?.trim();
  return id && PAGE_ID_RE.test(id) ? id : undefined;
}

/** `jira:workflowValidator` handler: enforces SignetGate deterministically before Jira status transitions. */
export async function workflowValidatorHandler(payload: { issue?: { key?: string } }): Promise<{
  result: boolean;
  errorMessage?: string;
}> {
  const rawKey = payload?.issue?.key?.trim().toUpperCase();
  const issueKey = rawKey && ISSUE_KEY_RE.test(rawKey) ? rawKey : undefined;
  if (!issueKey) {
    return { result: false, errorMessage: "SignetGate: missing or invalid Jira issue key." };
  }
  try {
    let h: Awaited<ReturnType<typeof hydrate>>;
    try {
      h = await withDeadline(8000, "workflow validation", () => hydrate(issueKey, api.asUser()));
    } catch (e) {
      if (!(e instanceof NeedsAuthenticationError)) throw e;
      h = await withDeadline(8000, "workflow validation", () => hydrate(issueKey, api.asApp()));
    }
    if (!("request" in h)) {
      return {
        result: false,
        errorMessage: `SignetGate Policy Gate: ${h.fallbackReason ?? "no linked Confluence policy"}.`,
      };
    }
    const report = await verify(h.request, h.policy);
    if (report.verdict === "verified") {
      return { result: true };
    }
    const unendorsed = report.policyDiffProof.witnesses.filter((w) => !w.endorsed);
    const missingCaps = [
      ...report.difcProof.missingPlus.map((t) => `D+:${t}`),
      ...report.difcProof.missingMinus.map((t) => `D-:${t}`),
    ];
    const reason =
      report.verdict === "unverified"
        ? "independent approval required"
        : unendorsed.length > 0
          ? unendorsed.map((w) => w.clauseId).join(", ")
          : report.honeyReport.tripped
            ? `retired rule ${report.honeyReport.retiredClauseIds.join(", ")}`
            : !report.difcProof.ok && missingCaps.length > 0
              ? `missing capability ${missingCaps.join(", ")}`
              : report.quorumProof && !report.quorumProof.ok
                ? `quorum ${report.quorumProof.satisfied}/${report.quorumProof.required}`
                : report.stalenessProof.stale
                  ? "policy changed after sign-off"
                  : "independent approval required";
    return {
      result: false,
      errorMessage: `SignetGate Policy Gate (${report.verdict.toUpperCase()}): ${reason}.`,
    };
  } catch (e) {
    return {
      result: false,
      errorMessage: `SignetGate Policy Gate unavailable: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/** `jira:issueContext` dynamicProperties handler: always-visible lozenge in Jira Details pane. */
export async function contextStatusHandler(payload: unknown) {
  const rec = (payload ?? {}) as {
    extension?: { issue?: { key?: string } };
    issue?: { key?: string };
  };
  const rawKey = (rec.extension?.issue?.key ?? rec.issue?.key)?.trim().toUpperCase();
  const issueKey = rawKey && ISSUE_KEY_RE.test(rawKey) ? rawKey : undefined;
  if (!issueKey) {
    return { status: { type: "lozenge", value: { label: "Check", type: "default" } } };
  }
  try {
    const h = await withDeadline(4500, "lozenge check", () => hydrate(issueKey));
    if (!("request" in h)) {
      return { status: { type: "lozenge", value: { label: "Setup", type: "default" } } };
    }
    const report = await verify(h.request, h.policy);
    await recordPolicyLink(h.policy.pageId, h.request.key);
    const meta = LOZENGE_APPEARANCE[report.verdict];
    return { status: { type: "lozenge", value: { label: meta.label, type: meta.type } } };
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) {
      return { status: { type: "lozenge", value: { label: "Allow access", type: "inprogress" } } };
    }
    return { status: { type: "lozenge", value: { label: "Unavailable", type: "default" } } };
  }
}

export const handler = makeResolver({
  verifyIssue: async (req) => {
    // Host-verified extension context is authoritative; never accept client-supplied issueKey overrides.
    const key = contextIssueKey(req);
    // NeedsAuthenticationError is rethrown so the Forge host can show its consent prompt.
    return verifyLiveOrRecorded(key);
  },

  /** 20-second fresh-site launchpad: creates a Confluence sample policy page (1- or 2-version preset) and links it to the current Jira issue. */
  createAndLinkSamplePolicy: async (req) => {
    const issueKey = contextIssueKey(req);
    if (!issueKey) throw new Error("No Jira issue key in context");
    const preset = normalizeSamplePreset((req.payload as { preset?: unknown } | undefined)?.preset);
    const versions = buildSamplePolicyVersionsAdf(preset);

    const projectKey = issueKey.split("-")[0];
    const client = api.asUser();
    const [matchedRes, listRes] = await Promise.all([
      client
        .requestConfluence(route`/wiki/api/v2/spaces?keys=${projectKey}&status=current&limit=5`)
        .catch((e) => {
          if (e instanceof NeedsAuthenticationError) throw e;
          return null;
        }),
      client.requestConfluence(route`/wiki/api/v2/spaces?type=global&limit=10&status=current`),
    ]);

    type SpaceSummary = { id: string; key: string; name?: string; type?: string };
    const matchedSpaces = matchedRes?.ok
      ? (((await matchedRes.json()) as { results?: SpaceSummary[] }).results ?? [])
      : [];
    const listedSpaces = listRes.ok
      ? (((await listRes.json()) as { results?: SpaceSummary[] }).results ?? [])
      : [];

    if (!matchedRes?.ok && !listRes.ok) {
      throw new Error(`Could not list Confluence spaces (HTTP ${listRes.status})`);
    }

    const seenSpaceIds = new Set<string>();
    const candidateSpaces: SpaceSummary[] = [];
    const pushSpace = (sp: SpaceSummary) => {
      if (
        sp.id &&
        sp.key &&
        !sp.key.startsWith("~") &&
        sp.type !== "personal" &&
        !seenSpaceIds.has(sp.id)
      ) {
        seenSpaceIds.add(sp.id);
        candidateSpaces.push(sp);
      }
    };
    const upperProject = projectKey.toUpperCase();
    for (const sp of [...matchedSpaces, ...listedSpaces]) {
      if (sp.key?.toUpperCase() === upperProject) pushSpace(sp);
    }
    for (const sp of listedSpaces) pushSpace(sp);

    if (candidateSpaces.length === 0) {
      throw new Error(
        "No accessible shared (non-personal) Confluence space found for your account",
      );
    }

    const title = samplePolicyPageTitle(preset, issueKey, new Date().toISOString().slice(11, 19));
    let createdPage: {
      id: string;
      title: string;
      _links?: { base?: string; webui?: string };
    } | null = null;
    let createdSpace: SpaceSummary | null = null;
    let lastStatus = 0;

    for (const sp of candidateSpaces) {
      const createRes = await client.requestConfluence(route`/wiki/api/v2/pages`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          spaceId: sp.id,
          status: "current",
          title,
          body: {
            representation: "atlas_doc_format",
            value: JSON.stringify(versions[0].doc),
          },
        }),
      });
      if (createRes.ok) {
        createdPage = (await createRes.json()) as {
          id: string;
          title: string;
          _links?: { base?: string; webui?: string };
        };
        createdSpace = sp;
        break;
      }
      lastStatus = createRes.status;
    }

    if (!createdPage || !createdSpace) {
      throw new Error(`Could not create Confluence page in available spaces (HTTP ${lastStatus})`);
    }

    for (let i = 1; i < versions.length; i++) {
      const putPageRes = await client.requestConfluence(
        route`/wiki/api/v2/pages/${createdPage.id}`,
        {
          method: "PUT",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({
            id: createdPage.id,
            status: "current",
            title: createdPage.title,
            body: {
              representation: "atlas_doc_format",
              value: JSON.stringify(versions[i].doc),
            },
            version: {
              number: i + 1,
              message: versions[i].message,
            },
          }),
        },
      );
      if (!putPageRes.ok) {
        throw new Error(
          `Created policy page ${createdPage.id}, but v${i + 1} update returned HTTP ${putPageRes.status}`,
        );
      }
    }

    const webui =
      createdPage._links?.webui ?? `/spaces/${createdSpace.key}/pages/${createdPage.id}`;
    const base = createdPage._links?.base ?? "";
    const pageUrl = base ? `${base}${webui}` : webui;

    const rlRes = await client.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        object: {
          url: pageUrl,
          title: createdPage.title,
        },
      }),
    });
    if (!rlRes.ok) {
      throw new Error(
        `Created policy page ${createdPage.id}, but linking to ${issueKey} returned HTTP ${rlRes.status}`,
      );
    }

    // Append sample fields when the issue lacks the preset's primary field; the user's own description is kept.
    const issueRes = await client.requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=description`,
    );
    if (issueRes.ok) {
      const issueData = (await issueRes.json()) as JiraIssue;
      const description = descriptionWithSampleFields(
        issueData.fields.description,
        base ? pageUrl : undefined,
        preset,
      );
      if (description) {
        const putRes = await client.requestJira(route`/rest/api/3/issue/${issueKey}`, {
          method: "PUT",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify({ fields: { description } }),
        });
        // Non-fatal: the page is linked; verification will name the missing field instead.
        if (!putRes.ok) console.warn(`Sample fields on ${issueKey} returned HTTP ${putRes.status}`);
      }
    }

    await recordPolicyLink(createdPage.id, issueKey);
    const verified = await verifyLiveOrRecorded(issueKey);
    return {
      ...verified,
      createdSpaceName: createdSpace.name?.trim() || createdSpace.key,
      createdSpaceKey: createdSpace.key,
      createdPreset: preset,
    };
  },

  /** CQL search for Confluence pages so users can link any existing policy in one click. */
  searchConfluencePolicies: async (req) => {
    const payload = (req.payload ?? {}) as { query?: string };
    const q = (payload.query ?? "")
      .replace(/["\\*?~\p{Cc}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100);
    const client = api.asUser();
    const cql = q
      ? `type = page AND title ~ "${q}" ORDER BY lastmodified DESC`
      : "type = page ORDER BY lastmodified DESC";
    const res = await client.requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=8`);
    if (!res.ok) {
      throw new Error(`Confluence search returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      results?: {
        content?: { id?: string; title?: string; _links?: { webui?: string } };
        title?: string;
        url?: string;
      }[];
      _links?: { base?: string };
    };
    const base = data._links?.base ?? "";
    return (data.results ?? [])
      .map((r) => {
        const id = r.content?.id ?? "";
        const title = r.content?.title ?? r.title ?? "Untitled policy";
        const webui = r.content?._links?.webui ?? r.url ?? "";
        return { id, title, url: webui && base ? `${base}${webui}` : webui };
      })
      .filter((r) => Boolean(r.id && r.url));
  },

  /** Attach an existing Confluence page to a Jira issue via Remote Link and immediately verify. */
  linkExistingPolicy: async (req) => {
    const payload = (req.payload ?? {}) as { pageUrl?: string };
    const issueKey = contextIssueKey(req);
    const rawUrl = payload.pageUrl?.trim() ?? "";
    const pageId = rawUrl && isConfluenceUrl(rawUrl) ? pageIdFromUrl(rawUrl) : null;
    if (!issueKey || !pageId || !PAGE_ID_RE.test(pageId)) {
      throw new Error("Missing issueKey, or pageUrl is not a valid HTTPS Confluence page link");
    }
    const client = api.asUser();
    const pageRes = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}`);
    if (!pageRes.ok) {
      throw new Error(`Could not verify Confluence page ${pageId} (HTTP ${pageRes.status})`);
    }
    const pageData = (await pageRes.json()) as {
      title?: string;
      _links?: { base?: string; webui?: string };
    };
    const webui = pageData._links?.webui ?? "";
    const base = pageData._links?.base ?? "";
    const canonicalUrl = base && webui ? `${base}${webui}` : rawUrl;
    if (!isConfluenceUrl(canonicalUrl)) {
      throw new Error("Confluence page did not resolve to a valid HTTPS /wiki/ URL");
    }
    const canonicalTitle = pageData.title?.trim() || `Confluence Policy ${pageId}`;
    const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        object: {
          url: canonicalUrl,
          title: canonicalTitle,
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to link Confluence page (HTTP ${res.status})`);
    }
    return verifyLiveOrRecorded(issueKey);
  },

  /** In-panel "Post audit receipt" button: live re-verify + structured Jira comment. */
  postAuditReceipt: async (req) => {
    const payload = (req.payload ?? {}) as { note?: string };
    const issueKey = contextIssueKey(req);
    if (!issueKey) return { ok: false, error: "No Jira issue key in context" };
    return postAuditComment(issueKey, payload.note);
  },

  /** Confluence byline inspector: policy health + Adapton diff + live Jira blast radius. */
  inspectPolicyPage: async (req) => {
    const pageId = contextPageId(req);
    if (!pageId) throw new Error("No Confluence pageId in context");

    const client = api.asUser();
    return withDeadline(12_000, "policy inspection", async () => {
      const inspection = await hydratePolicyPage(pageId, client);
      if (!inspection.hasPolicyTable) {
        return { inspection, affectedIssues: [] };
      }

      const { keys, total: totalLinkedCount } = await searchLinkedIssuesForPolicy(
        pageId,
        client,
        8,
      );
      const verifications = await mapWithConcurrency(keys, 4, (k) => verifyLiveOrRecorded(k, true));
      const affectedIssues = verifications
        // only issues verified against this page: loose JQL text matches and re-linked issues are dropped
        .filter((r) => !r.report.fallbackUsed && r.input.policy.pageId === pageId)
        .map((r) => ({
          key: r.report.key,
          title: r.scenario.title,
          verdict: r.report.verdict,
          witnesses: r.report.policyDiffProof.witnesses.map((w) => ({
            clauseId: w.clauseId,
            field: w.field,
            op: w.op,
            expected: w.expected,
            actual: w.actual,
          })),
          eligibleGroups: r.report.difcProof.eligibleGroups,
        }));

      return { inspection, affectedIssues, totalLinkedCount };
    });
  },

  /** Confluence byline 1-click bootstrap: append SignetGate Clause/Capability tables to an empty page. */
  insertSamplePolicyTables: async (req) => {
    const pageId = contextPageId(req);
    if (!pageId) throw new Error("No Confluence pageId in context");

    const client = api.asUser();
    const curRes = await client.requestConfluence(
      route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`,
    );
    if (!curRes.ok) throw new Error(`Could not read Confluence page (HTTP ${curRes.status})`);
    const cur = (await curRes.json()) as ConfluencePage;
    const adf = pageAdf(cur);
    if (parseClauses(adf)) {
      throw new Error("This page already contains a SignetGate Clause table");
    }

    const updatedDoc = {
      type: "doc",
      version: 1,
      content: [...(adf.content ?? []), ...buildSamplePolicyTablesAdf()],
    };
    const putRes = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
      method: "PUT",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        id: cur.id,
        status: "current",
        title: cur.title,
        body: {
          representation: "atlas_doc_format",
          value: JSON.stringify(updatedDoc),
        },
        version: {
          number: cur.version.number + 1,
          message: "Added SignetGate policy tables",
        },
      }),
    });
    if (!putRes.ok) throw new Error(`Could not update Confluence page (HTTP ${putRes.status})`);

    const inspection = await hydratePolicyPage(pageId, client);
    return { inspection, affectedIssues: [] };
  },
});
