import { afterEach, describe, expect, it, vi } from "vitest";
import {
  focusElementSafely,
  isFocusableTarget,
  resolveFocusTarget,
  restoreFocus,
  scheduleFocusRestore,
} from "../../frontend/src/lib/focus";

interface MockElementOptions {
  isConnected?: boolean;
  disabled?: boolean;
  ariaDisabled?: string | null;
  hidden?: boolean;
  hiddenAncestor?: boolean;
  throwOnPreventScroll?: boolean;
}

function makeMockElement(opts: MockElementOptions = {}) {
  const focus = vi.fn((focusOpts?: FocusOptions) => {
    if (opts.throwOnPreventScroll && focusOpts?.preventScroll) {
      throw new Error("FocusOptions unsupported");
    }
  });
  const el = {
    isConnected: opts.isConnected ?? true,
    disabled: opts.disabled ?? false,
    hidden: opts.hidden ?? false,
    focus,
    hasAttribute: (name: string) => name === "disabled" && Boolean(opts.disabled),
    getAttribute: (name: string) => (name === "aria-disabled" ? (opts.ariaDisabled ?? null) : null),
    closest: (selector: string) =>
      selector === "[hidden]" && opts.hiddenAncestor ? ({} as Element) : null,
  };
  return el as unknown as HTMLElement & { focus: ReturnType<typeof vi.fn> };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("dismissible alert focus restoration helpers", () => {
  it("resolves element, ref object, and resolver function targets", () => {
    const el = makeMockElement();
    expect(resolveFocusTarget(el)).toBe(el);
    expect(resolveFocusTarget({ current: el })).toBe(el);
    expect(resolveFocusTarget(() => el)).toBe(el);
    expect(resolveFocusTarget(null)).toBeNull();
    expect(resolveFocusTarget(undefined)).toBeNull();
  });

  it("rejects disconnected, disabled, aria-disabled, and hidden targets", () => {
    expect(isFocusableTarget(makeMockElement())).toBe(true);
    expect(isFocusableTarget(makeMockElement({ isConnected: false }))).toBe(false);
    expect(isFocusableTarget(makeMockElement({ disabled: true }))).toBe(false);
    expect(isFocusableTarget(makeMockElement({ ariaDisabled: "true" }))).toBe(false);
    expect(isFocusableTarget(makeMockElement({ hidden: true }))).toBe(false);
    expect(isFocusableTarget(makeMockElement({ hiddenAncestor: true }))).toBe(false);
  });

  it("falls back to plain focus() when preventScroll throws", () => {
    const el = makeMockElement({ throwOnPreventScroll: true });
    expect(focusElementSafely(el)).toBe(true);
    expect(el.focus).toHaveBeenCalledTimes(2);
    expect(el.focus).toHaveBeenNthCalledWith(1, { preventScroll: true });
    expect(el.focus).toHaveBeenNthCalledWith(2);
  });

  it("restores focus to primary target when connected, or falls back when detached or disabled", () => {
    const primary = makeMockElement({ isConnected: false });
    const disabled = makeMockElement({ disabled: true });
    const fallback = makeMockElement();

    const focused = restoreFocus([{ current: primary }, disabled, { current: fallback }]);
    expect(focused).toBe(fallback);
    expect(primary.focus).not.toHaveBeenCalled();
    expect(disabled.focus).not.toHaveBeenCalled();
    expect(fallback.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("falls back to <main> landmark when all explicit candidates are disconnected", () => {
    const detached = makeMockElement({ isConnected: false });
    const main = makeMockElement();
    vi.stubGlobal("document", {
      querySelector: (selector: string) => (selector === "main" ? main : null),
    });

    const focused = restoreFocus([{ current: detached }]);
    expect(focused).toBe(main);
    expect(main.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("schedules focus restoration asynchronously via requestAnimationFrame or queueMicrotask", async () => {
    const trigger = makeMockElement();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });

    scheduleFocusRestore([{ current: trigger }]);
    expect(trigger.focus).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(1);
    rafCallbacks[0](0);
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });

    const microtaskTarget = makeMockElement();
    vi.stubGlobal("requestAnimationFrame", undefined);
    scheduleFocusRestore([{ current: microtaskTarget }]);
    expect(microtaskTarget.focus).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(microtaskTarget.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});
