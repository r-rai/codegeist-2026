// Pure ADF -> SPEC §4 Live Adapter mapping. No @forge/* imports: tested offline on docs/probes/cp2-adf/*.json.
import type {
  Approval,
  ApprovalRequest,
  ClauseOp,
  LabelSet,
  PolicyClause,
  PolicyDoc,
  PolicyVersion,
  Scalar,
} from '../engine/contracts';

export interface AdfNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}
type Row = AdfNode[];

/** SPEC §4: trim, strip `,` `$` `USD` `%`; a finite number becomes a number, else the trimmed string. */
export function normalize(cell: string): Scalar {
  const s = cell.trim();
  const stripped = s.replace(/,|\$|USD|%/g, '').trim();
  // Empty after stripping (e.g. the cell "USD") stays a string: Number('') is 0.
  return stripped !== '' && Number.isFinite(Number(stripped)) ? Number(stripped) : s;
}

export function nodeText(n: AdfNode | undefined): string {
  if (!n) return '';
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'mention') return String(n.attrs?.text ?? '');
  if (n.type === 'hardBreak') return '\n';
  const inner = (n.content ?? []).map(nodeText).join('');
  return n.type === 'paragraph' || n.type === 'heading' ? `${inner}\n` : inner;
}

function mentionIds(n: AdfNode): string[] {
  const ids = n.type === 'mention' && typeof n.attrs?.id === 'string' ? [n.attrs.id] : [];
  return ids.concat(...(n.content ?? []).map(mentionIds));
}

function mentionNames(n: AdfNode): string[] {
  const names =
    n.type === 'mention' && typeof n.attrs?.text === 'string' ? [n.attrs.text.replace(/^@/, '')] : [];
  return names.concat(...(n.content ?? []).map(mentionNames));
}

function* tables(n: AdfNode): Generator<AdfNode> {
  if (n.type === 'table') yield n;
  else for (const c of n.content ?? []) yield* tables(c);
}

/** Header row (lowercased) and body rows of the first table, in document order (also inside layouts/panels/expands), whose header row's first cell is `firstHeader`. */
function findTableWithHeader(doc: AdfNode, firstHeader: string): { header: string[]; rows: Row[] } | null {
  for (const t of tables(doc)) {
    const rows = (t.content ?? []).map((r) => r.content ?? []);
    if (rows.length > 0 && nodeText(rows[0][0]).trim().toLowerCase() === firstHeader.toLowerCase()) {
      return { header: rows[0].map((c) => nodeText(c).trim().toLowerCase()), rows: rows.slice(1) };
    }
  }
  return null;
}

export function findTable(doc: AdfNode, firstHeader: string): Row[] | null {
  return findTableWithHeader(doc, firstHeader)?.rows ?? null;
}

const cell = (r: Row, i: number) => nodeText(r[i]).trim();

const RESERVED_PAYLOAD_KEYS = new Set([
  'cites',
  'http',
  'https',
  'mailto',
  'sec',
  'int',
  'seed',
  'note',
  'notes',
  'summary',
  'policy',
  'link',
  'url',
]);
const PLAIN_KV_RE = /^\s*(?:[-*•]\s*)?([a-zA-Z][a-zA-Z0-9_]{1,40})\s*[:=]\s*(.+?)\s*$/;

export function parsePayload(description: AdfNode): Record<string, Scalar> {
  const payload: Record<string, Scalar> = {};
  // Forgiving <60s onboarding path: allow plain `field: value` / `field = value` lines before table overrides.
  for (const line of nodeText(description).split(/\r?\n/)) {
    const match = line.match(PLAIN_KV_RE);
    if (!match) continue;
    const [, key, rawVal] = match;
    if (RESERVED_PAYLOAD_KEYS.has(key.toLowerCase()) || rawVal.startsWith('//')) continue;
    payload[key] = normalize(rawVal);
  }
  for (const r of findTable(description, 'Field') ?? []) {
    if (cell(r, 0)) payload[cell(r, 0)] = normalize(cell(r, 1));
  }
  return payload;
}

export function parseCites(description: AdfNode): string[] {
  const ids: string[] = [];
  for (const m of nodeText(description).matchAll(/Cites:\s*([^\n]+)/gi)) {
    for (const id of m[1].split(',').map((x) => x.trim())) if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** `sec:<tag>` / `int:<tag>` tokens from labels or free text. */
export function parseLabelSet(tokens: string[]): LabelSet {
  const set: LabelSet = { secrecy: [], integrity: [] };
  for (const m of tokens.join(' ').matchAll(/\b(sec|int):([\w.-]+)/g)) {
    const list = m[1] === 'sec' ? set.secrecy : set.integrity;
    if (!list.includes(m[2])) list.push(m[2]);
  }
  return set;
}

const OPS: Record<string, ClauseOp> = {
  '<=': '<=', '≤': '<=', '<': '<', '>=': '>=', '≥': '>=', '>': '>', '==': '==', '=': '==', '!=': '!=', '≠': '!=',
};
const NO_ESCALATION = new Set(['', '-', '—', '–', 'none']);

/** Clause table -> clauses; `null` if the version has no clause table; throws on a malformed row. */
export function parseClauses(page: AdfNode): PolicyClause[] | null {
  const table = findTableWithHeader(page, 'Clause');
  if (!table) return null;
  // Columns by header name, so a table without Escalation never reads Section as an escalation tag.
  const col = (prefix: string, fallback: number) => {
    const i = table.header.findIndex((h) => h.startsWith(prefix));
    return i >= 0 ? i : fallback;
  };
  const [cField, cOp, cValue, cEsc, cSection] = [col('field', 1), col('operator', 2), col('value', 3), col('escalation', -1), col('section', -1)];
  return table.rows
    .filter((r) => cell(r, 0))
    .map((r) => {
      const op = OPS[cell(r, cOp)];
      if (!op) throw new Error(`clause ${cell(r, 0)} has unsupported operator "${cell(r, cOp)}"`);
      const esc = cell(r, cEsc);
      const clause: PolicyClause = {
        id: cell(r, 0),
        field: cell(r, cField),
        op,
        value: normalize(cell(r, cValue)),
        anchor: cell(r, cSection),
        text: '',
      };
      if (!NO_ESCALATION.has(esc.toLowerCase())) clause.escalation = esc;
      return clause;
    });
}

/**
 * Capability table: capability -> holders' accountIds and display names.
 * Only @mentions grant the capability (`ids`); a plain-text cell ("Treasury Principal Committee")
 * just names who to escalate to, so a solo judge's own Approved comment never endorses a violation.
 */
export function parseCapabilities(page: AdfNode): Record<string, { ids: string[]; names: string[] }> {
  const caps: Record<string, { ids: string[]; names: string[] }> = {};
  for (const r of findTable(page, 'Capability') ?? []) {
    if (!cell(r, 0)) continue;
    const mentioned = mentionNames(r[1] ?? {});
    const plain = cell(r, 1)
      .split(/[,\n]/)
      .map((x) => x.trim())
      .filter((x) => !NO_ESCALATION.has(x.toLowerCase()));
    caps[cell(r, 0)] = { ids: mentionIds(r[1] ?? {}), names: mentioned.length > 0 ? mentioned : plain };
  }
  return caps;
}

/** Jira returns `...-0500`; make it ISO-8601 (`-05:00`) so Date.parse is reliable. */
export function parseJiraTime(s: string): number {
  return Date.parse(s.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
}

export function pageIdFromUrl(url: string): string | null {
  const tiny = url.match(/\/wiki\/x\/([A-Za-z0-9_-]+)/)?.[1];
  if (tiny) return tinyLinkPageId(tiny);
  return url.match(/\/pages\/(?:edit(?:-v2)?\/)?(\d+)/)?.[1] ?? url.match(/[?&]pageId=(\d+)/)?.[1] ?? null;
}

/** Confluence `/wiki/x/<tiny>` short links are base64url (`-`→`/`, `_`→`+`, trailing `A`/`=` trimmed) of the little-endian page id. */
export function tinyLinkPageId(tiny: string): string | null {
  const b64 = tiny.replace(/-/g, '/').replace(/_/g, '+');
  let bytes: string;
  try {
    bytes = atob(b64 + 'A'.repeat((4 - (b64.length % 4)) % 4)); // padding with A only adds zero high bytes
  } catch {
    return null;
  }
  let id = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) id = id * 256n + BigInt(bytes.charCodeAt(i));
  return id > 0n ? id.toString() : null;
}

/** SPEC §4: the first Confluence page link in the issue (remote links, then description links). */
export function findPageId(remotelinks: unknown, description: AdfNode): string | null {
  for (const l of Array.isArray(remotelinks) ? remotelinks : []) {
    const id = pageIdFromUrl(String(l?.object?.url ?? '')) ?? pageIdFromUrl(String(l?.globalId ?? ''));
    if (id) return id;
  }
  const stack: unknown[] = [description];
  while (stack.length) {
    const cur = stack.shift();
    if (!cur || typeof cur !== 'object') continue;
    const rec = cur as Record<string, unknown>;
    for (const k of ['href', 'url']) {
      const id = typeof rec[k] === 'string' ? pageIdFromUrl(rec[k] as string) : null;
      if (id) return id;
    }
    stack.push(...Object.values(rec));
  }
  return null;
}

export interface JiraComment {
  author?: { accountId?: string; displayName?: string };
  created: string;
  body?: AdfNode;
}
export interface JiraIssue {
  key: string;
  fields: {
    summary?: string;
    description?: AdfNode | null;
    labels?: string[];
    reporter?: { accountId?: string; displayName?: string };
    project?: { name?: string };
    comment?: { comments?: JiraComment[]; total?: number };
  };
}
export interface ConfluencePage {
  id: string;
  title: string;
  version: { number: number; createdAt: string };
  body?: { atlas_doc_format?: { value?: string | AdfNode } };
  _links?: { webui?: string; base?: string };
}

export function pageAdf(page: ConfluencePage): AdfNode {
  const v = page.body?.atlas_doc_format?.value;
  return typeof v === 'string' ? (JSON.parse(v) as AdfNode) : (v ?? {});
}

// "Approved" must stand alone: "Approved." / "Approved, ship it" / "Approved — notes" / "Approved" + new line count;
// "Approved? No" / "Approved for staging only" do not.
const APPROVED_RE = /^\s*approved[ \t]*(?:[.!,:;—–-]|\r?\n|$)/i;
const REVOKED_RE = /^\s*(?:revoked|rejected|withdrawn|not approved)\b/i;

/**
 * One decision per author: their latest Approved / Revoked comment wins, so a re-approval replaces an
 * older one and a revocation removes it. The reporter's own approval never carries escalation
 * capabilities: a requester may sign an in-policy release but cannot endorse their own violation.
 */
export function parseApprovals(
  issue: JiraIssue,
  versions: PolicyVersion[],
  caps: Record<string, { ids: string[] }>,
): Approval[] {
  const escalationCaps = escalationCapsOf(versions);
  const reporterId = issue.fields.reporter?.accountId;
  const latest = new Map<string, Approval | null>();
  const comments = [...(issue.fields.comment?.comments ?? [])].sort(
    (a, b) => parseJiraTime(a.created) - parseJiraTime(b.created),
  );
  for (const c of comments) {
    const text = nodeText(c.body);
    const approved = APPROVED_RE.test(text);
    if (!approved && !REVOKED_RE.test(text)) continue;
    const id = c.author?.accountId ?? '';
    const name = c.author?.displayName ?? 'Unknown approver';
    if (!approved) {
      latest.set(id || name, null);
      continue;
    }
    const at = parseJiraTime(c.created);
    const selfApproval = Boolean(id && reporterId && id === reporterId);
    latest.set(id || name, {
      approver: name,
      group: '',
      approvedAt: new Date(at).toISOString(),
      policyVersion: Math.max(0, ...versions.filter((v) => Date.parse(v.publishedAt) <= at).map((v) => v.version)),
      capabilities: Object.entries(caps)
        .filter(([cap, h]) => id && h.ids.includes(id) && !(selfApproval && escalationCaps.has(cap)))
        .map(([cap]) => cap),
    });
  }
  return [...latest.values()].filter((a): a is Approval => a !== null);
}

/** D+ capabilities that endorse an escalation on the current policy version. */
function escalationCapsOf(versions: PolicyVersion[]): Set<string> {
  const current = versions[versions.length - 1];
  return new Set((current?.clauses ?? []).flatMap((c) => (c.escalation ? [`D+:${c.escalation}`] : [])));
}

export type Assembled =
  | { request: ApprovalRequest; policy: PolicyDoc; policyPageUrl?: string }
  | { fallbackReason: string };

/**
 * Map raw Jira + Confluence responses to the frozen contract.
 * `pages` holds the current page plus any historical versions, each with an ADF body.
 */
export function assemble(issue: JiraIssue, pages: ConfluencePage[]): Assembled {
  const description = issue.fields.description ?? {};
  const sorted = [...pages].sort((a, b) => a.version.number - b.version.number);
  const current = sorted[sorted.length - 1];
  if (!current) return { fallbackReason: 'no linked Confluence policy page' };

  const versions: PolicyVersion[] = [];
  for (const p of sorted) {
    let clauses: PolicyClause[] | null;
    try {
      clauses = parseClauses(pageAdf(p));
    } catch (e) {
      if (p !== current) {
        // a malformed historical version is kept with no clauses (never fatal), so approvals on it still map to it
        versions.push({ version: p.version.number, publishedAt: p.version.createdAt, clauses: [] });
        continue;
      }
      return { fallbackReason: e instanceof Error ? e.message : String(e) };
    }
    if (clauses === null && p === current) {
      return {
        fallbackReason:
          'policy page has no "Clause | Field | Operator | Value | Escalation | Section" table (Escalation & Section optional)',
      };
    }
    versions.push({ version: p.version.number, publishedAt: p.version.createdAt, clauses: clauses ?? [] });
  }

  const currentAdf = pageAdf(current);
  const caps = parseCapabilities(currentAdf);
  const capabilityGrants: Record<string, string[]> = {};
  const escalationCaps = escalationCapsOf(versions);
  const reporterName = issue.fields.reporter?.displayName;
  // The requester can't endorse their own override, so "who can approve" must not name them for one.
  for (const [cap, h] of Object.entries(caps)) {
    capabilityGrants[cap] = escalationCaps.has(cap) ? h.names.filter((n) => n !== reporterName) : h.names;
  }

  const approvals = parseApprovals(issue, versions, caps);

  const webui = current._links?.webui ?? '';
  return {
    request: {
      key: issue.key,
      title: issue.fields.summary ?? issue.key,
      product: 'jira',
      requester: {
        displayName: issue.fields.reporter?.displayName ?? '',
        team: issue.fields.project?.name ?? '',
      },
      payload: parsePayload(description),
      citedClauseIds: parseCites(description),
      labels: parseLabelSet(issue.fields.labels ?? []),
      destination: parseLabelSet([nodeText({ content: findTable(currentAdf, 'Release target')?.flat() })]),
      approvals,
    },
    policy: {
      pageId: current.id,
      title: current.title,
      spaceKey: webui.match(/\/spaces\/([^/]+)/)?.[1] ?? '',
      versions,
      capabilityGrants,
    },
    policyPageUrl: current._links?.base && webui ? `${current._links.base}${webui}` : undefined,
  };
}
