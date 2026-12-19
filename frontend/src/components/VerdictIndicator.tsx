import type { Verdict } from "@signet/engine";
import { useId } from "react";

export const VERDICT_LABEL: Record<Verdict, string> = {
  verified: "Verified",
  blocked: "Blocked",
  stale: "Stale",
  unverified: "Unverified",
};

export const VERDICT_ORDER: readonly Verdict[] = [
  "verified",
  "blocked",
  "stale",
  "unverified",
] as const;

interface VerdictIndicatorProps {
  verdict: Verdict;
  /** 'glyph' renders a distinct geometric icon per verdict; 'swatch' renders the matching sparkline pattern swatch. */
  variant?: "glyph" | "swatch";
  /** Render a visible text label next to the graphic instead of visually hidden screen-reader text. */
  showLabel?: boolean;
  /** Optional prefix prepended to the screen-reader-only text (e.g., ", " inside a compact button). */
  srPrefix?: string;
  className?: string;
}

function VerdictGlyph({ verdict }: { verdict: Verdict }) {
  switch (verdict) {
    case "verified":
      return (
        <svg className="sg-verdict-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path
            d="M3 8.5L6.5 12L13 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "blocked":
      return (
        <svg className="sg-verdict-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path
            d="M4 4L12 12M12 4L4 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "stale":
      return (
        <svg className="sg-verdict-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path
            d="M8 2.2L14 13H2L8 2.2Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path
            d="M8 6.2V9.3M8 11.1V11.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case "unverified":
      return (
        <svg className="sg-verdict-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle
            cx="8"
            cy="8"
            r="5.3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeDasharray="3 2"
          />
        </svg>
      );
  }
}

function VerdictSwatch({ verdict }: { verdict: Verdict }) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const blockedId = `sg-swatch-blocked-${safeId}`;
  const staleId = `sg-swatch-stale-${safeId}`;

  return (
    <svg className="sg-verdict-swatch" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      {verdict === "blocked" && (
        <defs>
          <pattern id={blockedId} width="4" height="4" patternUnits="userSpaceOnUse">
            <path
              d="M-1,1 l2,-2 M0,4 l4,-4 M3,5 l2,-2"
              className="sg-scent-pattern-stroke sg-scent-pattern-blocked"
              strokeWidth="1.25"
            />
          </pattern>
        </defs>
      )}
      {verdict === "stale" && (
        <defs>
          <pattern id={staleId} width="4" height="4" patternUnits="userSpaceOnUse">
            <circle
              cx="2"
              cy="2"
              r="1.15"
              className="sg-scent-pattern-fill sg-scent-pattern-stale"
            />
          </pattern>
        </defs>
      )}
      <rect
        x="1"
        y="1"
        width="10"
        height="10"
        rx="1.5"
        className={`sg-scent-bar sg-scent-${verdict}`}
        fill={
          verdict === "blocked"
            ? `url(#${blockedId})`
            : verdict === "stale"
              ? `url(#${staleId})`
              : undefined
        }
      />
    </svg>
  );
}

/**
 * Shared accessible verdict indicator pairing VSUP color with a distinct SVG glyph shape
 * (or matching sparkline pattern swatch) and either a visible or screen-reader-only text label.
 */
export function VerdictIndicator({
  verdict,
  variant = "glyph",
  showLabel = false,
  srPrefix = "",
  className = "",
}: VerdictIndicatorProps) {
  const label = VERDICT_LABEL[verdict];
  return (
    <span
      className={`sg-verdict-indicator sg-verdict-${verdict}${className ? ` ${className}` : ""}`}
    >
      {variant === "swatch" ? (
        <VerdictSwatch verdict={verdict} />
      ) : (
        <VerdictGlyph verdict={verdict} />
      )}
      {showLabel ? (
        <span className="sg-verdict-indicator-label">{label}</span>
      ) : (
        <span className="sr-only">{`${srPrefix}${label}`}</span>
      )}
    </span>
  );
}
