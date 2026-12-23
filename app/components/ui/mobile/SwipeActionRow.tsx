"use client";

import { type PointerEvent, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { animateSpring, clamp, createSpring } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";
import "./mobile-interactions.css";

export type SwipeActionTone = "positive" | "brand" | "danger" | "neutral";

export type SwipeActionItem = {
  id: string;
  label: string;
  tone: SwipeActionTone;
  onTrigger: () => Promise<void> | void;
};

export type SwipeActionRowProps = {
  actions: readonly SwipeActionItem[];
  itemLabel: string;
  disabled?: boolean;
  collapseOnSuccess?: boolean;
  children: ReactNode;
  className?: string;
};

const SNAP_SPRING = { response: 0.30, dampingFraction: 0.80 };
const LOCK_THRESHOLD = 10;
const REVEAL_THRESHOLD = 52;
const RUBBER_FACTOR = 0.28;

type SwipeGesture = {
  pointerId: number;
  startX: number;
  startY: number;
  startOffset: number;
  axis: "pending" | "horizontal" | "vertical";
};

export function SwipeActionRow({
  actions,
  itemLabel,
  disabled = false,
  collapseOnSuccess = false,
  children,
  className,
}: SwipeActionRowProps) {
  const reducedMotion = useReducedMotion();
  const contentRef = useRef<HTMLDivElement>(null);
  const offsetSpring = useRef(createSpring(0));
  const stopAnimation = useRef<(() => void) | undefined>(undefined);
  const gesture = useRef<SwipeGesture | null>(null);
  const suppressClick = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const maxReveal = Math.min(144, actions.length * 72);
  const interactive = !disabled && actions.length > 0 && !collapsed;

  const paintOffset = useCallback((offset: number) => {
    const content = contentRef.current;
    if (!content) return;
    content.style.transform = `translate3d(${-offset}px, 0, 0)`;
    content.parentElement!.toggleAttribute("data-revealing", offset > 0);
  }, []);

  const snapTo = useCallback((target: number) => {
    stopAnimation.current?.();
    const state = offsetSpring.current;
    state.target = target;
    setRevealed(target > 0);
    stopAnimation.current = animateSpring(state, SNAP_SPRING, paintOffset, { immediate: reducedMotion });
  }, [paintOffset, reducedMotion]);

  useLayoutEffect(() => () => stopAnimation.current?.(), []);

  useLayoutEffect(() => {
    if (!interactive) return;
    const content = contentRef.current!;
    // Keep a horizontal fling from consuming the next tap. Vertical scrolling stays native.
    const onTouchMove = (event: TouchEvent) => {
      if (gesture.current?.axis === "horizontal" && event.touches.length === 1 && event.cancelable) {
        event.preventDefault();
      }
    };
    content.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => content.removeEventListener("touchmove", onTouchMove);
  }, [interactive]);

  useLayoutEffect(() => {
    if (!interactive && offsetSpring.current.value !== 0) snapTo(0);
  }, [interactive, snapTo]);

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    if (!interactive || busyActionId || event.button !== 0 || !event.isPrimary || gesture.current) return;
    suppressClick.current = false;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffset: offsetSpring.current.value,
      axis: "pending",
    };
  }

  function moveSwipe(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (drag.axis === "pending") {
      if (Math.hypot(dx, dy) < LOCK_THRESHOLD) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        drag.axis = "vertical";
        return;
      }
      drag.axis = "horizontal";
      event.currentTarget.setPointerCapture(event.pointerId);
      stopAnimation.current?.();
      offsetSpring.current.velocity = 0;
    }

    if (drag.axis !== "horizontal") return;
    const raw = drag.startOffset - dx;
    let offset = raw;
    if (raw < 0) offset = raw * RUBBER_FACTOR;
    else if (raw > maxReveal) offset = maxReveal + (raw - maxReveal) * RUBBER_FACTOR;
    offsetSpring.current.value = clamp(offset, -24, maxReveal + 42);
    paintOffset(offsetSpring.current.value);
  }

  function finishSwipe(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (drag.axis !== "horizontal") return;
    suppressClick.current = true;
    const shouldOpen = !cancelled && offsetSpring.current.value >= REVEAL_THRESHOLD;
    snapTo(shouldOpen ? maxReveal : 0);
  }

  async function triggerAction(action: SwipeActionItem) {
    if (busyActionId || disabled) return;
    setBusyActionId(action.id);
    try {
      await action.onTrigger();
      if (collapseOnSuccess) setCollapsed(true);
      else snapTo(0);
    } catch {
      snapTo(0);
    } finally {
      setBusyActionId(null);
    }
  }

  return (
    <div
      className={["m-swipe-row", className].filter(Boolean).join(" ")}
      data-collapsed={collapsed || undefined}
      data-revealed={revealed || undefined}
    >
      <div className="m-swipe-row__clip">
        <div className="m-swipe-row__frame">
          {actions.length > 0 && (
            <div aria-hidden={!revealed} className="m-swipe-row__actions" inert={!revealed}>
              {actions.map((action) => (
                <button
                  className="m-control m-swipe-row__action"
                  data-tone={action.tone}
                  disabled={Boolean(busyActionId) || disabled}
                  key={action.id}
                  onClick={() => void triggerAction(action)}
                  type="button"
                >
                  {busyActionId === action.id ? "处理中" : action.label}
                </button>
              ))}
            </div>
          )}
          <div
            className="m-swipe-row__content"
            onClickCapture={(event) => {
              if (!suppressClick.current) return;
              suppressClick.current = false;
              event.preventDefault();
              event.stopPropagation();
            }}
            onLostPointerCapture={event => {
              // Touch capture moves from the pressed label to the row during a horizontal drag.
              if (event.target === event.currentTarget) finishSwipe(event, true);
            }}
            onPointerCancel={(event) => finishSwipe(event, true)}
            onPointerDown={startSwipe}
            onPointerMove={moveSwipe}
            onPointerUp={(event) => finishSwipe(event, false)}
            ref={contentRef}
          >
            {children}
            {revealed && <button type="button" className="m-control m-swipe-row__summary" aria-label={"收起操作 " + itemLabel}
              style={{ insetInlineStart: maxReveal }} onClick={() => snapTo(0)}>
              <span>{itemLabel}</span>
            </button>}
          </div>
        </div>
      </div>
    </div>
  );
}
