/**
 * Copy text synchronously inside a user click gesture (works in Forge Custom UI iframes
 * without clipboard-write permissions) with an async Clipboard API backup. When `html` is
 * given it is copied alongside as text/html, so editors paste real tables.
 */
export async function copyTextSafely(text: string, html?: string): Promise<boolean> {
  const onCopy = (e: ClipboardEvent) => {
    if (!html || !e.clipboardData) return;
    e.clipboardData.setData("text/plain", text);
    e.clipboardData.setData("text/html", html);
    e.preventDefault();
  };
  const active = document.activeElement as
    | { focus?: (options?: FocusOptions) => void; isConnected?: boolean }
    | null
    | undefined;
  const previousFocus: { focus: (options?: FocusOptions) => void; isConnected?: boolean } | null =
    active && typeof active.focus === "function"
      ? (active as { focus: (options?: FocusOptions) => void; isConnected?: boolean })
      : null;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.className = "sg-copy-staging";
  document.body.appendChild(ta);
  ta.select();
  document.addEventListener("copy", onCopy);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    document.removeEventListener("copy", onCopy);
    ta.remove();
    if (previousFocus && previousFocus.isConnected) {
      try {
        previousFocus.focus({ preventScroll: true });
      } catch {
        previousFocus.focus();
      }
    }
  }
  if (ok) return true;

  if (html && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return true;
    } catch {
      // Fall through to plain-text writeText if ClipboardItem is blocked by browser/iframe policy.
    }
  }
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** GFM pipe tables (blank-line separated) -> HTML tables; the first row of each becomes header cells. */
export function markdownTablesToHtml(md: string): string {
  return md
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const rows = block
        .split("\n")
        .filter((l) => l.trim().startsWith("|") && !/^\|[\s:|-]+\|$/.test(l.trim()))
        .map((l) =>
          l
            .trim()
            .slice(1, -1)
            .split("|")
            .map((c) => esc(c.trim())),
        );
      const body = rows
        .map(
          (cells, i) =>
            `<tr>${cells.map((c) => (i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join("")}</tr>`,
        )
        .join("");
      return `<table><tbody>${body}</tbody></table>`;
    })
    .join("<p></p>");
}
