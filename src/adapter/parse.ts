// Pure ADF -> SPEC §4 Live Adapter mapping. No @forge/* imports: tested offline on docs/probes/cp2-adf/*.json.
import type {
  Approval,
  ApprovalRequest,
  ClauseOp,
  LabelSet,
  PolicyClause,
  PolicyDoc,
  PolicyGovernance,
  PolicyVersion,
  Scalar,
} from "../engine/contracts";

export interface AdfNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}
type Row = AdfNode[];

/** SPEC §4 + #10 locale guard: trim, strip `$` `USD` `%`; strip `,` only when grouped as thousands so comma-decimals fail closed. */
export function normalize(cell: string): Scalar {
  const s = cell.replace(/\u200b/g, "").trim();
  const unitless = s.replace(/[$%]|\bUSD\b/gi, "").trim();
  const thousandsGrouped = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(unitless);
  const stripped = thousandsGrouped ? unitless.replace(/,/g, "") : unitless;
  // Empty after stripping (e.g. "USD"), comma-decimals ("7,5"), and radix prefixes (0x10) stay strings.
  if (
    stripped !== "" &&
    !stripped.includes(",") &&
    !/^0[xob]/i.test(stripped) &&
    Number.isFinite(Number(stripped))
  ) {
    return Number(stripped);
  }
  return s;
}

function renderNodeText(n: AdfNode | undefined, skipQuoted: boolean): string {
  if (!n) return "";
  if (skipQuoted && (n.type === "blockquote" || n.type === "codeBlock")) return "";
  if (n.type === "text") return n.text ?? "";
  if (n.type === "mention") return String(n.attrs?.text ?? "");
  if (n.type === "status") return String(n.attrs?.text ?? "");
  if (n.type === "date") {
    const raw = n.attrs?.timestamp;
    const ms = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : String(raw ?? "");
  }
  if (n.type === "hardBreak") return "\n";
  const inner = (n.content ?? []).map((c) => renderNodeText(c, skipQuoted)).join("");
  return n.type === "paragraph" || n.type === "heading" ? `${inner}\n` : inner;
}

export function nodeText(n: AdfNode | undefined): string {
  return renderNodeText(n, false);
}

/** Comment-decision extraction ignores blockquotes and codeBlocks so quoted text cannot spoof approval. */
export function decisionText(n: AdfNode | undefined): string {
  return renderNodeText(n, true);
}

interface MentionInfo {
  id: string;
  name: string;
}

function extractMentions(n: AdfNode, userNames?: Record<string, string>): MentionInfo[] {
  const out: MentionInfo[] = [];
  if (n.type === "mention" && typeof n.attrs?.id === "string") {
    const id = n.attrs.id;
    const textName = typeof n.attrs?.text === "string" ? n.attrs.text.replace(/^@/, "").trim() : "";
    const resolved = userNames && Object.hasOwn(userNames, id) ? (userNames[id] ?? "").trim() : "";
    out.push({ id, name: textName || resolved || "Unknown user" });
  }
  for (const c of n.content ?? []) {
    out.push(...extractMentions(c, userNames));
  }
  return out;
}

/** Deduplicated accountIds from Capability-table mention nodes that lack a non-empty `attrs.text`. */
export function unresolvedMentionIds(page: AdfNode): string[] {
  const ids = new Set<string>();
  const walk = (n: AdfNode) => {
    if (n.type === "mention" && typeof n.attrs?.id === "string" && n.attrs.id) {
      const textName =
        typeof n.attrs?.text === "string" ? n.attrs.text.replace(/^@/, "").trim() : "";
      if (!textName && !UNSAFE_OBJECT_KEYS.has(n.attrs.id)) ids.add(n.attrs.id);
    }
    for (const c of n.content ?? []) walk(c);
  };
  for (const r of findTable(page, "Capability") ?? []) {
    if (r[1]) walk(r[1]);
  }
  return [...ids];
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/&amp;/gi, "&");
}

/** Extract `accountId -> displayName` pairs from Confluence Cloud `body-format=view` rendered mention links. */
export function parseViewMentionNames(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re =
    /<(?:a|span)\b[^>]*\bdata-account-id=(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/(?:a|span)>/gi;
  for (const m of html.matchAll(re)) {
    const id = (m[1] || m[2] || "").trim();
    if (!id || UNSAFE_OBJECT_KEYS.has(id)) continue;
    const name = decodeHtmlEntities(m[3].replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^@/, "")
      .trim();
    if (name && name !== id) out[id] = name;
  }
  return out;
}

function* tables(n: AdfNode): Generator<AdfNode> {
  if (n.type === "table") yield n;
  else for (const c of n.content ?? []) yield* tables(c);
}

/** Header row (lowercased) and body rows of the first table, in document order, whose header row's first cell is `firstHeader`. */
function findTableWithHeader(
  doc: AdfNode,
  firstHeader: string,
): { header: string[]; rows: Row[] } | null {
  for (const t of tables(doc)) {
    const rows = (t.content ?? []).map((r) => r.content ?? []);
    if (
      rows.length > 0 &&
      nodeText(rows[0][0]).trim().toLowerCase() === firstHeader.toLowerCase()
    ) {
      return { header: rows[0].map((c) => nodeText(c).trim().toLowerCase()), rows: rows.slice(1) };
    }
  }
  return null;
}

export function findTable(doc: AdfNode, firstHeader: string): Row[] | null {
  return findTableWithHeader(doc, firstHeader)?.rows ?? null;
}

const cell = (r: Row, i: number) => (i >= 0 ? nodeText(r[i]).trim() : "");

const UNSAFE_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const RESERVED_PAYLOAD_KEYS = new Set([
  "cites",
  "http",
  "https",
  "mailto",
  "sec",
  "int",
  "seed",
  "note",
  "notes",
  "summary",
  "policy",
  "link",
  "url",
  "reason",
  "status",
  "background",
  "context",
  "description",
]);
const PLAIN_KV_RE = /^\s*(?:[-*•]\s*)?([a-zA-Z][a-zA-Z0-9_ ]{1,40})\s*[:=]\s*(.+?)\s*$/;

function toFieldKey(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^[a-zA-Z][a-zA-Z0-9_]{1,40}$/.test(trimmed)) return trimmed;
  const words = trimmed.split(/\s+/);
  if (words.length > 3) return null;
  const snake = words
    .join("_")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
  return /^[a-z][a-z0-9_]{1,40}$/.test(snake) ? snake : null;
}

export function parsePayload(description: AdfNode): Record<string, Scalar> {
  const payload: Record<string, Scalar> = {};
  // Forgiving <60s onboarding path: allow plain `field: value` / `field = value` lines before table overrides.
  for (const line of nodeText(description).split(/\r?\n/)) {
    const match = line.match(PLAIN_KV_RE);
    if (!match) continue;
    const [, rawKey, rawVal] = match;
    if (rawVal.startsWith("//") || /^https?:\/\//i.test(rawVal)) continue;
    const key = toFieldKey(rawKey);
    if (!key || RESERVED_PAYLOAD_KEYS.has(key.toLowerCase()) || UNSAFE_OBJECT_KEYS.has(key))
      continue;
    payload[key] = normalize(rawVal);
  }
  for (const r of findTable(description, "Field") ?? []) {
    const fieldKey = cell(r, 0);
    const rawVal = cell(r, 1);
    if (fieldKey && rawVal !== "" && !UNSAFE_OBJECT_KEYS.has(fieldKey)) {
      payload[fieldKey] = normalize(rawVal);
    }
  }
  return payload;
}

function extractNativeScalar(val: unknown): Scalar | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") return normalize(val);
  if (val && typeof val === "object" && !Array.isArray(val)) {
    const rec = val as Record<string, unknown>;
    if (typeof rec.value === "string" && rec.value.trim() !== "") return normalize(rec.value);
    if (typeof rec.name === "string" && rec.name.trim() !== "") return normalize(rec.name);
  }
  if (Array.isArray(val) && val.length === 1) {
    return extractNativeScalar(val[0]);
  }
  return null;
}

/**
 * Hydrate Jira custom fields (`customfield_*` mapped via `issue.names`) and standard Jira fields
 * explicitly referenced by policy clauses (`priority`, `issue_type`, `status`, `due_date`, `components`).
 */
export function parseNativeFields(
  issue: JiraIssue,
  clauseFields?: Set<string>,
): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  const f = issue.fields as Record<string, unknown>;
  const names = issue.names ?? {};

  for (const [fieldId, rawVal] of Object.entries(f)) {
    if (!fieldId.startsWith("customfield_")) continue;
    const human = names[fieldId];
    if (!human) continue;
    const key = human
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!key || RESERVED_PAYLOAD_KEYS.has(key)) continue;
    const scalar = extractNativeScalar(rawVal);
    if (scalar !== null) out[key] = scalar;
  }

  if (clauseFields) {
    const std: Record<string, unknown> = {
      priority: issue.fields.priority,
      issue_type: issue.fields.issuetype,
      status: issue.fields.status,
      due_date: issue.fields.duedate,
      components:
        Array.isArray(issue.fields.components) && issue.fields.components.length > 0
          ? issue.fields.components
              .map((c) => c.name)
              .filter(Boolean)
              .join(", ")
          : undefined,
    };
    for (const [k, rawVal] of Object.entries(std)) {
      if (!clauseFields.has(k)) continue;
      const scalar = extractNativeScalar(rawVal);
      if (scalar !== null) out[k] = scalar;
    }
  }
  return out;
}

export function parseCites(description: AdfNode): string[] {
  const ids: string[] = [];
  for (const m of nodeText(description).matchAll(/Cites:\s*([^\n]+)/gi)) {
    for (const raw of m[1].split(/[,;]+/)) {
      const id = raw.trim().replace(/[.)]+$/, "");
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/** `sec:<tag>` / `int:<tag>` tokens from labels or free text. Requires delimiter before prefix so `not-sec:foo` never matches. */
export function parseLabelSet(tokens: string[]): LabelSet {
  const set: LabelSet = { secrecy: [], integrity: [] };
  for (const m of tokens.join(" ").matchAll(/(?:^|[\s,;])(sec|int):([\w.-]+)/g)) {
    const list = m[1] === "sec" ? set.secrecy : set.integrity;
    if (!list.includes(m[2])) list.push(m[2]);
  }
  return set;
}

const OPS: Record<string, ClauseOp> = {
  "<=": "<=",
  "≤": "<=",
  "<": "<",
  ">=": ">=",
  "≥": ">=",
  ">": ">",
  "==": "==",
  "=": "==",
  "!=": "!=",
  "≠": "!=",
};
const NO_ESCALATION = new Set(["", "-", "—", "–", "none"]);

/** Clause table -> clauses; `null` if the version has no non-empty clause table; throws on a malformed row. */
export function parseClauses(page: AdfNode): PolicyClause[] | null {
  const table = findTableWithHeader(page, "Clause");
  if (!table) return null;
  const nonEmptyRows = table.rows.filter((r) => cell(r, 0));
  if (nonEmptyRows.length === 0) return null;

  // Columns by header name, so a table without Escalation never reads Section as an escalation tag.
  const col = (prefixes: string[], fallback: number) => {
    const i = table.header.findIndex((h) => prefixes.some((p) => h === p || h.startsWith(p)));
    return i >= 0 ? i : fallback;
  };
  const [cField, cOp, cValue, cEsc, cSection] = [
    col(["field"], 1),
    col(["operator", "op"], 2),
    col(["value"], 3),
    col(["escalation"], -1),
    col(["section"], -1),
  ];

  const byId = new Map<string, PolicyClause>();
  for (const r of nonEmptyRows) {
    const id = cell(r, 0);
    const op = OPS[cell(r, cOp)];
    if (!op) throw new Error(`clause ${id} has unsupported operator "${cell(r, cOp)}"`);
    const esc = cell(r, cEsc);
    const clause: PolicyClause = {
      id,
      field: cell(r, cField),
      op,
      value: normalize(cell(r, cValue)),
      anchor: cell(r, cSection),
      text: "",
    };
    if (!NO_ESCALATION.has(esc.toLowerCase())) clause.escalation = esc;
    // a pasted duplicate row would silently drop a rule; fail closed instead
    if (byId.has(id)) throw new Error(`clause ${id} appears twice in the policy table`);
    byId.set(id, clause);
  }
  return [...byId.values()];
}

export interface CapabilityHolders {
  ids: string[];
  names: string[];
  mentions: MentionInfo[];
  plainNames: string[];
}

/**
 * Capability table: capability -> holders' accountIds and display names.
 * Only @mentions grant the capability (`ids`); a plain-text cell ("Treasury Principal Committee")
 * just names who to escalate to, so a solo judge's own Approved comment never endorses a violation.
 */
export function parseCapabilities(
  page: AdfNode,
  userNames?: Record<string, string>,
): Record<string, CapabilityHolders> {
  const caps: Record<string, CapabilityHolders> = {};
  for (const r of findTable(page, "Capability") ?? []) {
    const cap = cell(r, 0);
    if (!cap || UNSAFE_OBJECT_KEYS.has(cap)) continue;
    const holderCell = r[1] ?? {};
    const mentions = extractMentions(holderCell, userNames);
    const plain = cell(r, 1)
      .split(/[,\n]/)
      .map((x) => x.trim())
      .filter((x) => x && !x.startsWith("@") && !NO_ESCALATION.has(x.toLowerCase()));

    const existing = Object.hasOwn(caps, cap)
      ? caps[cap]
      : { ids: [], names: [], mentions: [], plainNames: [] };
    for (const m of mentions) {
      if (!existing.ids.includes(m.id)) existing.ids.push(m.id);
      if (!existing.mentions.some((x) => x.id === m.id)) existing.mentions.push(m);
      if (!existing.names.includes(m.name)) existing.names.push(m.name);
    }
    for (const p of plain) {
      if (!existing.plainNames.includes(p)) existing.plainNames.push(p);
      if (!existing.names.includes(p)) existing.names.push(p);
    }
    caps[cap] = existing;
  }
  return caps;
}

/** Jira returns `...-0500`; make it ISO-8601 (`-05:00`) so Date.parse is reliable. Returns NaN if unparseable. */
export function parseJiraTime(s: string): number {
  return Date.parse(s.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
}

export function pageIdFromUrl(url: string): string | null {
  const tiny = url.match(/\/wiki\/x\/([A-Za-z0-9_-]+)/)?.[1];
  if (tiny) return tinyLinkPageId(tiny);
  return (
    url.match(/\/pages\/(?:edit(?:-v2)?\/)?(\d+)/)?.[1] ??
    url.match(/[?&]pageId=(\d+)/)?.[1] ??
    null
  );
}

export function isConfluenceUrl(url: string): boolean {
  return /^https:\/\/[^\s<>"']+\/wiki\//i.test(url);
}

/** Confluence `/wiki/x/<tiny>` short links are base64url (`-`->`/`, `_`->`+`, trailing `A`/`=` trimmed) of the little-endian page id. */
export function tinyLinkPageId(tiny: string): string | null {
  const b64 = tiny.replace(/-/g, "/").replace(/_/g, "+");
  let bytes: string;
  try {
    bytes = atob(b64 + "A".repeat((4 - (b64.length % 4)) % 4)); // padding with A only adds zero high bytes
  } catch {
    return null;
  }
  let id = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) id = id * 256n + BigInt(bytes.charCodeAt(i));
  return id > 0n ? id.toString() : null;
}

/** Discover all candidate Confluence page IDs in priority order (Confluence remotelinks -> description links -> plain URLs). */
export function findPageIds(remotelinks: unknown, description: AdfNode): string[] {
  const ids: string[] = [];
  const push = (id: string | null) => {
    if (id && !ids.includes(id)) ids.push(id);
  };

  const links = Array.isArray(remotelinks) ? remotelinks : [];
  // Pass 1: explicit Confluence remote links
  for (const l of links) {
    const rec = l as {
      application?: { type?: string };
      object?: { url?: string };
      globalId?: string;
    };
    const url = String(rec?.object?.url ?? "");
    const gid = String(rec?.globalId ?? "");
    if (
      rec?.application?.type === "com.atlassian.confluence" ||
      isConfluenceUrl(url) ||
      gid.includes("pageId=")
    ) {
      push(pageIdFromUrl(url) ?? pageIdFromUrl(gid));
    }
  }
  // Pass 2: ADF href/url links inside Jira description
  const stack: unknown[] = [description];
  while (stack.length) {
    const cur = stack.shift();
    if (!cur || typeof cur !== "object") continue;
    const rec = cur as Record<string, unknown>;
    for (const k of ["href", "url"]) {
      const v = rec[k];
      if (typeof v === "string" && isConfluenceUrl(v)) push(pageIdFromUrl(v));
    }
    stack.push(...Object.values(rec));
  }
  // Pass 3: plain-text Confluence URLs pasted without link marks
  for (const m of nodeText(description).matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    if (isConfluenceUrl(m[0])) push(pageIdFromUrl(m[0]));
  }
  return ids;
}

/** SPEC §4: the first Confluence page link in the issue (remote links, then description links). */
export function findPageId(remotelinks: unknown, description: AdfNode): string | null {
  return findPageIds(remotelinks, description)[0] ?? null;
}

export interface JiraComment {
  id?: string;
  author?: { accountId?: string; displayName?: string };
  created: string;
  updated?: string;
  body?: AdfNode;
}
export interface JiraChangelogHistory {
  created: string;
  author?: { accountId?: string; displayName?: string };
  items?: {
    field?: string;
    fieldId?: string;
    fromString?: string | null;
    toString?: string | null;
  }[];
}
export interface JiraIssue {
  key: string;
  names?: Record<string, string>;
  changelog?: { histories?: JiraChangelogHistory[]; total?: number };
  fields: {
    summary?: string;
    description?: AdfNode | null;
    labels?: string[];
    reporter?: { accountId?: string; displayName?: string };
    project?: { key?: string; name?: string; projectTypeKey?: string };
    issuetype?: { name?: string };
    priority?: { name?: string };
    status?: { name?: string };
    duedate?: string | null;
    components?: { name?: string }[];
    comment?: { comments?: JiraComment[]; total?: number };
    [key: string]: unknown;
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
  return typeof v === "string" ? (JSON.parse(v) as AdfNode) : (v ?? {});
}

// "Approved" must stand alone and not contain a negation/hold on the opening line or revocation on later lines.
const APPROVED_RE = /^\s*approved[ \t]*(?:[.!,:;—–-]|\r?\n|$)/i;
const NEGATED_APPROVAL_RE =
  /(?:\bno\b(?![ \t]+(?:(?:further|other|remaining|open|additional|pending)[ \t]+)?(?:concerns?|issues?|objections?|blockers?|questions?|problems?|changes?|comments?|items?)\b)|(?<!\b(?:nothing|no|none|zero)[ \t]+)\bpending\b|\b(?:not|false|hold|reject(?:ed)?|revok(?:e|ed)|withdrawn|do not|don't|cannot|can't|conditional)\b)/i;
const REVOKED_RE = /^\s*(?:revoked|rejected|withdrawn|not approved)\b/i;

export function effectiveCommentTime(c: JiraComment): number {
  const created = parseJiraTime(c.created);
  const updated = c.updated ? parseJiraTime(c.updated) : NaN;
  const cMs = Number.isFinite(created) ? created : 0;
  const uMs = Number.isFinite(updated) ? updated : 0;
  return Math.max(cMs, uMs);
}

/** Parse governance metadata from a Confluence `Release target` table. Strict maker-checker is always enabled. */
export function parseGovernance(page: AdfNode): PolicyGovernance {
  let minApprovers = 1;
  for (const r of findTable(page, "Release target") ?? []) {
    const key = cell(r, 0).toLowerCase();
    const val = cell(r, 1).toLowerCase();
    if (key.includes("governance") && /dual[\s-]?control|four[\s-]?eyes|4[\s-]?eyes/.test(val)) {
      minApprovers = Math.max(minApprovers, 2);
    }
    if (/min[\s_-]?approvers|quorum/.test(key)) {
      const n = Number.parseInt(val, 10);
      if (Number.isFinite(n) && n >= 1 && n <= 20) {
        minApprovers = Math.max(minApprovers, n);
      }
    }
  }
  return { minApprovers, makerChecker: true };
}

export function parseDestination(page: AdfNode): LabelSet {
  const releaseRows = findTable(page, "Release target") ?? [];
  const releaseValues = releaseRows.map((r) => cell(r, 1)).filter(Boolean);
  return parseLabelSet(releaseValues);
}

export function snapshotCapabilities(
  caps: Record<string, CapabilityHolders>,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [cap, h] of Object.entries(caps)) {
    out[cap] = [...new Set([...h.ids, ...h.plainNames])].sort();
  }
  return out;
}

const PAYLOAD_CHANGELOG_FIELDS = new Set([
  "description",
  "labels",
  "remotelink",
  "remoteissuelink",
  "link",
  "issuelink",
]);

const STANDARD_CHANGELOG_ALIASES: Record<string, string> = {
  issuetype: "issue_type",
  duedate: "due_date",
  component: "components",
  components: "components",
  priority: "priority",
  status: "status",
};

/** Return the newest timestamp (ms) of any Jira changelog edit affecting payload, labels, links, or clause fields. */
export function latestPayloadEditMs(issue: JiraIssue, clauseFields: Set<string>): number {
  const histories = issue.changelog?.histories ?? [];
  if (histories.length === 0) return 0;
  const names = issue.names ?? {};
  let latest = 0;
  for (const h of histories) {
    const ts = parseJiraTime(h.created);
    if (!Number.isFinite(ts) || ts <= latest) continue;
    const touched = (h.items ?? []).some((item) => {
      const rawField = (item.field ?? "").toLowerCase().trim();
      const compactField = rawField.replace(/[^a-z0-9]+/g, "");
      const snakeField = rawField.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      if (PAYLOAD_CHANGELOG_FIELDS.has(compactField) || PAYLOAD_CHANGELOG_FIELDS.has(rawField))
        return true;
      if (clauseFields.has(snakeField) || clauseFields.has(rawField)) return true;
      const aliased =
        STANDARD_CHANGELOG_ALIASES[compactField] ??
        STANDARD_CHANGELOG_ALIASES[rawField] ??
        (item.fieldId ? STANDARD_CHANGELOG_ALIASES[item.fieldId.toLowerCase()] : undefined);
      if (aliased && clauseFields.has(aliased)) return true;
      if (item.fieldId && names[item.fieldId]) {
        const mapped = names[item.fieldId]
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "");
        if (clauseFields.has(mapped)) return true;
      }
      return false;
    });
    if (touched) latest = ts;
  }
  return latest;
}

interface ApprovalDecisionResult {
  approvals: Approval[];
  selfApprovalBlocked: boolean;
  tamperedApprovers: string[];
}

function parseApprovalDecisions(
  issue: JiraIssue,
  versions: PolicyVersion[],
  caps: Record<string, { ids: string[] }>,
  latestEditMs = 0,
): ApprovalDecisionResult {
  const reporterId = issue.fields.reporter?.accountId;
  const latest = new Map<string, Approval | null>();
  const tamperedByKey = new Map<string, string>();
  const selfBlockedKeys = new Set<string>();

  const comments = [...(issue.fields.comment?.comments ?? [])].sort(
    (a, b) => effectiveCommentTime(a) - effectiveCommentTime(b),
  );

  for (const c of comments) {
    const text = decisionText(c.body);
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const firstLine = lines[0] ?? "";
    const revoked = REVOKED_RE.test(firstLine) || lines.slice(1).some((l) => REVOKED_RE.test(l));
    const approved =
      !revoked && APPROVED_RE.test(firstLine) && lines.every((l) => !NEGATED_APPROVAL_RE.test(l));
    if (!approved && !revoked) continue;

    const id = c.author?.accountId ?? "";
    const name = c.author?.displayName ?? "Unknown approver";
    const authorKey = id || name;
    if (!approved) {
      latest.set(authorKey, null);
      tamperedByKey.delete(authorKey);
      selfBlockedKeys.delete(authorKey);
      continue;
    }

    // Strict Maker-Checker (no relaxation): the ticket reporter can never approve their own request.
    if (id && reporterId && id === reporterId) {
      selfBlockedKeys.add(authorKey);
      tamperedByKey.delete(authorKey);
      latest.set(authorKey, null);
      continue;
    }

    const at = effectiveCommentTime(c);
    // TOCTOU protection: invalidate approvals posted before the latest Jira payload/field/link edit.
    if (at > 0 && latestEditMs > 0 && at < latestEditMs) {
      tamperedByKey.set(authorKey, name);
      latest.set(authorKey, null);
      continue;
    }

    tamperedByKey.delete(authorKey);
    latest.set(authorKey, {
      approver: name,
      ...(id ? { approverId: id } : {}),
      group: "",
      approvedAt: at > 0 ? new Date(at).toISOString() : "",
      policyVersion:
        at > 0
          ? Math.max(
              0,
              ...versions.filter((v) => Date.parse(v.publishedAt) <= at).map((v) => v.version),
            )
          : 0,
      capabilities: Object.entries(caps)
        .filter(([, h]) => id && h.ids.includes(id))
        .map(([cap]) => cap),
    });
  }
  return {
    approvals: [...latest.values()].filter((a): a is Approval => a !== null),
    selfApprovalBlocked: selfBlockedKeys.size > 0,
    tamperedApprovers: [...tamperedByKey.values()],
  };
}

/**
 * One decision per author using max(created, updated); strict Maker-Checker excludes reporter self-approvals;
 * changelog TOCTOU invalidates approvals predating payload/field edits.
 */
export function parseApprovals(
  issue: JiraIssue,
  versions: PolicyVersion[],
  caps: Record<string, { ids: string[] }>,
  latestEditMs = 0,
): Approval[] {
  return parseApprovalDecisions(issue, versions, caps, latestEditMs).approvals;
}

/** D+ capabilities that endorse an escalation on the current policy version. */
export function escalationCapsOf(versions: PolicyVersion[]): Set<string> {
  const current = versions[versions.length - 1];
  return new Set(
    (current?.clauses ?? []).flatMap((c) => (c.escalation ? [`D+:${c.escalation}`] : [])),
  );
}

/** Project capability grant display names, optionally excluding a reporter under strict Maker-Checker. */
export function deriveCapabilityGrants(
  caps: Record<string, CapabilityHolders>,
  opts?: { excludeAccountId?: string; escalationCaps?: ReadonlySet<string> },
): { capabilityGrants: Record<string, string[]>; selfOverrideSuppressed: boolean } {
  const capabilityGrants: Record<string, string[]> = {};
  const excludeId = opts?.excludeAccountId;
  let selfOverrideSuppressed = false;
  for (const [cap, h] of Object.entries(caps)) {
    if (excludeId && h.ids.includes(excludeId)) {
      if (opts.escalationCaps?.has(cap)) selfOverrideSuppressed = true;
      const mentions = h.mentions.filter((m) => m.id !== excludeId).map((m) => m.name);
      capabilityGrants[cap] = [...new Set([...mentions, ...h.plainNames])];
    } else {
      capabilityGrants[cap] = h.names;
    }
  }
  return { capabilityGrants, selfOverrideSuppressed };
}

/** Deduplicated clause escalations whose `D+:<escalation>` capability has no declared holders. */
export function findOrphanedEscalations(
  clauses: PolicyClause[],
  caps: Record<string, CapabilityHolders>,
): string[] {
  return [
    ...new Set(
      clauses
        .filter((c) => {
          if (!c.escalation) return false;
          const entry = caps[`D+:${c.escalation}`];
          return !entry || (entry.ids.length === 0 && entry.plainNames.length === 0);
        })
        .map((c) => c.escalation as string),
    ),
  ];
}

export type Assembled =
  | {
      request: ApprovalRequest;
      policy: PolicyDoc;
      policyPageUrl?: string;
      selfOverrideSuppressed?: boolean;
      selfApprovalBlocked?: boolean;
      tamperedApprovers?: string[];
      orphanedEscalations?: string[];
    }
  | { fallbackReason: string };

/**
 * Map raw Jira + Confluence responses to the frozen contract.
 * `pages` holds the current page plus any historical versions, each with an ADF body.
 */
export const NO_CLAUSE_TABLE =
  'policy page has no "Clause | Field | Operator | Value | Escalation | Section" table (Escalation & Section optional)';

/**
 * Build the effective issue payload: description key-values overridden by native Jira fields,
 * with non-USD currency guard preventing raw EUR/GBP numbers from matching `*_usd` caps.
 */
export function buildIssuePayload(
  issue: JiraIssue,
  clauseFields: Set<string>,
): Record<string, Scalar> {
  const description = issue.fields.description ?? {};
  // native Jira fields win: a free-text description line must not override the structured value approvers see
  const payload: Record<string, Scalar> = {
    ...parsePayload(description),
    ...parseNativeFields(issue, clauseFields),
  };

  // Non-USD currency guard: prevent raw EUR/GBP amounts from being compared numerically against *_usd caps.
  const currencyEntry = Object.entries(payload).find(([k]) => k.toLowerCase() === "currency");
  const rawCurrency = currencyEntry?.[1];
  if (rawCurrency !== undefined) {
    const code = String(rawCurrency).trim().toUpperCase();
    if (code && code !== "USD") {
      for (const [k, v] of Object.entries(payload)) {
        if (/_usd$/i.test(k) && typeof v === "number") {
          payload[k] = `${code} ${v}`;
        }
      }
    }
  }
  return payload;
}

export interface AssembleOptions {
  /** Pre-parsed ADF for the current (highest-version) page so pageAdf(current) is not parsed twice. */
  currentAdf?: AdfNode;
  /** Pre-parsed clauses for the current page when already validated before calling assemble. */
  currentClauses?: PolicyClause[];
  /** Metadata-only stubs for unfetched older versions so policy.versions ordering and approval mapping stay intact. */
  versionStubs?: { version: number; publishedAt: string }[];
}

export function assemble(
  issue: JiraIssue,
  pages: ConfluencePage[],
  userNames?: Record<string, string>,
  opts?: AssembleOptions,
): Assembled {
  const description = issue.fields.description ?? {};
  const sorted = [...pages].sort((a, b) => a.version.number - b.version.number);
  const current = sorted[sorted.length - 1];
  if (!current) return { fallbackReason: "no linked Confluence policy page" };

  const webui = current._links?.webui ?? "";
  const spaceKey = webui.match(/\/spaces\/([^/]+)/)?.[1] ?? "";
  if (spaceKey.startsWith("~")) {
    return {
      fallbackReason:
        "personal Confluence spaces (~*) cannot govern Jira approvals; move the policy to a shared governance space",
    };
  }

  const versions: PolicyVersion[] = [];
  let caps: Record<string, CapabilityHolders> = {};
  let destination: LabelSet = { secrecy: [], integrity: [] };
  for (const p of sorted) {
    const isCurrent = p === current;
    let adf: AdfNode;
    let clauses: PolicyClause[] | null;
    try {
      adf = isCurrent && opts?.currentAdf ? opts.currentAdf : pageAdf(p);
      clauses =
        isCurrent && opts?.currentClauses !== undefined ? opts.currentClauses : parseClauses(adf);
    } catch (e) {
      if (!isCurrent) {
        // a malformed historical version is kept with no clauses (never fatal), so approvals on it still map to it
        versions.push({ version: p.version.number, publishedAt: p.version.createdAt, clauses: [] });
        continue;
      }
      return { fallbackReason: e instanceof Error ? e.message : String(e) };
    }
    if (clauses === null && isCurrent) {
      return { fallbackReason: NO_CLAUSE_TABLE };
    }
    const verCaps = parseCapabilities(adf, userNames);
    const verDest = parseDestination(adf);
    if (isCurrent) {
      caps = verCaps;
      destination = verDest;
    }
    versions.push({
      version: p.version.number,
      publishedAt: p.version.createdAt,
      clauses: clauses ?? [],
      capabilitySnapshot: snapshotCapabilities(verCaps),
      destinationSnapshot: verDest,
      governance: parseGovernance(adf),
    });
  }

  if (opts?.versionStubs && opts.versionStubs.length > 0) {
    const existingNums = new Set(versions.map((v) => v.version));
    for (const stub of opts.versionStubs) {
      if (!existingNums.has(stub.version) && stub.version < current.version.number) {
        existingNums.add(stub.version);
        versions.push({
          version: stub.version,
          publishedAt: stub.publishedAt,
          clauses: [],
        });
      }
    }
    versions.sort((a, b) => a.version - b.version);
  }

  // Strict Maker-Checker: exclude the reporter from eligible approvers on all capabilities.
  const { capabilityGrants, selfOverrideSuppressed } = deriveCapabilityGrants(caps, {
    excludeAccountId: issue.fields.reporter?.accountId,
    escalationCaps: escalationCapsOf(versions),
  });

  const currentClauses = versions[versions.length - 1]?.clauses ?? [];
  const orphanedEscalations = findOrphanedEscalations(currentClauses, caps);

  const clauseFields = new Set(currentClauses.map((c) => c.field));
  const latestEditMs = latestPayloadEditMs(issue, clauseFields);
  const decisions = parseApprovalDecisions(issue, versions, caps, latestEditMs);

  // Zero-prefix secrecy labels: plain Jira labels matching a declared `D-:<tag>` promote to `labels.secrecy`.
  const rawLabels = issue.fields.labels ?? [];
  const labels = parseLabelSet(rawLabels);
  const lowerLabels = new Set(rawLabels.map((l) => l.toLowerCase()));
  for (const cap of Object.keys(caps)) {
    if (!cap.startsWith("D-:")) continue;
    const tag = cap.slice(3);
    if (lowerLabels.has(tag.toLowerCase()) && !labels.secrecy.includes(tag)) {
      labels.secrecy.push(tag);
    }
  }

  const payload = buildIssuePayload(issue, clauseFields);

  const isJsm =
    issue.fields.project?.projectTypeKey === "service_desk" ||
    /service\s*request|incident|change/i.test(issue.fields.issuetype?.name ?? "");

  return {
    request: {
      key: issue.key,
      title: issue.fields.summary ?? issue.key,
      product: isJsm ? "jsm" : "jira",
      requester: {
        displayName: issue.fields.reporter?.displayName ?? "",
        team: issue.fields.project?.name ?? "",
      },
      payload,
      citedClauseIds: parseCites(description),
      labels,
      destination,
      approvals: decisions.approvals,
    },
    policy: {
      pageId: current.id,
      title: current.title,
      spaceKey,
      versions,
      capabilityGrants,
    },
    policyPageUrl: current._links?.base && webui ? `${current._links.base}${webui}` : undefined,
    selfOverrideSuppressed,
    selfApprovalBlocked: decisions.selfApprovalBlocked,
    tamperedApprovers: decisions.tamperedApprovers,
    orphanedEscalations,
  };
}
