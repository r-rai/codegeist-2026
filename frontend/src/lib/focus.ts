export interface FocusTargetRef {
  readonly current: HTMLElement | null;
}

export type FocusTarget = FocusTargetRef | (() => HTMLElement | null) | HTMLElement | null;

/**
 * Resolves a FocusTarget (ref object, resolver callback, or direct element) into an HTMLElement.
 */
export function resolveFocusTarget(target?: FocusTarget): HTMLElement | null {
  if (!target) return null;
  if (typeof target === "function") {
    return target();
  }
  if ("current" in target) {
    return target.current;
  }
  return target;
}

/**
 * Verifies an element is connected to the DOM, enabled, visible, and capable of receiving focus.
 */
export function isFocusableTarget(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el?.isConnected || typeof el.focus !== "function") {
    return false;
  }
  if ("disabled" in el && Boolean((el as HTMLButtonElement).disabled)) {
    return false;
  }
  if (typeof el.hasAttribute === "function" && el.hasAttribute("disabled")) {
    return false;
  }
  if (typeof el.getAttribute === "function" && el.getAttribute("aria-disabled") === "true") {
    return false;
  }
  if (el.hidden) {
    return false;
  }
  if (typeof el.closest === "function" && el.closest("[hidden]") !== null) {
    return false;
  }
  return true;
}

/**
 * Moves focus to an element without scrolling when supported, falling back to plain focus().
 */
export function focusElementSafely(el: HTMLElement): boolean {
  if (!isFocusableTarget(el)) return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  return true;
}

/**
 * Finds the first connected, enabled focus target from candidates, falling back to `<main>` if available.
 */
export function restoreFocus(
  candidates: ReadonlyArray<FocusTarget | undefined>,
): HTMLElement | null {
  for (const candidate of candidates) {
    const el = resolveFocusTarget(candidate);
    if (el && focusElementSafely(el)) {
      return el;
    }
  }
  if (typeof document !== "undefined" && typeof document.querySelector === "function") {
    const main = document.querySelector<HTMLElement>("main");
    if (main && focusElementSafely(main)) {
      return main;
    }
  }
  return null;
}

/**
 * Schedules focus restoration after React unmounts the dismissed alert (via requestAnimationFrame
 * or queueMicrotask) so assistive technology virtual cursors are not interrupted.
 */
export function scheduleFocusRestore(candidates: ReadonlyArray<FocusTarget | undefined>): void {
  const run = () => {
    restoreFocus(candidates);
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(run);
  } else {
    queueMicrotask(run);
  }
}
