// Shared plain-language presentation formatters for Jira panel, Confluence byline, Rovo actions, and audit stamps.
import type { ClauseOp, Scalar } from "./engine/contracts";

const UPPER_ACRONYMS = new Set([
  "cfo",
  "dpo",
  "dpia",
  "eu",
  "hr",
  "id",
  "it",
  "pii",
  "po",
  "pto",
  "sla",
  "sop",
  "uk",
  "url",
  "us",
  "usd",
]);

const OPERATOR_PHRASES: Record<ClauseOp, string> = {
  "<": "less than",
  "<=": "at most",
  ">": "greater than",
  ">=": "at least",
  "==": "equal to",
  "!=": "not equal to",
};

function formatToken(token: string, capitalizeFirst: boolean): string {
  const lower = token.toLowerCase();
  if (UPPER_ACRONYMS.has(lower)) return lower.toUpperCase();
  if (capitalizeFirst) return lower.charAt(0).toUpperCase() + lower.slice(1);
  return lower;
}

/**
 * Humanize a snake_case or kebab-case field key into business-readable sentence case.
 * Trailing `_usd` / `-usd` tokens render as `(USD)`, e.g. `amount_usd` -> `Amount (USD)`.
 */
export function formatFieldLabel(field: string): string {
  const trimmed = field.trim();
  if (!trimmed) return "";
  if (!/[_-]/.test(trimmed) && /\s/.test(trimmed)) {
    return trimmed;
  }
  const rawTokens = trimmed.split(/[_-\s]+/).filter(Boolean);
  if (rawTokens.length === 0) return trimmed;

  const hasTrailingUsd =
    rawTokens.length > 1 && rawTokens[rawTokens.length - 1].toLowerCase() === "usd";
  const mainTokens = hasTrailingUsd ? rawTokens.slice(0, -1) : rawTokens;
  const formatted = mainTokens.map((tok, i) => formatToken(tok, i === 0)).join(" ");
  return hasTrailingUsd ? `${formatted} (USD)` : formatted;
}

/**
 * Format a numeric or string payload/clause scalar for display.
 * Numeric `_usd` fields render with a `$` sign and en-US thousands separators.
 */
export function formatScalar(
  field: string,
  value: Scalar | null,
  opts?: { maximumFractionDigits?: number },
): string {
  if (value === null) return "missing";
  if (typeof value === "number") {
    const numberOpts =
      opts?.maximumFractionDigits !== undefined
        ? { maximumFractionDigits: opts.maximumFractionDigits }
        : undefined;
    const isUsd = /(?:^|[_-])usd$/i.test(field.trim());
    if (isUsd) {
      const sign = value < 0 ? "-" : "";
      const absFormatted = Math.abs(value).toLocaleString("en-US", numberOpts);
      return `${sign}$${absFormatted}`;
    }
    return value.toLocaleString("en-US", numberOpts);
  }
  return value;
}

/** Convert a clause comparison operator into plain business English. */
export function formatOperatorPhrase(op: ClauseOp | string): string {
  return OPERATOR_PHRASES[op as ClauseOp] ?? op;
}

/**
 * Humanize a slugified group name (e.g. `treasury-principal-committee` -> `Treasury Principal Committee`).
 * Preserves display names that already contain spaces or non-slug characters.
 */
export function formatGroupDisplay(name: string): string {
  const trimmed = name.trim();
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(trimmed)) return trimmed;
  return trimmed
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => formatToken(word, true))
    .join(" ");
}

/**
 * Strip internal capability/label prefixes (`D+:`, `D-:`, `sec:`, `int:`) and format
 * the tag in plain Title Case (e.g. `D+:treasury-principal-override` -> `Treasury Principal Override`).
 */
export function formatCapabilityLabel(tag: string): string {
  const stripped = tag
    .trim()
    .replace(/^(?:D[+-]|sec|int):/i, "")
    .trim();
  if (!stripped) return "";
  if (!/[-_]/.test(stripped)) {
    return formatToken(stripped, true);
  }
  return stripped
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => formatToken(word, true))
    .join(" ");
}
