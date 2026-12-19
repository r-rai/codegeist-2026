import { afterEach, describe, expect, it, vi } from "vitest";
import { withDeadline } from "../../src/deadline";
import { withDeadline as serviceWithDeadline } from "../../src/service";

afterEach(() => {
  vi.useRealTimers();
});

describe("withDeadline (leaf helper)", () => {
  it("is re-exported identically from src/service.ts", () => {
    expect(serviceWithDeadline).toBe(withDeadline);
  });

  it("resolves with work result and clears its timer in finally", async () => {
    vi.useFakeTimers();
    const res = await withDeadline(4500, "context status", async () => "ready");
    expect(res).toBe("ready");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects with formatted timeout error and leaves no pending timers", async () => {
    vi.useFakeTimers();
    const pending = withDeadline(
      10_000,
      "live hydrate",
      () => new Promise<string>(() => undefined),
    );
    const assertion = expect(pending).rejects.toThrow("live hydrate exceeded 10s");
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("propagates work rejection and clears its timer in finally", async () => {
    vi.useFakeTimers();
    await expect(
      withDeadline(4500, "context status", async () => {
        throw new Error("upstream 503");
      }),
    ).rejects.toThrow("upstream 503");
    expect(vi.getTimerCount()).toBe(0);
  });
});
