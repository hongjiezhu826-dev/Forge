"use client";

import { ChevronDown } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { animateSpring, clamp, createSpring, lerp } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";

const PILL_SPRING = { response: 0.32, dampingFraction: 0.78 };
const DEFAULT_DURATION_MS = 3200;

export type MobileLivePillOptions = {
  label: string;
  tone?: "brand" | "positive" | "warning" | "danger" | "info";
  detail?: string;
  durationMs?: number;
};

type PillState = { message: MobileLivePillOptions; open: boolean; expanded: boolean };
type LivePillActions = {
  showPill: (options: MobileLivePillOptions) => void;
  clearPill: () => void;
};

const LivePillContext = createContext<LivePillActions | null>(null);
const subscribeToHost = () => () => undefined;
const getHost = () => document.body;
const getServerHost = () => null;

type PillViewProps = { pill: PillState; onToggle: () => void; onExit: () => void };

function PillView({ pill, onToggle, onExit }: PillViewProps) {
  const { message, open, expanded } = pill;
  const { label, tone = "info", detail } = message;
  const detailId = useId();
  const pillRef = useRef<HTMLDivElement>(null);
  const spring = useRef(createSpring(0));
  const reducedMotion = useReducedMotion();

  useLayoutEffect(() => {
    const element = pillRef.current;
    if (!element) return;
    const state = spring.current;
    state.target = open ? 1 : 0;
    return animateSpring(state, PILL_SPRING, (progress) => {
      element.style.transform = `translate3d(0, ${lerp(-12, 0, progress)}px, 0) scale(${lerp(0.94, 1, progress)})`;
      element.style.opacity = String(clamp(progress, 0, 1));
    }, { immediate: reducedMotion, onRest: open ? undefined : onExit });
  }, [onExit, open, reducedMotion]);

  const content = <><span aria-hidden="true" className="m-live-pill__dot" /><span>{label}</span></>;

  return (
    <div aria-hidden={!open || undefined} className="m-live-pill" data-tone={tone} inert={!open} ref={pillRef}>
      {detail ? (
        <>
          <button
            aria-controls={detailId}
            aria-expanded={expanded}
            className="m-control m-live-pill__label m-live-pill__trigger"
            onClick={onToggle}
            type="button"
          >
            {content}
            <ChevronDown aria-hidden="true" className="m-live-pill__chevron" size={16} />
          </button>
          <p className="m-live-pill__detail" hidden={!expanded} id={detailId}>{detail}</p>
        </>
      ) : <div className="m-live-pill__label">{content}</div>}
    </div>
  );
}

export function MobileLivePillProvider({ children }: { children: ReactNode }) {
  const [pill, setPill] = useState<PillState | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const host = useSyncExternalStore<HTMLElement | null>(subscribeToHost, getHost, getServerHost);

  const clearPill = useCallback(() => {
    window.clearTimeout(timer.current);
    setPill((current) => current?.open ? { ...current, open: false } : current);
  }, []);

  const showPill = useCallback((message: MobileLivePillOptions) => {
    window.clearTimeout(timer.current);
    setPill({ message, open: true, expanded: false });
    const durationMs = message.durationMs ?? DEFAULT_DURATION_MS;
    if (durationMs > 0) timer.current = window.setTimeout(clearPill, durationMs);
  }, [clearPill]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const finishExit = useCallback(() => setPill((current) => current?.open ? current : null), []);
  const toggleDetail = useCallback(() => {
    setPill((current) => current?.open ? { ...current, expanded: !current.expanded } : current);
  }, []);
  const actions = useMemo(() => ({ showPill, clearPill }), [showPill, clearPill]);

  return (
    <LivePillContext.Provider value={actions}>
      {children}
      {host && createPortal(
        <div data-overlay-interactive-layer="true">
          <span aria-atomic="true" className="m-live-pill__announcement" role="status">{pill?.open ? pill.message.label : ""}</span>
          {pill && <PillView pill={pill} onExit={finishExit} onToggle={toggleDetail} />}
        </div>,
        host,
      )}
    </LivePillContext.Provider>
  );
}

export function useMobileLivePill(): LivePillActions {
  const actions = useContext(LivePillContext);
  if (!actions) throw new Error("useMobileLivePill requires MobileLivePillProvider");
  return actions;
}
