"use client";

import {
  createContext,
  type CSSProperties,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ToneToastCard } from "../../../vendor/tone/ui/toaster";
import { useSiteMotion } from "./Motion";

export type ToastTone = "info" | "success" | "warning" | "error";

type ToastRecord = {
  animateEntry: boolean;
  closing: boolean;
  duration: number;
  id: string;
  message: string;
  tone: ToastTone;
};

type ToastApi = {
  dismiss: (id: string) => void;
  show: (message: string, tone?: ToastTone) => string;
};

const ToastContext = createContext<ToastApi | null>(null);
type ToastDeck = { toasts: ToastRecord[]; heights: Record<string, number> };
const ToastStateContext = createContext<(ToastDeck & {
  remove: (id: string) => void;
  expire: (id: string) => void;
  measureHeight: (id: string, height: number) => void;
}) | null>(null);

const EXIT_DURATION = 160;
const FALLBACK_TOAST_HEIGHT = 58;
const STACK_EXPAND_GAP = 10;

export function useToast() {
  const context = useToastScope();
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}

export function useToastScope() {
  return useContext(ToastContext);
}

export function ToastProvider({ children, duration = 5200 }: { children: ReactNode; duration?: number }) {
  const motion = useSiteMotion();
  const currentMotion = useRef(motion);
  useLayoutEffect(() => { currentMotion.current = motion; }, [motion]);
  const [deck, setDeck] = useState<ToastDeck>({ toasts: [], heights: {} });
  const nextId = useRef(0);
  const remove = useCallback((id: string) => {
    setDeck((current) => {
      const heights = { ...current.heights };
      delete heights[id];
      return { toasts: current.toasts.filter((toast) => toast.id !== id), heights };
    });
  }, []);
  const measureHeight = useCallback((id: string, height: number) => {
    setDeck((current) => current.heights[id] === height || !current.toasts.some((toast) => toast.id === id)
      ? current
      : { ...current, heights: { ...current.heights, [id]: height } });
  }, []);
  const dismiss = useCallback((id: string, source: "interaction" | "timeout" = "interaction") => {
    const { enabled, reducedMotion, getInputMode } = currentMotion.current;
    if (!enabled || reducedMotion || (source === "interaction" && getInputMode() === "keyboard")) {
      remove(id);
      return;
    }
    setDeck((current) => ({
      ...current,
      toasts: current.toasts.map((toast) => toast.id === id && !toast.closing ? { ...toast, closing: true } : toast),
    }));
  }, [remove]);
  const expire = useCallback((id: string) => dismiss(id, "timeout"), [dismiss]);
  const show = useCallback((message: string, tone: ToastTone = "info") => {
    const id = `toast-${++nextId.current}`;
    const { enabled, reducedMotion, getInputMode } = currentMotion.current;
    const animateEntry = enabled && !reducedMotion && getInputMode() === "pointer";
    setDeck((current) => ({
      ...current,
      toasts: [...current.toasts, { animateEntry, closing: false, duration, id, message, tone }],
    }));
    return id;
  }, [duration]);
  const api = useMemo(() => ({ dismiss, show }), [dismiss, show]);
  const state = useMemo(() => ({ ...deck, remove, expire, measureHeight }), [deck, remove, expire, measureHeight]);
  return (
    <ToastContext.Provider value={api}>
      <ToastStateContext.Provider value={state}>{children}</ToastStateContext.Provider>
    </ToastContext.Provider>
  );
}

function ToastItem({
  toast,
  remove,
  expire,
  stackIndex,
  expandOffsetY,
  expanded,
  onMeasureHeight,
}: {
  toast: ToastRecord;
  remove: (id: string) => void;
  expire: (id: string) => void;
  stackIndex: number;
  expandOffsetY: number;
  expanded: boolean;
  onMeasureHeight: (id: string, height: number) => void;
}) {
  const { dismiss } = useToast();
  const { enabled, reducedMotion } = useSiteMotion();
  const element = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const remaining = useRef(toast.duration);
  const startedAt = useRef(0);
  const timer = useRef<number | null>(null);
  const hovered = useRef(false);
  const focused = useRef(false);

  const pause = useCallback(() => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
  }, []);

  const schedule = useCallback(() => {
    if (
      toast.closing
      || document.visibilityState === "hidden"
      || hovered.current
      || swipe.current
      || focused.current
      || timer.current !== null
    ) return;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      remaining.current = 0;
      expire(toast.id);
    }, remaining.current);
  }, [expire, toast.closing, toast.id]);

  useLayoutEffect(() => {
    if (!toast.closing) {
      const collapsedY = Math.min(Math.max(stackIndex, 0), 3) * 10;
      const currentY = expanded ? expandOffsetY : collapsedY;
      element.current?.style.setProperty("--toast-close-y", `${currentY}px`);
      return;
    }
    pause();
    const active = document.activeElement;
    if (active instanceof HTMLElement && element.current?.contains(active)) active.blur();
  }, [expandOffsetY, expanded, pause, stackIndex, toast.closing]);

  useLayoutEffect(() => {
    const card = element.current;
    if (!card || !enabled || reducedMotion) return;
    const measure = () => {
      const height = card.offsetHeight;
      if (height > 0) onMeasureHeight(toast.id, height);
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(card, { box: "border-box" });
    return () => observer.disconnect();
  }, [enabled, onMeasureHeight, reducedMotion, toast.id]);

  useEffect(() => {
    if (!toast.closing) return;
    if (!enabled || reducedMotion) {
      remove(toast.id);
      return;
    }
    // The fallback also completes an interrupted transition or a hidden tab.
    const exitTimer = window.setTimeout(() => remove(toast.id), EXIT_DURATION);
    return () => window.clearTimeout(exitTimer);
  }, [enabled, reducedMotion, remove, toast.closing, toast.id]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") pause();
      else schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      pause();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [pause, schedule]);

  const stackDepth = stackIndex < 0 ? undefined : stackIndex <= 2 ? String(stackIndex) : "overflow";
  const motionMode = enabled ? (!reducedMotion && (toast.closing || toast.animateEntry) ? "smooth" : "none") : undefined;
  const deckStyle = enabled && !reducedMotion
    ? ({
        "--toast-expand-y": `${expandOffsetY}px`,
        "--toast-stack-idx": String(Math.max(0, stackIndex)),
      } as CSSProperties)
    : undefined;

  return (
    <div
      aria-hidden={toast.closing || undefined}
      className="ui-toast"
      aria-atomic="true"
      data-stack-index={stackDepth}
      data-state={toast.closing ? "closing" : "open"}
      data-toast-motion={motionMode}
      data-tone={toast.tone}
      inert={toast.closing || undefined}
      style={deckStyle}
      onBlurCapture={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        focused.current = false;
        schedule();
      }}
      onFocusCapture={() => {
        focused.current = true;
        pause();
      }}
      onMouseEnter={() => {
        hovered.current = true;
        pause();
      }}
      onMouseLeave={() => {
        hovered.current = false;
        schedule();
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch" || (event.target as Element).closest("button")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        pause();
      }}
      onPointerMove={(event) => {
        const start = swipe.current;
        if (!start || start.id !== event.pointerId || reducedMotion) return;
        const dx = Math.max(0, event.clientX - start.x);
        const dy = Math.min(0, event.clientY - start.y);
        event.currentTarget.style.translate = dx + "px " + dy + "px";
      }}
      onPointerUp={(event) => {
        const start = swipe.current;
        if (!start || start.id !== event.pointerId) return;
        if (event.clientX - start.x > 40 || start.y - event.clientY > 40) dismiss(toast.id);
        else event.currentTarget.style.translate = "";
      }}
      onLostPointerCapture={(event) => {
        if (swipe.current?.id !== event.pointerId) return;
        swipe.current = null;
        if (!toast.closing) {
          event.currentTarget.style.translate = "";
          schedule();
        }
      }}
      onTransitionEnd={(event) => {
        if (toast.closing && event.target === event.currentTarget && (event.propertyName === "opacity" || event.propertyName === "transform")) remove(toast.id);
      }}
      ref={element}
      role={toast.closing ? undefined : toast.tone === "error" ? "alert" : "status"}
    >
      <ToneToastCard
        title={toast.message}
        tone={toast.tone === "error" ? "destructive" : toast.tone}
        concealed={enabled && !reducedMotion && !expanded && stackIndex > 0}
        closing={toast.closing}
        closeLabel={`关闭提示：${toast.message}`}
        onDismiss={() => dismiss(toast.id)}
      />
    </div>
  );
}

export function ToastViewport() {
  const state = useContext(ToastStateContext);
  const [isHovered, setHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  if (!state) throw new Error("ToastViewport must be used inside ToastProvider");
  const { toasts, heights } = state;
  const openIds = toasts.filter((toast) => !toast.closing).map((toast) => toast.id);
  const openCount = openIds.length;
  const isExpanded = isHovered || hasFocus || openCount <= 1;

  // 从最新（stackIndex=0）向下累计算扇形展开位置
  const offsetsById = new Map<string, number>();
  let cursorY = 0;
  for (let i = openIds.length - 1; i >= 0; i -= 1) {
    const id = openIds[i];
    offsetsById.set(id, cursorY);
    cursorY += (heights[id] ?? FALLBACK_TOAST_HEIGHT) + STACK_EXPAND_GAP;
  }

  return (
    <div
      role="region"
      aria-label="系统通知"
      className="ui-toast-viewport"
      data-stack-count={String(openCount)}
      data-stack-expanded={isExpanded ? "true" : "false"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setHasFocus(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setHasFocus(false);
        }
      }}
    >
      {toasts.map((toast) => {
        const positionFromOldest = openIds.indexOf(toast.id);
        const stackIndex = positionFromOldest < 0 ? -1 : openCount - 1 - positionFromOldest;
        const expandOffsetY = offsetsById.get(toast.id) ?? 0;
        return (
          <ToastItem
            expandOffsetY={expandOffsetY}
            expanded={isExpanded}
            expire={state.expire}
            key={toast.id}
            onMeasureHeight={state.measureHeight}
            remove={state.remove}
            stackIndex={stackIndex}
            toast={toast}
          />
        );
      })}
    </div>
  );
}
