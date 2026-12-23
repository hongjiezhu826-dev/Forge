"use client";

import { createContext, type ReactNode, type ReactPortal, type RefObject, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useSiteMotion } from "../../app/components/ui/Motion";
const focusableSelector = "a[href],button,input:not([type='hidden']),select,textarea,[contenteditable],[tabindex]";
const serverHost = () => null;
const inertLocks = new Map<HTMLElement, { count: number; previous: boolean }>();
let openOverlayDepthCount = 0;
// Portalled descendants still belong to their parent's interaction lifecycle.
export const OverlayOpenContext = createContext(true);
function isTopOverlay(host: HTMLElement) {
  return [...document.querySelectorAll('[data-accessible-overlay-host]')]
    .filter((element) => element.firstElementChild?.getAttribute("data-overlay-state") !== "closing")
    .at(-1) === host;
}
function lockInert(element: HTMLElement) {
  const lock = inertLocks.get(element) ?? { count: 0, previous: Boolean(element.inert) };
  lock.count += 1;
  inertLocks.set(element, lock);
  element.inert = true;
}
function unlockInert(element: HTMLElement) {
  const lock = inertLocks.get(element);
  if (!lock || --lock.count > 0) return;
  element.inert = lock.previous;
  inertLocks.delete(element);
}
function isVisible(element: HTMLElement) {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}
function canFocus(element: HTMLElement) {
  return element.tabIndex >= 0 && !element.matches(":disabled") && element.getAttribute("aria-disabled") !== "true" && isVisible(element);
}
type OverlayFocusTarget = HTMLElement | SVGElement;

function activeFocusTarget(): OverlayFocusTarget | null {
  const target = document.activeElement;
  return target instanceof HTMLElement || target instanceof SVGElement ? target : null;
}

function usePortalHost(open: boolean, returnFocusRef: { current: OverlayFocusTarget | null }) {
  const current = useRef<HTMLDivElement | null>(null);
  const subscribers = useRef(new Set<() => void>());
  const subscribe = useCallback((listener: () => void) => {
    subscribers.current.add(listener);
    return () => { subscribers.current.delete(listener); };
  }, []);
  const getSnapshot = useCallback(() => current.current, []);
  const host = useSyncExternalStore(subscribe, getSnapshot, serverHost);
  useEffect(() => {
    const listeners = subscribers.current;
    if (!open) { returnFocusRef.current = null; return; }
    if (!returnFocusRef.current) returnFocusRef.current = activeFocusTarget();
    const nextHost = document.createElement("div");
    nextHost.dataset.accessibleOverlayHost = "true";
    document.body.appendChild(nextHost);
    current.current = nextHost;
    for (const listener of listeners) listener();
    return () => {
      nextHost.remove();
      if (current.current === nextHost) current.current = null;
      for (const listener of listeners) listener();
    };
  }, [open, returnFocusRef]);
  return host;
}

export type AccessibleOverlayProps = {
  open: boolean;
  onClose: () => void;
  labelledBy?: string;
  ariaLabel?: string;
  describedBy?: string;
  lang?: string;
  variant: "dialog" | "drawer";
  backdropClassName: string;
  surfaceClassName: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  motion?: "smooth";
  onExitComplete?: () => void;
  children: ReactNode;
};

export function AccessibleOverlay({
  ariaLabel,
  backdropClassName,
  children,
  closeOnBackdrop = true,
  closeOnEscape = true,
  describedBy,
  initialFocusRef,
  labelledBy,
  lang,
  motion,
  onClose,
  onExitComplete,
  open: requestedOpen,
  surfaceClassName,
  variant,
}: AccessibleOverlayProps): ReactPortal | null {
  const parentOpen = useContext(OverlayOpenContext);
  const open = requestedOpen && parentOpen;
  const { enabled, getInputMode, reducedMotion } = useSiteMotion();
  const optedIn = enabled && motion === "smooth";
  const animateInteraction = optedIn && !reducedMotion && getInputMode() === "pointer";
  const [presence, setPresence] = useState({ open, present: open, animate: animateInteraction });
  // Capture input mode only when the requested state changes. Unrelated renders
  // must not restart a transition, and a reversal keeps the existing DOM nodes.
  if (presence.open !== open) {
    setPresence({ open, present: open || presence.present, animate: animateInteraction });
  }
  const animate = optedIn && !reducedMotion && presence.animate;
  const present = open || (animate && presence.present);
  const completeExit = useEffectEvent(() => { if (!open) onExitComplete?.(); });
  useEffect(() => {
    if (open || !presence.present) return;
    const finish = () => {
      setPresence((current) => current.open ? current : { ...current, present: false });
      completeExit();
    };
    if (!present) { finish(); return; }
    const timer = window.setTimeout(finish, variant === "drawer" ? 200 : 160);
    return () => window.clearTimeout(timer);
  }, [open, presence.present, present, variant]);

  const returnFocusRef = useRef<OverlayFocusTarget | null>(null);
  const host = usePortalHost(present, returnFocusRef);
  const surfaceRef = useRef<HTMLElement>(null);
  const [denyShake, setDenyShake] = useState(false);
  const denyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !optedIn || reducedMotion) return;
    openOverlayDepthCount += 1;
    if (openOverlayDepthCount === 1) {
      document.documentElement.dataset.overlayDepth = "pushed";
    }
    return () => {
      openOverlayDepthCount = Math.max(0, openOverlayDepthCount - 1);
      if (openOverlayDepthCount === 0) {
        delete document.documentElement.dataset.overlayDepth;
      }
    };
  }, [open, optedIn, reducedMotion]);

  useEffect(() => {
    return () => {
      if (denyTimerRef.current !== null) {
        window.clearTimeout(denyTimerRef.current);
        denyTimerRef.current = null;
      }
    };
  }, []);

  const triggerDenyShake = useCallback(() => {
    if (reducedMotion || !optedIn) return;
    if (denyTimerRef.current !== null) {
      window.clearTimeout(denyTimerRef.current);
      denyTimerRef.current = null;
    }
    setDenyShake(false);
    // 下一微任务重触发，确保连续误点遮罩都能清晰反馈阻尼轻晃
    queueMicrotask(() => {
      setDenyShake(true);
      denyTimerRef.current = window.setTimeout(() => {
        setDenyShake(false);
        denyTimerRef.current = null;
      }, 360);
    });
  }, [optedIn, reducedMotion]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!open || !host?.isConnected || !surface) return;
    const savedFocus = returnFocusRef.current ?? activeFocusTarget();
    returnFocusRef.current = savedFocus;
    const locked: HTMLElement[] = [];
    for (const sibling of [...document.body.children]) {
      if (sibling === host || !(sibling instanceof HTMLElement) || sibling.dataset.overlayInteractiveLayer === "true") continue;
      // A later portal is above this dialog, including initially-open children.
      if (sibling.dataset.accessibleOverlayHost && (host.compareDocumentPosition(sibling) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      locked.push(sibling);
      lockInert(sibling);
    }
    const requested = initialFocusRef?.current;
    const target = requested?.isConnected && surface.contains(requested) && isVisible(requested) && !requested.matches(":disabled")
      ? requested
      : [...surface.querySelectorAll<HTMLElement>(focusableSelector)].find(canFocus) ?? surface;
    if (isTopOverlay(host)) target.focus();
    return () => {
      for (const sibling of locked) unlockInert(sibling);
      // A form and its confirmation can close in the same commit. The upper layer
      // releases its lock later in that commit, before the next paint.
      if (savedFocus?.isConnected) {
        if (!savedFocus.closest("[inert]")) savedFocus.focus();
        else queueMicrotask(() => {
          if (savedFocus.isConnected && !savedFocus.closest("[inert]")) savedFocus.focus();
        });
      }
      returnFocusRef.current = null;
    };
  }, [host, initialFocusRef, open]);

  useLayoutEffect(() => {
    if (!open || !host) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      const surface = surfaceRef.current;
      if (!surface || !isTopOverlay(host)) return;
      if (event.key === "Escape" && closeOnEscape) {
        // An open popover nested in this surface owns Escape first; close it before the overlay.
        if (event.defaultPrevented || surface.querySelector('.ui-popover-anchor[data-state="open"], .ui-choice-trigger[data-state="open"], .ui-date-input [aria-haspopup="dialog"][aria-expanded="true"]')) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      // Base UI manages tab order inside a portalled picker belonging to this modal.
      if (event.target instanceof Element && host.contains(event.target) && event.target.closest("[data-tone-floating-popup]")) return;
      const candidates = [...surface.querySelectorAll<HTMLElement>(focusableSelector)].filter(canFocus);
      if (!candidates.length) {
        event.preventDefault();
        surface.focus();
        return;
      }
      const active = document.activeElement;
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      const outside = !(active instanceof HTMLElement) || !candidates.includes(active);
      const wrapBackward = event.shiftKey && (active === first || active === surface || outside);
      const wrapForward = !event.shiftKey && (active === last || active === surface || outside);
      if (!wrapBackward && !wrapForward) return;
      event.preventDefault();
      (wrapBackward ? last : first).focus();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [closeOnEscape, host, onClose, open]);

  if (!present || !host) return null;
  return createPortal(
    <OverlayOpenContext.Provider value={open}><div
      aria-hidden={open ? undefined : true}
      className={backdropClassName}
      data-overlay-motion={optedIn ? animate ? "smooth" : "none" : undefined}
      data-overlay-state={open ? "open" : "closing"}
      inert={!open}
      onMouseDown={(event) => {
        if (!open || event.target !== event.currentTarget || !isTopOverlay(host)) return;
        if (closeOnBackdrop) onClose();
        else triggerDenyShake();
      }}
      role="presentation"
    >
      <section
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        aria-labelledby={labelledBy}
        aria-modal={open ? true : undefined}
        className={surfaceClassName}
        data-overlay-deny={denyShake && open ? "true" : undefined}
        data-overlay-variant={variant}
        lang={lang}
        ref={surfaceRef}
        role="dialog"
        tabIndex={-1}
      >
        {children}
      </section>
    </div></OverlayOpenContext.Provider>,
    host,
  );
}
