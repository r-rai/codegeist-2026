import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assemble,
  findPageId,
  normalize,
  pageIdFromUrl,
  type AdfNode,
  parseJiraTime,
  type ConfluencePage,
  type JiraIssue,
} from '../../src/adapter/parse';
import { verify } from '../../src/engine/index';

// Fixtures are real CP2 probe responses from the dev site, identity-scrubbed (docs/MANUAL-FIXES.md).
const fixture = <T>(name: string) =>
  JSON.parse(readFileSync(resolve(process.cwd(), 'docs/probes/cp2-adf', `${name}.json`), 'utf-8')) as T;
const issue = fixture<JiraIssue>('jira-issue');
const remotelinks = fixture<unknown>('jira-remotelinks');
const current = fixture<ConfluencePage>('confluence-current');
const v1 = fixture<ConfluencePage>('confluence-v1');

function live() {
  const out = assemble(issue, [v1, current]);
  if (!('request' in out)) throw new Error(out.fallbackReason);
  return out;
}

describe('live adapter (ADF fixtures from docs/probes/cp2-adf)', () => {
  it('normalizes $ , USD % and keeps non-numeric cells as trimmed strings', () => {
    expect(normalize(' $12,000,000 ')).toBe(12_000_000);
    expect(normalize('USD 25,000,000')).toBe(25_000_000);
    expect(normalize('12.5%')).toBe(12.5);
    expect(normalize('USD')).toBe('USD');
    expect(normalize(' interest ')).toBe('interest');
    expect(normalize('2026-12-14')).toBe('2026-12-14');
  });

  it('finds the linked policy page', () => {
    expect(findPageId(remotelinks, issue.fields.description ?? {})).toBe('4096001');
  });

  it('reads the page id from view, editor and ?pageId= URLs', () => {
    expect(pageIdFromUrl('https://x.atlassian.net/wiki/spaces/SGP/pages/4096001/Wire+Release+SOP')).toBe('4096001');
    expect(pageIdFromUrl('https://x.atlassian.net/wiki/spaces/SGP/pages/edit-v2/4096001')).toBe('4096001');
    expect(pageIdFromUrl('https://x.atlassian.net/wiki/pages/viewpage.action?pageId=4096001')).toBe('4096001');
    expect(pageIdFromUrl('https://x.atlassian.net/wiki/x/AbCd')).toBeNull();
  });

  it('plain-text Holders name the escalation group but grant nothing', async () => {
    const adf = JSON.parse(current.body?.atlas_doc_format?.value as string);
    const capTable = adf.content.find((n: AdfNode) => n.type === 'table' && JSON.stringify(n).includes('Capability'));
    // D+:treasury-principal-override row: replace the @mention with a committee name
    capTable.content[2].content[1].content = [
      { type: 'paragraph', content: [{ type: 'text', text: 'Treasury Principal Committee' }] },
    ];
    const page = { ...current, body: { atlas_doc_format: { value: JSON.stringify(adf) } } };
    const out = assemble(issue, [v1, page]);
    if (!('request' in out)) throw new Error(out.fallbackReason);
    expect(out.policy.capabilityGrants['D+:treasury-principal-override']).toEqual(['Treasury Principal Committee']);
    expect(out.request.approvals[0].capabilities).not.toContain('D+:treasury-principal-override');

    const report = await verify({ ...out.request, payload: { ...out.request.payload, amount_usd: 20_000_000 } }, out.policy);
    expect(report.verdict).toBe('blocked');
    expect(report.difcProof.missingPlus).toContain('treasury-principal-override');
    expect(report.difcProof.eligibleGroups).toEqual(['Treasury Principal Committee']);
  });

  it('parses payload, cites, labels and release target', () => {
    const { request } = live();
    expect(request.key).toBe('FIN-1');
    expect(request.payload).toEqual({
      amount_usd: 12_000_000,
      payment_type: 'interest',
      currency: 'USD',
      counterparty: 'Ostrander Term Loan B lender syndicate',
      value_date: '2026-12-14',
    });
    expect(request.citedClauseIds).toEqual(['T-4.2']);
    expect(request.labels).toEqual({ secrecy: ['treasury-confidential'], integrity: ['treasury-interest-release'] });
    expect(request.destination).toEqual({ secrecy: ['treasury-confidential'], integrity: ['treasury-interest-release'] });
  });

  it('parses clauses, em-dash escalation, grants and space key', () => {
    const { policy } = live();
    expect(policy.spaceKey).toBe('SGP');
    const cur = policy.versions[policy.versions.length - 1];
    expect(cur.version).toBe(3);
    expect(cur.clauses.map((c) => [c.id, c.field, c.op, c.value, c.escalation, c.anchor])).toEqual([
      ['T-4.1', 'payment_type', '==', 'interest', undefined, '4-1-payment-classification'],
      ['T-4.2', 'amount_usd', '<=', 15_000_000, 'treasury-principal-override', '4-2-interest-wire-ceiling'],
      ['T-4.3', 'amount_usd', '<=', 25_000_000, 'treasury-principal-override', '4-3-dual-control'],
    ]);
    expect(policy.capabilityGrants).toEqual({
      'D+:treasury-interest-release': ['Kofi Mensah'],
      'D+:treasury-principal-override': ['Halvard Lindqvist'],
    });
  });

  it('maps the Approved comment to the version current at comment time and the author capabilities', () => {
    const { request } = live();
    const created = issue.fields.comment?.comments?.[0].created ?? '';
    expect(Number.isNaN(parseJiraTime(created))).toBe(false);
    expect(parseJiraTime(created)).toBeGreaterThan(Date.parse(current.version.createdAt));
    expect(request.approvals).toHaveLength(1);
    expect(request.approvals[0]).toMatchObject({
      approver: 'Kofi Mensah',
      policyVersion: 3,
      capabilities: ['D+:treasury-interest-release'],
    });
  });

  it('verifies live FIN-1 end to end, and a missing field gives actual: null', async () => {
    const { request, policy } = live();
    const report = await verify(request, policy);
    expect(report.verdict).toBe('verified');
    expect(report.source).toBe('live-atlassian');

    const { amount_usd: _omit, ...rest } = request.payload;
    const missing = await verify({ ...request, payload: rest }, policy);
    expect(missing.verdict).toBe('blocked');
    expect(missing.policyDiffProof.witnesses.find((w) => w.clauseId === 'T-4.2')?.actual).toBeNull();
  });

  it('returns fallbackReason when the current version has no clause table', () => {
    const adf = JSON.parse(current.body?.atlas_doc_format?.value as string);
    adf.content = adf.content.filter((n: { type: string }) => n.type !== 'table');
    const bare = { ...current, body: { atlas_doc_format: { value: JSON.stringify(adf) } } };
    const out = assemble(issue, [bare]);
    expect('fallbackReason' in out && out.fallbackReason).toMatch(/no "Clause \| Field/);
  });

  it('parses plain key: value and bullet lines in Jira description, ignoring Cites/URLs and letting Field table win', () => {
    const desc: AdfNode = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'amount_usd: $9,500,000' },
            { type: 'hardBreak' },
            { type: 'text', text: '- payment_type = dividend' },
            { type: 'hardBreak' },
            { type: 'text', text: 'currency: USD' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Cites: T-4.2' },
            { type: 'hardBreak' },
            { type: 'text', text: 'https://x.atlassian.net/wiki/spaces/SGP/pages/4096001' },
            { type: 'hardBreak' },
            { type: 'text', text: 'Policy: https://x.atlassian.net/wiki/spaces/SGP/pages/4096001' },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Field' }] }] },
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Value' }] }] },
              ],
            },
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'payment_type' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'interest' }] }] },
              ],
            },
          ],
        },
      ],
    };
    const kvIssue: JiraIssue = { ...issue, fields: { ...issue.fields, description: desc } };
    const out = assemble(kvIssue, [v1, current]);
    if (!('request' in out)) throw new Error(out.fallbackReason);
    expect(out.request.payload).toEqual({
      amount_usd: 9_500_000,
      payment_type: 'interest',
      currency: 'USD',
    });
    expect(out.request.citedClauseIds).toEqual(['T-4.2']);
  });

  it('parses a minimal 4-column Confluence Clause | Field | Operator | Value table without Escalation or Section', () => {
    const fourColDoc: AdfNode = {
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: ['Clause', 'Field', 'Operator', 'Value'].map((h) => ({
                type: 'tableHeader',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: h }] }],
              })),
            },
            {
              type: 'tableRow',
              content: ['T-4.2', 'amount_usd', '<=', '$7,800,000'].map((val) => ({
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: val }] }],
              })),
            },
          ],
        },
      ],
    };
    const minimalPage: ConfluencePage = {
      ...current,
      body: { atlas_doc_format: { value: JSON.stringify(fourColDoc) } },
    };
    const out = assemble(issue, [minimalPage]);
    if (!('request' in out)) throw new Error(out.fallbackReason);
    expect(out.policy.versions[0].clauses).toEqual([
      {
        id: 'T-4.2',
        field: 'amount_usd',
        op: '<=',
        value: 7_800_000,
        anchor: '',
        text: '',
      },
    ]);
  });
});
