import { makeResolver } from '@forge/resolver';
import api, { NeedsAuthenticationError, route } from '@forge/api';
import { verify } from './engine/index';
import type { Verdict } from './engine/contracts';
import { hydrate, hydratePolicyPage, HYDRATE_DEADLINE_MS } from './adapter/hydrate';
import { pageAdf, pageIdFromUrl, parseClauses, parsePayload, type ConfluencePage, type JiraIssue } from './adapter/parse';
import { descriptionWithSampleFields, buildSamplePolicyDocAdf, buildSamplePolicyTablesAdf } from './sample-policy';
import { findLinkedIssuesForPolicy, recordPolicyLink } from './store';
import { postAuditComment, verifyLiveOrRecorded } from './service';

export {
  verifyApprovalAction,
  simulateWhatIfAction,
  auditPolicyImpactAction,
  postAuditStampAction,
} from './rovo';

const LOZENGE_APPEARANCE: Record<Verdict, { label: string; type: 'success' | 'removed' | 'moved' | 'default' }> = {
  verified: { label: 'Verified', type: 'success' },
  blocked: { label: 'Blocked', type: 'removed' },
  stale: { label: 'Stale', type: 'moved' },
  unverified: { label: 'Unverified', type: 'default' },
};

/** `jira:issueContext` dynamicProperties handler: always-visible lozenge in Jira Details pane. */
export async function contextStatusHandler(payload: unknown) {
  const rec = (payload ?? {}) as { extension?: { issue?: { key?: string } }; issue?: { key?: string } };
  const issueKey = rec.extension?.issue?.key ?? rec.issue?.key;
  if (!issueKey) {
    return { status: { type: 'lozenge', value: { label: 'Check', type: 'default' } } };
  }
  try {
    const h = await Promise.race([
      hydrate(issueKey),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500)),
    ]);
    if (!('request' in h)) {
      return { status: { type: 'lozenge', value: { label: 'Setup', type: 'default' } } };
    }
    const report = await verify(h.request, h.policy);
    await recordPolicyLink(h.policy.pageId, h.request.key);
    const meta = LOZENGE_APPEARANCE[report.verdict];
    return { status: { type: 'lozenge', value: { label: meta.label, type: meta.type } } };
  } catch (e) {
    if (e instanceof NeedsAuthenticationError) {
      return { status: { type: 'lozenge', value: { label: 'Allow access', type: 'inprogress' } } };
    }
    return { status: { type: 'lozenge', value: { label: 'Unavailable', type: 'default' } } };
  }
}

export const handler = makeResolver({
  verifyIssue: async (req) => {
    const payload = (req.payload ?? {}) as { issueKey?: string };
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    const key = payload.issueKey?.trim() || ext.issue?.key?.trim() || undefined;
    // NeedsAuthenticationError is rethrown so the Forge host can show its consent prompt.
    return verifyLiveOrRecorded(key);
  },

  /** 20-second fresh-site launchpad: creates a Confluence sample policy page and links it to the current Jira issue. */
  createAndLinkSamplePolicy: async (req) => {
    const payload = (req.payload ?? {}) as { issueKey?: string };
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    const issueKey = (payload.issueKey?.trim() || ext.issue?.key?.trim() || '').toUpperCase();
    if (!issueKey) throw new Error('No Jira issue key in context');

    const client = api.asUser();
    const spacesRes = await client.requestConfluence(route`/wiki/api/v2/spaces?limit=10&status=current`);
    if (!spacesRes.ok) {
      throw new Error(`Could not list Confluence spaces (HTTP ${spacesRes.status})`);
    }
    const spacesData = (await spacesRes.json()) as { results?: { id: string; key: string; name?: string }[] };
    const spaces = spacesData.results ?? [];
    if (spaces.length === 0) {
      throw new Error('No accessible Confluence space found for your account');
    }

    const title = `SignetGate Sample Policy — ${issueKey} (${new Date().toISOString().slice(11, 19)})`;
    let createdPage: { id: string; title: string; _links?: { base?: string; webui?: string } } | null = null;
    let lastStatus = 0;

    for (const sp of spaces) {
      const createRes = await client.requestConfluence(route`/wiki/api/v2/pages`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaceId: sp.id,
          status: 'current',
          title,
          body: {
            representation: 'atlas_doc_format',
            value: JSON.stringify(buildSamplePolicyDocAdf()),
          },
        }),
      });
      if (createRes.ok) {
        createdPage = (await createRes.json()) as {
          id: string;
          title: string;
          _links?: { base?: string; webui?: string };
        };
        break;
      }
      lastStatus = createRes.status;
    }

    if (!createdPage) {
      throw new Error(`Could not create Confluence page in available spaces (HTTP ${lastStatus})`);
    }

    const webui = createdPage._links?.webui ?? `/spaces/${spaces[0].key}/pages/${createdPage.id}`;
    const base = createdPage._links?.base ?? '';
    const pageUrl = base ? `${base}${webui}` : webui;

    const rlRes = await client.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: {
          url: pageUrl,
          title: createdPage.title,
        },
      }),
    });
    if (!rlRes.ok) {
      throw new Error(`Created policy page ${createdPage.id}, but linking to ${issueKey} returned HTTP ${rlRes.status}`);
    }

    // Append sample fields when the issue has no amount yet; the user's own description is kept.
    const issueRes = await client.requestJira(route`/rest/api/3/issue/${issueKey}?fields=description`);
    if (issueRes.ok) {
      const issueData = (await issueRes.json()) as JiraIssue;
      const description = descriptionWithSampleFields(issueData.fields.description, base ? pageUrl : undefined);
      if (description) {
        const putRes = await client.requestJira(route`/rest/api/3/issue/${issueKey}`, {
          method: 'PUT',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: { description } }),
        });
        // Non-fatal: the page is linked; verification will name the missing amount instead.
        if (!putRes.ok) console.warn(`Sample fields on ${issueKey} returned HTTP ${putRes.status}`);
      }
    }

    await recordPolicyLink(createdPage.id, issueKey);
    return verifyLiveOrRecorded(issueKey);
  },

  /** CQL search for Confluence pages so users can link any existing policy in one click. */
  searchConfluencePolicies: async (req) => {
    const payload = (req.payload ?? {}) as { query?: string };
    const q = (payload.query ?? '').replace(/["\\]/g, '').trim();
    const client = api.asUser();
    const cql = q ? `type = page AND title ~ "${q}" ORDER BY lastmodified DESC` : 'type = page ORDER BY lastmodified DESC';
    const res = await client.requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=8`);
    if (!res.ok) {
      throw new Error(`Confluence search returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      results?: { content?: { id?: string; title?: string; _links?: { webui?: string } }; title?: string; url?: string }[];
      _links?: { base?: string };
    };
    const base = data._links?.base ?? '';
    return (data.results ?? [])
      .map((r) => {
        const id = r.content?.id ?? '';
        const title = r.content?.title ?? r.title ?? 'Untitled policy';
        const webui = r.content?._links?.webui ?? r.url ?? '';
        return { id, title, url: webui && base ? `${base}${webui}` : webui };
      })
      .filter((r) => Boolean(r.id && r.url));
  },

  /** Attach an existing Confluence page to a Jira issue via Remote Link and immediately verify. */
  linkExistingPolicy: async (req) => {
    const payload = (req.payload ?? {}) as {
      issueKey?: string;
      pageId?: string;
      pageTitle?: string;
      pageUrl?: string;
    };
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    const issueKey = (payload.issueKey?.trim() || ext.issue?.key?.trim() || '').toUpperCase();
    // derive the id from the URL we actually link, so a mismatched client pageId can't poison the KVS index
    const pageId = payload.pageUrl ? pageIdFromUrl(payload.pageUrl) : null;
    if (!issueKey || !pageId || !payload.pageUrl) {
      throw new Error('Missing issueKey, or pageUrl is not a Confluence page link');
    }
    const client = api.asUser();
    const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: {
          url: payload.pageUrl,
          title: payload.pageTitle ?? `Confluence Policy ${pageId}`,
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to link Confluence page (HTTP ${res.status})`);
    }
    await recordPolicyLink(pageId, issueKey);
    return verifyLiveOrRecorded(issueKey);
  },

  /** In-panel "Post audit receipt" button: live re-verify + structured Jira comment. */
  postAuditReceipt: async (req) => {
    const payload = (req.payload ?? {}) as { issueKey?: string; note?: string };
    const ext = (req.context?.extension ?? {}) as { issue?: { key?: string } };
    const issueKey = (payload.issueKey?.trim() || ext.issue?.key?.trim() || '').toUpperCase();
    return postAuditComment(issueKey, payload.note);
  },

  /** Confluence byline inspector: policy health + Adapton diff + live Jira blast radius. */
  inspectPolicyPage: async (req) => {
    const payload = (req.payload ?? {}) as { pageId?: string };
    const ext = (req.context?.extension ?? {}) as { content?: { id?: string } };
    const pageId = payload.pageId?.trim() || ext.content?.id?.trim();
    if (!pageId) throw new Error('No Confluence pageId in context');

    const client = api.asUser();
    const inspection = await Promise.race([
      hydratePolicyPage(pageId, client),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`policy inspection exceeded ${HYDRATE_DEADLINE_MS / 1000}s`)), HYDRATE_DEADLINE_MS),
      ),
    ]);

    if (!inspection.hasPolicyTable) {
      return { inspection, affectedIssues: [] };
    }

    const keys = await findLinkedIssuesForPolicy(pageId, client, 8);
    const verifications = await Promise.all(keys.map((k) => verifyLiveOrRecorded(k, true)));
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

    return { inspection, affectedIssues };
  },

  /** Confluence byline 1-click bootstrap: append SignetGate Clause/Capability tables to an empty page. */
  insertSamplePolicyTables: async (req) => {
    const payload = (req.payload ?? {}) as { pageId?: string };
    const ext = (req.context?.extension ?? {}) as { content?: { id?: string } };
    const pageId = payload.pageId?.trim() || ext.content?.id?.trim();
    if (!pageId) throw new Error('No Confluence pageId in context');

    const client = api.asUser();
    const curRes = await client.requestConfluence(
      route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`,
    );
    if (!curRes.ok) throw new Error(`Could not read Confluence page (HTTP ${curRes.status})`);
    const cur = (await curRes.json()) as ConfluencePage;
    const adf = pageAdf(cur);
    if (parseClauses(adf)) {
      throw new Error('This page already contains a SignetGate Clause table');
    }

    const updatedDoc = {
      type: 'doc',
      version: 1,
      content: [...(adf.content ?? []), ...buildSamplePolicyTablesAdf()],
    };
    const putRes = await client.requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: cur.id,
        status: 'current',
        title: cur.title,
        body: {
          representation: 'atlas_doc_format',
          value: JSON.stringify(updatedDoc),
        },
        version: {
          number: cur.version.number + 1,
          message: 'Added SignetGate policy tables',
        },
      }),
    });
    if (!putRes.ok) throw new Error(`Could not update Confluence page (HTTP ${putRes.status})`);

    const inspection = await hydratePolicyPage(pageId, client);
    return { inspection, affectedIssues: [] };
  },
});
