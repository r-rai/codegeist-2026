import { beforeEach, describe, expect, it, vi } from 'vitest';
import api, { NeedsAuthenticationError } from '@forge/api';

vi.mock('../../src/adapter/hydrate', () => ({
  hydrate: vi.fn(),
  hydratePolicyPage: vi.fn(),
  HYDRATE_DEADLINE_MS: 10_000,
}));

import { hydrate } from '../../src/adapter/hydrate';
import {
  auditPolicyImpactAction,
  contextStatusHandler,
  handler,
  postAuditStampAction,
  simulateWhatIfAction,
  verifyApprovalAction,
} from '../../src/index';

const mockedHydrate = vi.mocked(hydrate);

function invokePanel(issueKey?: string, payloadIssueKey?: string) {
  return handler(
    {
      call: { functionKey: 'verifyIssue', payload: payloadIssueKey ? { issueKey: payloadIssueKey } : {} },
      context: { extension: issueKey ? { issue: { key: issueKey } } : {} },
    } as never,
    {} as never,
  );
}

beforeEach(() => {
  mockedHydrate.mockReset();
});

describe('Forge resolver and Rovo action handlers', () => {
  it('follows fallback precedence: seed:<ID> label -> same key -> FIN-408', async () => {
    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: 'no linked policy',
      labels: ['seed:SUP-219'],
    });
    const byLabel = (await invokePanel('FIN-1')) as { report: { key: string; fallbackUsed: boolean } };
    expect(byLabel.report.key).toBe('SUP-219');
    expect(byLabel.report.fallbackUsed).toBe(true);

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: 'no linked policy',
      labels: [],
    });
    const byKey = (await invokePanel('HR-088')) as { report: { key: string } };
    expect(byKey.report.key).toBe('HR-088');

    mockedHydrate.mockResolvedValueOnce({
      fallbackReason: 'no linked policy',
      labels: [],
    });
    const byDefault = (await invokePanel('NOPE-99')) as { report: { key: string } };
    expect(byDefault.report.key).toBe('FIN-408');
  });

  it('falls back to FIN-408 when issueKey is missing in both panel and Rovo action', async () => {
    const panelRes = (await invokePanel(undefined)) as {
      report: { key: string; fallbackUsed: boolean; source: string };
      fallbackReason?: string;
    };
    expect(panelRes.report.key).toBe('FIN-408');
    expect(panelRes.report.fallbackUsed).toBe(true);
    expect(panelRes.report.source).toBe('recorded-run');
    expect(panelRes.fallbackReason).toBe('no issue key in context');

    const rovoRes = await verifyApprovalAction({});
    expect(rovoRes.report.key).toBe('FIN-408');
    expect(rovoRes.report.fallbackUsed).toBe(true);
    expect(rovoRes.fallbackReason).toBe('no issue key in context');
    expect(mockedHydrate).not.toHaveBeenCalled();
  });

  it('verifyIssue rethrows NeedsAuthenticationError so Forge shows the consent prompt', async () => {
    mockedHydrate.mockRejectedValueOnce(new NeedsAuthenticationError('Authentication Required', 'jira'));
    await expect(invokePanel('FIN-1')).rejects.toBeInstanceOf(NeedsAuthenticationError);
  });

  it('verifyApprovalAction catches NeedsAuthenticationError and returns a Recorded Run', async () => {
    mockedHydrate.mockRejectedValueOnce(new NeedsAuthenticationError('Authentication Required', 'jira'));
    const res = await verifyApprovalAction({ issueKey: 'fin-1' });
    expect(res.report.fallbackUsed).toBe(true);
    expect(res.report.source).toBe('recorded-run');
    expect(res.requestedKey).toBe('FIN-1');
    expect(res.fallbackReason).toContain('Allow access');
    expect(res.summary).toContain('Recorded Run');
  });

  it('simulateWhatIfAction computes safe boundary and reports transition deterministically', async () => {
    const res = await simulateWhatIfAction({});
    expect(res.field).toBe('amount_usd');
    expect(res.simulatedValue).toBe(7_800_000);
    expect(res.simulatedVerdict).toBe('verified');
    expect(res.summary.split('\n')[0]).toMatch(/^Recorded Run of FIN-408 \(live data unavailable/);
  });

  it('postAuditStampAction refuses to post when on Recorded Run fallback', async () => {
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: 'no Confluence policy page linked', labels: [] });
    const res = await postAuditStampAction({ issueKey: 'FIN-4' });
    expect(res.ok).toBe(false);
    expect(res.summary).toContain('Cannot post an audit stamp on Recorded Run');
  });

  it('contextStatusHandler returns Setup on fallback and Allow access on NeedsAuthenticationError', async () => {
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: 'no policy', labels: [] });
    const setupRes = await contextStatusHandler({ extension: { issue: { key: 'PROJ-1' } } });
    expect(setupRes.status.value.label).toBe('Setup');

    mockedHydrate.mockRejectedValueOnce(new NeedsAuthenticationError('Auth required', 'jira'));
    const authRes = await contextStatusHandler({ extension: { issue: { key: 'PROJ-1' } } });
    expect(authRes.status.value.label).toBe('Allow access');

    const auditEmpty = await auditPolicyImpactAction({});
    expect(auditEmpty.summary).toContain('Please provide');
  });

  it('locks Forge resolvers to host context and rejects forged URLs and malformed keys', async () => {
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: 'no policy', labels: [] });
    await invokePanel('FIN-1', 'OTHER-99');
    expect(mockedHydrate).toHaveBeenCalledWith('FIN-1');

    mockedHydrate.mockClear();
    const emptyCtx = (await invokePanel(undefined, 'FIN-1')) as { fallbackReason?: string };
    expect(emptyCtx.fallbackReason).toBe('no issue key in context');
    expect(mockedHydrate).not.toHaveBeenCalled();

    await expect(
      handler(
        {
          call: { functionKey: 'inspectPolicyPage', payload: { pageId: '4096001' } },
          context: { extension: {} },
        } as never,
        {} as never,
      ),
    ).rejects.toThrow('No Confluence pageId in context');

    await expect(
      handler(
        {
          call: { functionKey: 'insertSamplePolicyTables', payload: { pageId: '4096001' } },
          context: { extension: { content: { id: 'not-a-number' } } },
        } as never,
        {} as never,
      ),
    ).rejects.toThrow('No Confluence pageId in context');

    for (const badUrl of [
      'javascript:alert(1)//?pageId=123',
      'https://evil.example/pages/123',
      'http://site.atlassian.net/wiki/spaces/SGP/pages/123/SOP',
    ]) {
      await expect(
        handler(
          {
            call: { functionKey: 'linkExistingPolicy', payload: { pageUrl: badUrl } },
            context: { extension: { issue: { key: 'FIN-1' } } },
          } as never,
          {} as never,
        ),
      ).rejects.toThrow('valid HTTPS Confluence page link');
    }

    mockedHydrate.mockClear();
    const badStamp = await postAuditStampAction({ issueKey: '../../etc' });
    expect(badStamp.ok).toBe(false);
    expect(badStamp.summary).toContain('missing Jira issue key');
    expect(mockedHydrate).not.toHaveBeenCalled();
  });

  it('project triage never attributes a Recorded Run seed verdict to an unlinked live issue', async () => {
    const spy = vi.spyOn(api, 'asUser').mockReturnValue({
      requestJira: async () => ({ ok: true, status: 200, json: async () => ({ issues: [{ key: 'FIN-4' }] }) }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: 'no Confluence policy page linked from FIN-4', labels: [] });
    try {
      const res = (await auditPolicyImpactAction({ target: 'FIN' })) as {
        summary: string;
        issues: { key: string; verdict: string; witnesses: string[]; approvers: string[]; source: string }[];
      };
      expect(res.issues).toEqual([
        expect.objectContaining({ key: 'FIN-4', verdict: 'unlinked', witnesses: [], approvers: [], source: 'recorded-run' }),
      ]);
      expect(res.summary).toContain('FIN-4: UNLINKED');
    } finally {
      spy.mockRestore();
    }
  });

  it('createAndLinkSamplePolicy prefers the space matching the Jira project key and falls back cleanly', async () => {
    const invokeCreate = (issueKey: string) =>
      handler(
        {
          call: { functionKey: 'createAndLinkSamplePolicy', payload: {} },
          context: { extension: { issue: { key: issueKey } } },
        } as never,
        {} as never,
      ) as Promise<{ createdSpaceName?: string; createdSpaceKey?: string }>;

    // Case 1: FIN space exists alongside earlier EO space -> FIN wins.
    const createdSpaceIds1: string[] = [];
    const spy1 = vi.spyOn(api, 'asUser').mockReturnValue({
      requestConfluence: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (opts?.method === 'POST' && u.includes('/wiki/api/v2/pages')) {
          const body = JSON.parse(opts.body ?? '{}') as { spaceId: string; title: string };
          createdSpaceIds1.push(body.spaceId);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: '501',
              title: body.title,
              _links: { base: 'https://site.test/wiki', webui: '/spaces/FIN/pages/501/Sample' },
            }),
          };
        }
        if (u.includes('keys=FIN')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ id: '2', key: 'FIN', name: 'Finance Policies' }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              { id: '1', key: 'EO', name: 'Employee Onboarding' },
              { id: '2', key: 'FIN', name: 'Finance Policies' },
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
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: 'stub verify after create', labels: [] });
    try {
      const res = await invokeCreate('FIN-42');
      expect(createdSpaceIds1).toEqual(['2']);
      expect(res.createdSpaceKey).toBe('FIN');
      expect(res.createdSpaceName).toBe('Finance Policies');
    } finally {
      spy1.mockRestore();
    }

    // Case 2: matching space returns 403 on POST -> falls back to EO.
    const createdSpaceIds2: string[] = [];
    const spy2 = vi.spyOn(api, 'asUser').mockReturnValue({
      requestConfluence: async (r: unknown, opts?: { method?: string; body?: string }) => {
        const u = String((r as { value?: string }).value ?? r);
        if (opts?.method === 'POST' && u.includes('/wiki/api/v2/pages')) {
          const body = JSON.parse(opts.body ?? '{}') as { spaceId: string; title: string };
          createdSpaceIds2.push(body.spaceId);
          if (body.spaceId === '2') {
            return { ok: false, status: 403, json: async () => ({}) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: '502',
              title: body.title,
              _links: { base: 'https://site.test/wiki', webui: '/spaces/EO/pages/502/Sample' },
            }),
          };
        }
        if (u.includes('keys=FIN')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ results: [{ id: '2', key: 'FIN', name: 'Finance Policies' }] }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [{ id: '1', key: 'EO', name: 'Employee Onboarding' }],
          }),
        };
      },
      requestJira: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ fields: { description: null } }),
      }),
    } as never);
    mockedHydrate.mockResolvedValueOnce({ fallbackReason: 'stub verify after fallback', labels: [] });
    try {
      const res = await invokeCreate('FIN-43');
      expect(createdSpaceIds2).toEqual(['2', '1']);
      expect(res.createdSpaceKey).toBe('EO');
      expect(res.createdSpaceName).toBe('Employee Onboarding');
    } finally {
      spy2.mockRestore();
    }
  });
});
