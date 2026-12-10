import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NeedsAuthenticationError } from '@forge/api';

vi.mock('../../src/adapter/hydrate', () => ({
  hydrate: vi.fn(),
}));

import { hydrate } from '../../src/adapter/hydrate';
import { handler, verifyApprovalAction } from '../../src/index';

const mockedHydrate = vi.mocked(hydrate);

function invokePanel(issueKey?: string) {
  return handler(
    {
      call: { functionKey: 'verifyIssue', payload: issueKey ? { issueKey } : {} },
      context: { extension: {} },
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
});
