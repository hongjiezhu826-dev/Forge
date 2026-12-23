import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createVisibilityPoller } from "../../../lib/client/visibilityPoller.mjs";

type Deferred = { promise: Promise<void>; resolve(): void; reject(error: unknown): void };

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function abortError() {
  const error = new Error("cancelled");
  error.name = "AbortError";
  return error;
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

async function expectNoUnhandled(action: () => Promise<void>) {
  const rejections: unknown[] = [];
  const listener = (reason: unknown) => rejections.push(reason);
  process.on("unhandledRejection", listener);
  try {
    await action();
    await flushMicrotasks();
    expect(rejections).toEqual([]);
  } finally {
    process.removeListener("unhandledRejection", listener);
  }
}

function timerOptions() {
  return {
    setTimer: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimer: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("visibility poller", () => {
  it("starts once, runs immediately, and coalesces sync requests without overlap", async () => {
    const first = deferred();
    const second = deferred();
    const run = vi.fn().mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => true, run, ...timerOptions() });

    poller.start();
    poller.start();
    poller.syncNow();
    poller.syncNow();
    expect(run).toHaveBeenCalledOnce();

    first.resolve();
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(2);
    second.resolve();
    await flushMicrotasks();
    expect(vi.getTimerCount()).toBe(1);
    poller.stop();
  });

  it("contains normal and reporter errors, reports once, and schedules the next tick", async () => {
    const failure = new Error("network failed");
    const onError = vi.fn(() => { throw new Error("reporter failed"); });
    const run = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(undefined);
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => true, run, onError, ...timerOptions() });

    await expectNoUnhandled(async () => {
      poller.start();
      await flushMicrotasks();
      expect(onError).toHaveBeenCalledOnce();
      expect(onError).toHaveBeenCalledWith(failure);
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(run).toHaveBeenCalledTimes(2);
    });
    poller.stop();
  });

  it("swallows AbortError without reporting or leaking a rejection", async () => {
    const onError = vi.fn();
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => true, run: vi.fn().mockRejectedValue(abortError()), onError, ...timerOptions() });

    await expectNoUnhandled(async () => {
      poller.start();
      await flushMicrotasks();
      expect(onError).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(1);
    });
    poller.stop();
  });

  it("stop aborts the exact in-flight signal and makes every API a no-op", async () => {
    const pending = deferred();
    const signals: AbortSignal[] = [];
    const run = vi.fn((signal: AbortSignal) => { signals.push(signal); return pending.promise; });
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => true, run, ...timerOptions() });

    await expectNoUnhandled(async () => {
      poller.start();
      const observed = signals[0];
      let aborts = 0;
      observed.addEventListener("abort", () => aborts += 1);
      poller.stop();
      poller.stop();
      poller.start();
      poller.syncNow();
      poller.visibilityChanged();
      expect(observed.aborted).toBe(true);
      expect(aborts).toBe(1);
      pending.reject(abortError());
      await flushMicrotasks();
      expect(run).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("hiding aborts in-flight work and a late settlement schedules nothing", async () => {
    let visible = true;
    const pending = deferred();
    let observed!: AbortSignal;
    const run = vi.fn((signal: AbortSignal) => { observed = signal; return pending.promise; });
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => visible, run, ...timerOptions() });

    poller.start();
    visible = false;
    poller.visibilityChanged();
    expect(observed.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    pending.resolve();
    await flushMicrotasks();
    expect(run).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    poller.stop();
  });

  it("runs exactly one follow-up when visibility returns while abort settles", async () => {
    let visible = true;
    const first = deferred();
    const second = deferred();
    const signals: AbortSignal[] = [];
    const run = vi.fn((signal: AbortSignal) => { signals.push(signal); return signals.length === 1 ? first.promise : second.promise; });
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => visible, run, ...timerOptions() });

    poller.start();
    visible = false;
    poller.visibilityChanged();
    visible = true;
    poller.visibilityChanged();
    poller.visibilityChanged();
    expect(run).toHaveBeenCalledOnce();
    first.reject(abortError());
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(2);
    expect(signals[1]).not.toBe(signals[0]);
    second.resolve();
    await flushMicrotasks();
    poller.stop();
  });

  it.each(["hidden", "stopped"] as const)("cancels a pending visible follow-up when %s again before settlement", async (ending) => {
    let visible = true;
    const pending = deferred();
    const run = vi.fn(() => pending.promise);
    const poller = createVisibilityPoller({ intervalMs: 100, enabled: () => true, isVisible: () => visible, run, ...timerOptions() });

    poller.start();
    visible = false;
    poller.visibilityChanged();
    visible = true;
    poller.visibilityChanged();
    if (ending === "hidden") { visible = false; poller.visibilityChanged(); }
    else poller.stop();
    pending.reject(abortError());
    await flushMicrotasks();
    expect(run).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    poller.stop();
  });

  it("blocks disabled and stale cleared timer callbacks", async () => {
    let enabled = true;
    const callbacks: Array<() => void> = [];
    const third = deferred();
    const run = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockImplementationOnce(() => third.promise);
    const poller = createVisibilityPoller({
      intervalMs: 100, enabled: () => enabled, isVisible: () => true, run,
      setTimer: (callback: () => void) => { callbacks.push(callback); return callbacks.length - 1; },
      clearTimer: vi.fn(),
    });

    poller.start();
    await flushMicrotasks();
    enabled = false;
    callbacks[0]();
    await flushMicrotasks();
    expect(run).toHaveBeenCalledOnce();

    enabled = true;
    poller.syncNow();
    await flushMicrotasks();
    const stale = callbacks[1];
    poller.syncNow();
    stale();
    expect(run).toHaveBeenCalledTimes(3);
    third.resolve();
    await flushMicrotasks();
    expect(run).toHaveBeenCalledTimes(3);
    poller.stop();
  });
});
