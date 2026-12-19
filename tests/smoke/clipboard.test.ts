import { describe, expect, it, vi } from "vitest";
import { copyTextSafely, markdownTablesToHtml } from "../../frontend/src/lib/clipboard";

describe("setup-card clipboard HTML", () => {
  it("turns blank-line separated GFM tables into HTML tables with header cells, escaping text", () => {
    const html = markdownTablesToHtml(
      "| A | B |\n| :--- | :--- |\n| x<y | $1 |\n\n| C |\n| --- |\n| z |",
    );
    expect(html).toBe(
      "<table><tbody><tr><th>A</th><th>B</th></tr><tr><td>x&lt;y</td><td>$1</td></tr></tbody></table>" +
        "<p></p><table><tbody><tr><th>C</th></tr><tr><td>z</td></tr></tbody></table>",
    );
  });

  it("falls back to navigator.clipboard.writeText when ClipboardItem throws", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const write = vi.fn().mockRejectedValue(new Error("ClipboardItem disallowed"));
    vi.stubGlobal("document", {
      createElement: () => ({
        value: "",
        setAttribute: () => {},
        style: {},
        select: () => {},
        remove: () => {},
      }),
      body: { appendChild: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
      execCommand: () => false,
    });
    vi.stubGlobal("navigator", { clipboard: { write, writeText } });
    vi.stubGlobal("ClipboardItem", class {});
    vi.stubGlobal("Blob", class {});

    const ok = await copyTextSafely("plain text", "<table></table>");
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith("plain text");
    vi.unstubAllGlobals();
  });

  it("restores keyboard focus with preventScroll after synchronous copy", async () => {
    const focus = vi.fn();
    const triggerButton = { isConnected: true, focus };
    vi.stubGlobal("document", {
      activeElement: triggerButton,
      createElement: () => ({
        value: "",
        setAttribute: () => {},
        className: "",
        select: () => {},
        remove: () => {},
      }),
      body: { appendChild: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
      execCommand: () => true,
    });

    const ok = await copyTextSafely("brief text");
    expect(ok).toBe(true);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    vi.unstubAllGlobals();
  });

  it("falls back to focus() if preventScroll throws and skips disconnected elements", async () => {
    const focus = vi.fn((opts?: { preventScroll?: boolean }) => {
      if (opts) throw new Error("options unsupported");
    });
    vi.stubGlobal("document", {
      activeElement: { isConnected: true, focus },
      createElement: () => ({
        value: "",
        setAttribute: () => {},
        className: "",
        select: () => {},
        remove: () => {},
      }),
      body: { appendChild: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
      execCommand: () => true,
    });

    await copyTextSafely("brief text");
    expect(focus).toHaveBeenCalledTimes(2);
    expect(focus).toHaveBeenLastCalledWith();

    const detachedFocus = vi.fn();
    vi.stubGlobal("document", {
      activeElement: { isConnected: false, focus: detachedFocus },
      createElement: () => ({
        value: "",
        setAttribute: () => {},
        className: "",
        select: () => {},
        remove: () => {},
      }),
      body: { appendChild: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {},
      execCommand: () => true,
    });

    await copyTextSafely("brief text");
    expect(detachedFocus).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
