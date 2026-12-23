"use client";

import { X } from "lucide-react";
import { type PointerEvent, type ReactNode, type RefObject, useCallback, useContext, useId, useLayoutEffect, useRef } from "react";
import { ToneGlassSurfaceProvider } from "../../../../vendor/tone/runtime";
import { useToneVisualViewport } from "../../../../vendor/tone/visual-viewport";
import { AccessibleOverlay, OverlayOpenContext } from "../../../../lib/client/AccessibleOverlay";
import { animateSpring, clamp, createSpring } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";
import { MobileIconButton } from "./MobilePrimitives";

const SHEET_SPRING = { response: 0.3, dampingFraction: 0.84 };
const SHEET_EXIT_SPRING = { response: 0.2, dampingFraction: 0.88 };
const DISMISS_DISTANCE = 100;
const DISMISS_SPEED = 0.5;

export type MobileSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
};

type SheetDrag = {
  pointerId: number;
  startY: number;
  startOffset: number;
  height: number;
  lastY: number;
  lastTime: number;
  velocity: number;
};

type SheetPanelProps = Omit<MobileSheetProps, "open"> & {
  titleId: string;
  subtitleId: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
};

function SheetPanel({ onClose, title, subtitle, footer, children, titleId, subtitleId, titleRef }: SheetPanelProps) {
  const open = useContext(OverlayOpenContext);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const spring = useRef(createSpring(1));
  const gesture = useRef<SheetDrag | null>(null);
  const stopAnimation = useRef<(() => void) | undefined>(undefined);
  const reducedMotion = useReducedMotion();

  const paintSheet = useCallback((offset: number) => {
    const panel = panelRef.current;
    const scrim = scrimRef.current;
    if (panel) {
      panel.style.transform = `translate3d(0, ${offset * 100}%, 0)`;
      panel.style.opacity = String(1 - clamp((offset - 0.6) / 0.4, 0, 1));
    }
    if (scrim) scrim.style.opacity = String(1 - clamp(offset, 0, 1));
  }, []);

  const moveSheet = useCallback((target: 0 | 1) => {
    stopAnimation.current?.();
    const state = spring.current;
    state.target = target;
    const spec = target === 0 ? SHEET_SPRING : SHEET_EXIT_SPRING;
    stopAnimation.current = animateSpring(state, spec, paintSheet, { immediate: reducedMotion });
  }, [paintSheet, reducedMotion]);

  useLayoutEffect(() => {
    gesture.current = null;
    moveSheet(open ? 0 : 1);
    return () => stopAnimation.current?.();
  }, [moveSheet, open]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const panel = panelRef.current;
    if (!open || !panel || event.button !== 0 || !event.isPrimary || gesture.current) return;
    stopAnimation.current?.();
    spring.current.velocity = 0;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startOffset: spring.current.value,
      height: panel.offsetHeight,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
    };
  }

  function followPointer(event: PointerEvent<HTMLDivElement>, drag: SheetDrag) {
    const rawOffset = drag.startOffset + (event.clientY - drag.startY) / drag.height;
    const offset = rawOffset < 0 ? rawOffset * 0.16 : rawOffset;
    const elapsed = event.timeStamp - drag.lastTime;
    if (elapsed > 0 && event.clientY !== drag.lastY) {
      drag.velocity = (event.clientY - drag.lastY) / elapsed;
      drag.lastY = event.clientY;
      drag.lastTime = event.timeStamp;
    }
    spring.current.value = offset;
    paintSheet(offset);
  }

  function dragSheet(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (drag?.pointerId === event.pointerId) followPointer(event, drag);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (!cancelled) followPointer(event, drag);

    const velocity = cancelled || event.timeStamp - drag.lastTime > 80 ? 0 : drag.velocity;
    spring.current.velocity = clamp((velocity * 1000) / drag.height, -12, 12);
    moveSheet(0);
    if (!cancelled && (event.clientY - drag.startY > DISMISS_DISTANCE || velocity > DISMISS_SPEED)) onClose();
  }

  return (
    <>
      <div aria-hidden="true" className="m-sheet-scrim" ref={scrimRef} />
      <div className="m-sheet tone-glass-floating" ref={panelRef} data-tone-glass-surface="true">
        <div
          aria-hidden="true"
          className="m-sheet__grab-zone"
          onLostPointerCapture={(event) => finishDrag(event, true)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onPointerDown={startDrag}
          onPointerMove={dragSheet}
          onPointerUp={(event) => finishDrag(event, false)}
        >
          <span />
        </div>
        <header className="m-sheet__header">
          <h2 id={titleId} title={title} ref={titleRef} tabIndex={-1}>{title}</h2>
          <MobileIconButton aria-label="关闭" onClick={onClose}><X size={20} /></MobileIconButton>
        </header>
        <div className="m-sheet__body tone-scrollbar">
          {subtitle && <p className="m-sheet__subtitle" id={subtitleId}>{subtitle}</p>}
          {children}
        </div>
        {footer != null && <footer className="m-sheet__footer">{footer}</footer>}
      </div>
    </>
  );
}

export function MobileSheet(props: MobileSheetProps) {
  const { open, onClose, subtitle } = props;
  useToneVisualViewport({enabled: open});
  const id = useId();
  const titleId = `${id}-title`;
  const subtitleId = `${id}-subtitle`;
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <AccessibleOverlay
      backdropClassName="m-sheet-overlay"
      describedBy={subtitle ? subtitleId : undefined}
      initialFocusRef={titleRef}
      labelledBy={titleId}
      motion="smooth"
      onClose={onClose}
      open={open}
      surfaceClassName="m-sheet-surface"
      variant="drawer"
    >
      <ToneGlassSurfaceProvider tier="floating">
        <SheetPanel {...props} subtitleId={subtitleId} titleId={titleId} titleRef={titleRef} />
      </ToneGlassSurfaceProvider>
    </AccessibleOverlay>
  );
}
