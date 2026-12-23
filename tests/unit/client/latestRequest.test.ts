import { describe, expect, it, vi } from "vitest";

import { createLatestRequestCoordinator } from "../../../lib/client/latestRequest.mjs";

describe("latest request coordinator", () => {
  it("keeps entity generations independent and supersedes only the same entity", () => {
    const coordinator = createLatestRequestCoordinator();
    const a1 = coordinator.begin("a");
    const b1 = coordinator.begin("b");
    const a2 = coordinator.begin("a");

    expect([a1.version, b1.version, a2.version]).toEqual([1, 1, 2]);
    expect(a1.signal.aborted).toBe(true);
    expect(coordinator.isCurrent(a1, "a")).toBe(false);
    expect(coordinator.isCurrent(a2, "a")).toBe(true);
    expect(coordinator.isCurrent(b1, "b")).toBe(true);
    expect(b1.signal.aborted).toBe(false);
  });

  it("accepts only the exact active lease from its own coordinator", () => {
    const coordinator = createLatestRequestCoordinator();
    const other = createLatestRequestCoordinator();
    const lease = coordinator.begin("entity");
    const clone = { ...lease };

    expect(coordinator.isCurrent(lease)).toBe(true);
    expect(coordinator.isCurrent(lease, "other")).toBe(false);
    expect(coordinator.isCurrent(clone)).toBe(false);
    expect(coordinator.isCurrent(other.begin("entity"))).toBe(false);
  });

  it("propagates an already-aborted upstream signal without installing a listener", () => {
    const upstream = new AbortController();
    upstream.abort(new Error("upstream stopped"));
    const add = vi.spyOn(upstream.signal, "addEventListener");
    const remove = vi.spyOn(upstream.signal, "removeEventListener");
    const coordinator = createLatestRequestCoordinator();
    const lease = coordinator.begin("entity", upstream.signal);

    expect(lease.signal.aborted).toBe(true);
    expect(lease.signal.reason).toBe(upstream.signal.reason);
    expect(coordinator.isCurrent(lease)).toBe(false);
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each(["upstream", "supersede", "invalidate", "dispose"] as const)(
    "removes the upstream abort listener after %s termination",
    (termination) => {
      const upstream = new AbortController();
      const add = vi.spyOn(upstream.signal, "addEventListener");
      const remove = vi.spyOn(upstream.signal, "removeEventListener");
      const coordinator = createLatestRequestCoordinator();
      const lease = coordinator.begin("entity", upstream.signal);
      const listener = add.mock.calls.find(([type]) => type === "abort")?.[1];

      if (termination === "upstream") upstream.abort();
      if (termination === "supersede") coordinator.begin("entity");
      if (termination === "invalidate") coordinator.invalidate("entity");
      if (termination === "dispose") coordinator.dispose();

      expect(listener).toBeTypeOf("function");
      expect(lease.signal.aborted).toBe(true);
      expect(remove).toHaveBeenCalledWith("abort", listener);
    },
  );

  it("invalidates one or all entities without reusing generations", () => {
    const coordinator = createLatestRequestCoordinator();
    const a1 = coordinator.begin("a");
    const b1 = coordinator.begin("b");
    coordinator.invalidate("a");
    const a2 = coordinator.begin("a");

    expect(a1.signal.aborted).toBe(true);
    expect(b1.signal.aborted).toBe(false);
    expect(a2.version).toBeGreaterThan(a1.version);

    coordinator.invalidate();
    const a3 = coordinator.begin("a");
    expect(a2.signal.aborted).toBe(true);
    expect(b1.signal.aborted).toBe(true);
    expect(a3.version).toBeGreaterThan(a2.version);
  });

  it("disposes idempotently and makes later generations aborted and non-current", () => {
    const coordinator = createLatestRequestCoordinator();
    const active = coordinator.begin("entity");
    let aborts = 0;
    active.signal.addEventListener("abort", () => aborts += 1);

    coordinator.dispose();
    coordinator.dispose();
    const afterDispose = coordinator.begin("entity");

    expect(aborts).toBe(1);
    expect(afterDispose.version).toBeGreaterThan(active.version);
    expect(afterDispose.signal.aborted).toBe(true);
    expect(coordinator.isCurrent(active)).toBe(false);
    expect(coordinator.isCurrent(afterDispose)).toBe(false);
  });
});
