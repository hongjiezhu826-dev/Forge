"use client";

import { ChevronLeft } from "lucide-react";
import { type PointerEvent, type ReactNode, type RefObject, useCallback, useContext, useId, useLayoutEffect, useRef } from "react";
import { AccessibleOverlay, OverlayOpenContext } from "../../../../lib/client/AccessibleOverlay";
import { animateSpring, clamp, createSpring } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";
import { MobileIconButton } from "./MobilePrimitives";
import "./mobile-interactions.css";

const ENTER_SPRING = { response: 0.30, dampingFraction: 0.86 };
const EXIT_SPRING = { response: 0.22, dampingFraction: 0.90 };
const EDGE_ZONE = 24;
const BACK_DISTANCE = 96;
const BACK_SPEED = 0.45;

export type MobileSubpageFrameProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  onBack: () => void;
  children: ReactNode;
};

type EdgeSwipe = {
  pointerId: number;
  startX: number;
  startY: number;
  width: number;
  lastX: number;
  lastTime: number;
  velocity: number;
  dragging: boolean;
};

type SubpagePanelProps = Omit<MobileSubpageFrameProps, "open"> & {
  titleId: string;
  subtitleId: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
};

function SubpagePanel({
  title,
  subtitle,
  headerRight,
  onBack,
  children,
  titleId,
  subtitleId,
  titleRef,
}: SubpagePanelProps) {
  const open = useContext(OverlayOpenContext);
  const reducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const spring = useRef(createSpring(1));
  const stopAnimation = useRef<(() => void) | undefined>(undefined);
  const gesture = useRef<EdgeSwipe | null>(null);

  const paintProgress = useCallback((offset: number) => {
    const clamped = clamp(offset, 0, 1);
    if (panelRef.current) {
      panelRef.current.style.transform = `translate3d(${(clamped * 100).toFixed(3)}%, 0, 0)`;
    }
    if (scrimRef.current) {
      scrimRef.current.style.opacity = String(1 - clamped);
    }
  }, []);

  const animateTo = useCallback((target: 0 | 1) => {
    stopAnimation.current?.();
    const state = spring.current;
    state.target = target;
    stopAnimation.current = animateSpring(
      state,
      target === 0 ? ENTER_SPRING : EXIT_SPRING,
      paintProgress,
      { immediate: reducedMotion },
    );
  }, [paintProgress, reducedMotion]);

  useLayoutEffect(() => {
    gesture.current = null;
    animateTo(open ? 0 : 1);
    return () => stopAnimation.current?.();
  }, [animateTo, open]);

  function startEdgeSwipe(event: PointerEvent<HTMLDivElement>) {
    const panel = panelRef.current;
    if (!open || !panel || event.button !== 0 || !event.isPrimary || gesture.current) return;
    if (event.clientX - panel.getBoundingClientRect().left > EDGE_ZONE) return;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: Math.max(1, panel.offsetWidth),
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocity: 0,
      dragging: false,
    };
  }

  function moveEdgeSwipe(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.dragging) {
      if (Math.hypot(dx, dy) < 8) return;
      if (dx <= 0 || Math.abs(dy) >= Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      drag.dragging = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      stopAnimation.current?.();
      spring.current.velocity = 0;
    }

    const elapsed = event.timeStamp - drag.lastTime;
    if (elapsed > 0 && event.clientX !== drag.lastX) {
      drag.velocity = (event.clientX - drag.lastX) / elapsed;
      drag.lastX = event.clientX;
      drag.lastTime = event.timeStamp;
    }
    const offset = clamp(dx / drag.width, 0, 1);
    spring.current.value = offset;
    paintProgress(offset);
  }

  function endEdgeSwipe(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (!drag.dragging) return;
    const dx = event.clientX - drag.startX;
    const velocity = cancelled || event.timeStamp - drag.lastTime > 80 ? 0 : drag.velocity;
    if (!cancelled && (dx > BACK_DISTANCE || velocity > BACK_SPEED)) {
      onBack();
      return;
    }
    spring.current.velocity = clamp((velocity * 1000) / drag.width, -10, 10);
    animateTo(0);
  }

  return (
    <>
      <div aria-hidden="true" className="m-subpage-scrim" ref={scrimRef} />
      <div
        className="m-subpage"
        onLostPointerCapture={(event) => {
          // Transferring implicit touch capture from a child also bubbles its lost event here.
          if (event.target === event.currentTarget) endEdgeSwipe(event, true);
        }}
        onPointerCancel={(event) => endEdgeSwipe(event, true)}
        onPointerDown={startEdgeSwipe}
        onPointerMove={moveEdgeSwipe}
        onPointerUp={(event) => endEdgeSwipe(event, false)}
        ref={panelRef}
      >
        <header className="m-subpage__header tone-glass-bar" data-tone-glass-edge="bar">
          <MobileIconButton aria-label="返回" onClick={onBack}>
            <ChevronLeft size={20} />
          </MobileIconButton>
          <div className="m-subpage__heading">
            <h2 id={titleId} title={title} ref={titleRef} tabIndex={-1}>{title}</h2>
            {subtitle ? <p className="m-subpage__subtitle" title={subtitle} id={subtitleId}>{subtitle}</p> : null}
          </div>
          <div className="m-subpage__right">{headerRight ?? null}</div>
        </header>
        <div className="m-subpage__body">{children}</div>
      </div>
    </>
  );
}

export function MobileSubpageFrame(props: MobileSubpageFrameProps) {
  const { open, onBack, subtitle } = props;
  const id = useId();
  const titleId = `${id}-title`;
  const subtitleId = `${id}-subtitle`;
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <AccessibleOverlay
      backdropClassName="m-subpage-overlay"
      describedBy={subtitle ? subtitleId : undefined}
      initialFocusRef={titleRef}
      labelledBy={titleId}
      motion="smooth"
      onClose={onBack}
      open={open}
      surfaceClassName="m-subpage-surface"
      variant="drawer"
    >
      <SubpagePanel {...props} subtitleId={subtitleId} titleId={titleId} titleRef={titleRef} />
    </AccessibleOverlay>
  );
}
