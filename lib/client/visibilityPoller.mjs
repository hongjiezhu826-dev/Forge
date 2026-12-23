export function createVisibilityPoller(options) {
  let started = false;
  let stopped = false;
  let running = false;
  let controller = null;
  let immediateAfterRun = false;
  let timer;
  let hasTimer = false;
  let timerVersion = 0;

  function clearScheduled() {
    timerVersion += 1;
    if (!hasTimer) return;
    options.clearTimer(timer);
    timer = undefined;
    hasTimer = false;
  }

  function schedule() {
    clearScheduled();
    if (!started || !options.enabled() || !options.isVisible()) return;
    const version = timerVersion;
    timer = options.setTimer(() => {
      if (!started || !hasTimer || version !== timerVersion) return;
      hasTimer = false;
      timer = undefined;
      tick();
    }, options.intervalMs);
    hasTimer = true;
  }

  async function execute(currentController) {
    try {
      await options.run(currentController.signal);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        try {
          options.onError?.(error);
        } catch {
          // Reporting is best-effort; the poll loop remains contained.
        }
      }
    } finally {
      running = false;
      controller = null;
      const runImmediately = immediateAfterRun && started
        && options.enabled() && options.isVisible();
      immediateAfterRun = false;
      if (runImmediately) tick();
      else schedule();
    }
  }

  function tick() {
    clearScheduled();
    if (!started || !options.enabled() || !options.isVisible()) return;
    if (running) {
      immediateAfterRun = true;
      return;
    }
    running = true;
    controller = new AbortController();
    void execute(controller);
  }

  function start() {
    if (started || stopped) return;
    started = true;
    tick();
  }

  function syncNow() {
    if (!started) return;
    tick();
  }

  function visibilityChanged() {
    if (!started) return;
    if (!options.isVisible()) {
      immediateAfterRun = false;
      clearScheduled();
      controller?.abort();
      return;
    }
    if (!options.enabled()) {
      immediateAfterRun = false;
      clearScheduled();
      return;
    }
    if (running) {
      immediateAfterRun = true;
      return;
    }
    tick();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    started = false;
    immediateAfterRun = false;
    clearScheduled();
    controller?.abort();
  }

  return { start, syncNow, visibilityChanged, stop };
}
