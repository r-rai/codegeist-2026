// Shared ADF builders for 20-second live Confluence policy & Jira issue setup (zero external dependencies).
import { parsePayload, type AdfNode } from './adapter/parse';

function cellNode(type: 'tableHeader' | 'tableCell', text: string): AdfNode {
  return {
    type,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

function tableNode(headers: string[], rows: string[][]): AdfNode {
  return {
    type: 'table',
    content: [
      { type: 'tableRow', content: headers.map((h) => cellNode('tableHeader', h)) },
      ...rows.map((r) => ({ type: 'tableRow', content: r.map((c) => cellNode('tableCell', c)) })),
    ],
  };
}

export function buildSamplePolicyTablesAdf(): AdfNode[] {
  return [
    {
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'SignetGate live policy table. Edit T-4.2 below and refresh Jira (or open SignetGate Policy byline) to verify live drift detection.',
        },
      ],
    },
    tableNode(
      ['Clause', 'Field', 'Operator', 'Value', 'Escalation', 'Section'],
      [
        ['T-4.1', 'payment_type', '==', 'interest', '—', '4-1-payment-classification'],
        ['T-4.2', 'amount_usd', '<=', '$7,800,000', 'treasury-principal-override', '4-2-interest-wire-ceiling'],
      ],
    ),
    tableNode(
      ['Capability', 'Holders'],
      [['D+:treasury-principal-override', 'Treasury Principal Committee']],
    ),
    tableNode(
      ['Release target', 'Value'],
      [['Secrecy', 'sec:treasury-confidential']],
    ),
  ];
}

export function buildSamplePolicyDocAdf(): AdfNode {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Meridian Treasury — Wire Release SOP (Live Sample)' }],
      },
      ...buildSamplePolicyTablesAdf(),
    ],
  };
}

export function buildSampleJiraFieldsAdf(policyUrl?: string): AdfNode {
  const paragraphs: AdfNode[] = [
    { type: 'paragraph', content: [{ type: 'text', text: 'amount_usd: $12,000,000' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'payment_type: interest' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'currency: USD' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Cites: T-4.2' }] },
  ];
  if (policyUrl) {
    paragraphs.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Policy: ' },
        { type: 'text', text: policyUrl, marks: [{ type: 'link', attrs: { href: policyUrl } }] } as AdfNode,
      ],
    });
  }
  return { type: 'doc', content: paragraphs };
}

/**
 * Description to PUT after create-and-link: the issue's own content with the sample fields appended,
 * or null when it already has an amount (never overwrite what a user wrote).
 */
export function descriptionWithSampleFields(existing: AdfNode | null | undefined, policyUrl?: string): AdfNode | null {
  if (parsePayload(existing ?? {}).amount_usd !== undefined) return null;
  return {
    type: 'doc',
    version: 1,
    content: [...(existing?.content ?? []), ...(buildSampleJiraFieldsAdf(policyUrl).content ?? [])],
  } as AdfNode;
}
