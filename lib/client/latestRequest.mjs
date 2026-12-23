export function createLatestRequestCoordinator() {
  const active = new Map();
  const generations = new Map();
  let disposed = false;

  function abortActive(entityKey) {
    const entry = active.get(entityKey);
    if (!entry) return;
    active.delete(entityKey);
    entry.controller.abort();
  }

  function begin(entityKey, upstreamSignal) {
    abortActive(entityKey);
    const version = (generations.get(entityKey) ?? 0) + 1;
    generations.set(entityKey, version);

    const controller = new AbortController();
    const lease = Object.freeze({ entityKey, version, signal: controller.signal });
    let detachUpstream = () => {};
    controller.signal.addEventListener("abort", () => {
      detachUpstream();
      if (active.get(entityKey)?.lease === lease) active.delete(entityKey);
    }, { once: true });

    if (disposed) {
      controller.abort();
      return lease;
    }
    if (upstreamSignal?.aborted) {
      controller.abort(upstreamSignal.reason);
      return lease;
    }
    if (upstreamSignal) {
      const forwardAbort = () => controller.abort(upstreamSignal.reason);
      upstreamSignal.addEventListener("abort", forwardAbort, { once: true });
      detachUpstream = () => upstreamSignal.removeEventListener("abort", forwardAbort);
    }

    active.set(entityKey, { controller, lease });
    return lease;
  }

  function invalidate(entityKey) {
    if (entityKey !== undefined) {
      abortActive(entityKey);
      return;
    }
    const entries = [...active.values()];
    active.clear();
    for (const entry of entries) entry.controller.abort();
  }

  function isCurrent(lease, currentEntityKey) {
    if (!lease || lease.signal?.aborted) return false;
    if (currentEntityKey !== undefined && currentEntityKey !== lease.entityKey) return false;
    return active.get(lease.entityKey)?.lease === lease;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    invalidate();
  }

  return { begin, invalidate, isCurrent, dispose };
}
