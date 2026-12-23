import { flushSync } from "react-dom";
import "../../app/components/ui/content-transitions.css";

export type ContentTransitionKind = "route" | "tab" | "page" | "detail";
export type ContentTransitionOptions = {
  kind: ContentTransitionKind;
  direction: 1 | -1;
  update: () => void | Promise<void | boolean>;
  region: () => HTMLElement | null;
  enabled: boolean;
  reducedMotion: boolean;
  /** The caller has already committed async content; play an entry without taking a stale snapshot. */
  entryOnly?: boolean;
  source?: HTMLElement | null;
  title?: HTMLElement | null;
  targetTitle?: () => HTMLElement | null;
};

type Session = {
  cleaned: boolean;
  transition?: ViewTransition;
  animation?: Animation;
  timer?: ReturnType<typeof setTimeout>;
  names: Map<HTMLElement, string>;
  clean: () => void;
};
let active: Session | null = null;
export function hasContentTransition() { return active !== null; }
const waiters = new Set<{ href: string; resolve: (committed: boolean) => void; timer?: ReturnType<typeof setTimeout> }>();
const durations: Record<ContentTransitionKind, number> = { route: 440, tab: 160, page: 180, detail: 280 };

/** Interruption is visual only. Routing, authorization and data requests stay with the caller. */
export function cancelContentTransition(): void {
  const previous = active;
  if (!previous) return;
  previous.transition?.skipTransition();
  previous.animation?.cancel();
  previous.clean();
}

function restoreNames(session: Session) {
  for (const [element, original] of session.names) element.style.viewTransitionName = original;
  session.names.clear();
}

function name(session: Session, element: HTMLElement | null | undefined, value: string) {
  if (!element?.isConnected) return;
  if (!session.names.has(element)) session.names.set(element, element.style.viewTransitionName);
  element.style.viewTransitionName = value;
}

function detailTitle(element: HTMLElement | null) {
  return element?.querySelector<HTMLElement>("[data-motion-title],h1,h2,h3,b") ?? null;
}

function fallback(session: Session, options: ContentTransitionOptions) {
  const element = options.region();
  if (!element?.isConnected || typeof element.animate !== "function") { session.clean(); return; }
  const base = getComputedStyle(element).transform;
  const settled = base === "none" ? "none" : base;
  if (options.kind === "route") {
    const startY = 14 * options.direction;
    const fromTransform = `translateY(${startY}px)${settled === "none" ? "" : ` ${settled}`}`;
    session.animation = element.animate(
      [
        { opacity: 0, transform: fromTransform },
        { opacity: 1, transform: settled },
      ],
      { duration: durations.route, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
    );
    void session.animation.finished.then(session.clean, session.clean);
    return;
  }
  const distance = options.kind === "tab" ? 8 : 12;
  const offset = `translateX(${distance * options.direction}px)`;
  const from = `${offset}${base === "none" ? "" : ` ${base}`}`;
  session.animation = element.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: settled }], {
    duration: durations[options.kind], easing: "cubic-bezier(0.23, 1, 0.32, 1)",
  });
  void session.animation.finished.then(session.clean, session.clean);
}

export function transitionContent(options: ContentTransitionOptions): void {
  cancelContentTransition();
  if (!options.enabled || options.reducedMotion || typeof document === "undefined") { void options.update(); return; }
  const root = document.documentElement;
  const session: Session = {
    cleaned: false, names: new Map(), clean: () => {
      if (session.cleaned) return;
      session.cleaned = true;
      if (session.timer) clearTimeout(session.timer);
      restoreNames(session);
      if (active === session) {
        active = null;
        delete root.dataset.contentTransition;
        delete root.dataset.contentDirection;
      }
    },
  };
  active = session;
  root.dataset.contentTransition = options.kind;
  root.dataset.contentDirection = String(options.direction);
  const detail = options.kind === "detail" && options.source?.isConnected;
  const useViewTransition = !options.entryOnly && typeof document.startViewTransition === "function";
  if (useViewTransition) {
    name(session, detail ? options.source : options.region(), detail ? "forge-detail-surface" : "forge-content");
    if (detail) name(session, options.title ?? detailTitle(options.source ?? null), "forge-detail-title");
  }
  let ran = false;
  let skipped = false;
  const apply = async () => {
    if (active !== session || ran) return;
    ran = true;
    let result: void | Promise<void | boolean>;
    if (options.entryOnly) result = options.update();
    else flushSync(() => { result = options.update(); });
    const committed = await result!;
    if (active !== session) return;
    if (committed === false) { session.clean(); return; }
    if (session.timer) clearTimeout(session.timer);
    restoreNames(session);
    if (useViewTransition && !skipped && session.transition) {
      name(session, options.region(), detail ? "forge-detail-surface" : "forge-content");
      if (detail) name(session, options.targetTitle?.() ?? detailTitle(options.region()), "forge-detail-title");
    }
    if (skipped || !session.transition) fallback(session, options);
  };
  try {
    if (!useViewTransition) {
      skipped = true;
      void apply().catch(session.clean);
      return;
    }
    session.transition = document.startViewTransition(apply);
    // Keep a slow network response from holding the captured page on screen.
    session.timer = setTimeout(() => {
      if (active !== session) return;
      skipped = true;
      session.transition?.skipTransition();
      restoreNames(session);
    }, 300);
    void session.transition.ready.catch(() => {});
    void session.transition.updateCallbackDone.catch(session.clean);
    void session.transition.finished.then(() => {
      if (!skipped || !session.animation) session.clean();
    }, session.clean);
  } catch {
    skipped = true;
    restoreNames(session);
    void apply().catch(session.clean);
  }
}
function visible(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden || node.getAttribute("aria-hidden") === "true" || getComputedStyle(node).display === "none") return false;
  }
  return true;
}
export function getTransitionRegion(control: HTMLElement, kind: "tab" | "page" | "detail"): HTMLElement | null {
  const selected = control.matches('[role="tab"]') ? control : control.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  const controls = selected?.getAttribute("aria-controls");
  if (controls) {
    const panel = document.getElementById(controls);
    if (panel && visible(panel)) return panel;
  }
  for (let scope: HTMLElement | null = control.parentElement; scope; scope = scope.parentElement) {
    if (!scope.matches("[data-motion-scope],main,.ui-page-shell")) continue;
    const region = [...scope.querySelectorAll<HTMLElement>(`[data-motion-region~="${kind}"]`)].find(visible);
    if (region) return region;
    if (scope.matches("main,.ui-page-shell")) return scope.querySelector<HTMLElement>(".ui-page-shell__state") ?? scope;
  }
  return null;
}

function destination(href: string) {
  const url = new URL(href, typeof window === "undefined" ? "http://localhost" : window.location.href);
  return url.pathname + url.search;
}

export function waitForNavigationCommit(href: string): Promise<boolean> {
  return new Promise((resolve) => {
    const waiter: { href: string; resolve: (committed: boolean) => void; timer?: ReturnType<typeof setTimeout> } = { href: destination(href), resolve: () => {} };
    waiter.resolve = (committed: boolean) => { clearTimeout(waiter.timer); waiters.delete(waiter); resolve(committed); };
    waiter.timer = setTimeout(() => waiter.resolve(false), 1500);
    waiters.add(waiter);
  });
}
export function notifyNavigationCommit(href: string): void {
  const current = destination(href);
  for (const waiter of waiters) if (waiter.href === current) waiter.resolve(true);
}
