import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const stylesCss = readFileSync(resolve(ROOT, "frontend/src/styles.css"), "utf8");
const appTsx = readFileSync(resolve(ROOT, "frontend/src/App.tsx"), "utf8");
const scentedTsx = readFileSync(
  resolve(ROOT, "frontend/src/components/ScentedCounterfactual.tsx"),
  "utf8",
);
const compactVerdictTsx = readFileSync(
  resolve(ROOT, "frontend/src/components/CompactVerdictView.tsx"),
  "utf8",
);
const quickSetupTsx = readFileSync(
  resolve(ROOT, "frontend/src/components/QuickSetupCard.tsx"),
  "utf8",
);
const confluencePolicyTsx = readFileSync(
  resolve(ROOT, "frontend/src/components/ConfluencePolicyView.tsx"),
  "utf8",
);
const manualCopyTsx = readFileSync(
  resolve(ROOT, "frontend/src/components/ManualCopyFallback.tsx"),
  "utf8",
);

function parseHexToken(css: string, tokenName: string): string {
  const re = new RegExp(`${tokenName}:\\s*(#[0-9a-fA-F]{6})\\s*;`);
  const match = css.match(re);
  if (!match) {
    throw new Error(`Expected sRGB hex token ${tokenName} in frontend/src/styles.css`);
  }
  return match[1];
}

function relativeLuminance(hex: string): number {
  const raw = hex.slice(1);
  const channels = [0, 2, 4].map((offset) => {
    const c = parseInt(raw.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

describe("WCAG 2.2 accessibility tokens and verdict indicators", () => {
  it("defines --border-control and VSUP border tokens at >= 3:1 contrast against --surface and --bg", () => {
    const surface = parseHexToken(stylesCss, "--surface");
    const bg = parseHexToken(stylesCss, "--bg");
    const tokens = [
      "--border-control",
      "--vsup-verified-border",
      "--vsup-blocked-border",
      "--vsup-stale-border",
      "--vsup-unverified-border",
    ];

    for (const token of tokens) {
      const hex = parseHexToken(stylesCss, token);
      expect(
        contrastRatio(hex, surface),
        `${token} vs --surface (${surface})`,
      ).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(hex, bg), `${token} vs --bg (${bg})`).toBeGreaterThanOrEqual(3);
    }
  });

  it("applies --border-control to all interactive controls while keeping --border for decorative dividers", () => {
    const interactiveSelectors = [
      /\.sg-btn-secondary\s*\{[^}]*border-color:\s*var\(--border-control\)/,
      /\.sg-tab\s*\{[^}]*border:\s*1px solid var\(--border-control\)/,
      /\.sg-field-tab\s*\{[^}]*border:\s*1px solid var\(--border-control\)/,
      /\.sg-input\s*\{[^}]*border:\s*1px solid var\(--border-control\)/,
      /\.sg-manual-copy-textarea\s*\{[^}]*border:\s*1px solid var\(--border-control\)/,
      /\.sg-manual-copy-textarea\s*\{[^}]*background:\s*var\(--surface\)/,
      /\.sg-policy-hit-btn\s*\{[^}]*border:\s*1px solid var\(--border-control\)/,
    ];
    for (const pattern of interactiveSelectors) {
      expect(stylesCss).toMatch(pattern);
    }

    expect(stylesCss).toMatch(/\.sg-topbar\s*\{[^}]*border-bottom:\s*1px solid var\(--border\)/);
    expect(stylesCss).toMatch(/\.sg-card\s*\{[^}]*border:\s*1px solid var\(--border\)/);
  });

  it("includes forced-colors media query mapping controls, icons, and sparkline bars to system colors", () => {
    const fcMatch = stylesCss.match(/@media\s*\(forced-colors:\s*active\)\s*\{[\s\S]*$/);
    expect(fcMatch).not.toBeNull();
    const block = fcMatch![0];
    expect(block).toContain("ButtonBorder");
    expect(block).toContain("CanvasText");
    expect(block).toContain("Highlight");
    expect(block).toContain(".sg-scent-bar");
    expect(block).toContain(".sg-manual-copy-textarea");
    expect(block).toContain(".sg-manual-copy-textarea:focus-visible");
  });

  it("uses shared DismissibleAlert and ManualCopyFallback across all four dismissible alert sites", () => {
    expect(appTsx).toContain("<ManualCopyFallback");
    expect(appTsx).toContain("<DismissibleAlert");
    expect(appTsx).not.toContain("sg-manual-copy-textarea");
    expect(quickSetupTsx).toContain("<ManualCopyFallback");
    expect(quickSetupTsx).not.toContain("sg-manual-copy-textarea");
    expect(confluencePolicyTsx).toContain("<DismissibleAlert");
    expect(manualCopyTsx).toContain("<DismissibleAlert");
    expect(manualCopyTsx).toContain("sg-manual-copy-textarea");
  });

  it("uses shared VerdictIndicator in scenario tabs and sparkline legend, and adds sr-only prefixes to approval chips", () => {
    expect(appTsx).toMatch(
      /import \{ VerdictIndicator \} from ['"]\.\/components\/VerdictIndicator['"]/,
    );
    expect(appTsx).toContain("<VerdictIndicator verdict={s.expectedVerdict}");
    expect(appTsx).toContain("Outdated approval: ");
    expect(appTsx).toContain("Current approval: ");
    expect(scentedTsx).toMatch(/from ['"]\.\/VerdictIndicator['"]/);
    expect(scentedTsx).toContain('<VerdictIndicator verdict={v} variant="swatch" showLabel />');
    expect(scentedTsx).toContain("<defs>");
    expect(scentedTsx).toContain("<pattern");
  });

  it("renders a single <main> landmark in App.tsx and exposes CompactVerdictView as a labeled <section> with an <h2> heading", () => {
    expect(compactVerdictTsx).not.toMatch(/<main\b/);
    expect(compactVerdictTsx).toMatch(
      /<section\b[^>]*data-surface="jira:issueContext"[^>]*aria-labelledby=\{[^}]+\}/,
    );
    expect(compactVerdictTsx).toMatch(/<h2\b[^>]*className="sg-verdict-tag"/);

    const mainMatches = appTsx.match(/<main\b[^>]*>/g) ?? [];
    expect(mainMatches).toHaveLength(1);
    expect(appTsx).toMatch(/<main\b[^>]*>[\s\S]*activeWorkspaceContent[\s\S]*<\/main>/);
  });
});
