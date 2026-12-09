import { afterEach, describe, expect, it, vi } from 'vitest';
import { NeedsAuthenticationError } from '@forge/api';
import { hydrate, HYDRATE_DEADLINE_MS } from '../../src/adapter/hydrate';
import { findTable, parseCites } from '../../src/adapter/parse';

type Res = { ok: boolean; status: number; json: () => Promise<unknown> };
const ok = (body: unknown): Promise<Res> => Promise.resolve({ ok: true, status: 200, json: async () => body });
const issue = {
  key: 'SUP-1',
  fields: {
    summary: 'Retroactive bereavement fare refund',
    labels: ['seed:SUP-219'],
    description: { type: 'doc', content: [] },
  },
};
const remotelinks = [{ object: { url: 'https://site.test/wiki/spaces/SGP/pages/77/Policy' } }];

function client(confluence: () => Promise<Res>) {
  return {
    requestJira: (r: unknown) => (String((r as { value?: string }).value ?? r).includes('remotelink') ? ok(remotelinks) : ok(issue)),
    requestConfluence: confluence,
  } as unknown as Parameters<typeof hydrate>[1];
}

afterEach(() => vi.useRealTimers());

describe('hydrate (fake Forge client)', () => {
  it('rethrows NeedsAuthenticationError so Forge can show the consent prompt', async () => {
    const c = client(() => Promise.reject(new NeedsAuthenticationError('Authentication Required', 'confluence')));
    await expect(hydrate('SUP-1', c)).rejects.toBeInstanceOf(NeedsAuthenticationError);
  });

  it('keeps the seed label when a later fetch fails (SPEC §3 label -> key -> FIN-408)', async () => {
    const h = await hydrate('SUP-1', client(() => Promise.resolve({ ok: false, status: 403, json: async () => ({}) })));
    expect(h).toMatchObject({ fallbackReason: 'Confluence page returned HTTP 403', labels: ['seed:SUP-219'] });
  });

  it('falls back after the single 10s deadline', async () => {
    vi.useFakeTimers();
    const p = hydrate('SUP-1', client(() => new Promise<Res>(() => undefined)));
    await vi.advanceTimersByTimeAsync(HYDRATE_DEADLINE_MS);
    expect(await p).toMatchObject({ fallbackReason: 'live hydrate exceeded 10s', labels: ['seed:SUP-219'] });
  });
});

describe('ADF edge cases', () => {
  it('splits Cites on a hardBreak (Shift+Enter)', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Cites: B-2.1-r3' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Reviewed by care ops' },
          ],
        },
      ],
    };
    expect(parseCites(doc)).toEqual(['B-2.1-r3']);
  });

  it('finds a table nested in a layout', () => {
    const cellOf = (t: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'layoutSection',
          content: [
            {
              type: 'layoutColumn',
              content: [
                {
                  type: 'table',
                  content: [
                    { type: 'tableRow', content: [cellOf('Clause'), cellOf('Field')] },
                    { type: 'tableRow', content: [cellOf('T-4.2'), cellOf('amount_usd')] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(findTable(doc, 'Clause')).toHaveLength(1);
  });
});
