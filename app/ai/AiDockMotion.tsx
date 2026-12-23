"use client";

import { useLayoutEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useSiteMotion } from "../components/ui/Motion";
import "./aiDock.css";

type ContentState = "open" | "closing" | "closed";

function animateDock(frame: HTMLElement, content: HTMLElement, expanded: boolean) {
  const expandedHeight = frame.getBoundingClientRect().height;
  const collapsedHeight = expandedHeight - content.getBoundingClientRect().height;
  const style = getComputedStyle(frame);
  const open = { height: `${expandedHeight}px`, borderRadius: style.borderTopLeftRadius, boxShadow: style.boxShadow };
  const closed = {
    height: `${collapsedHeight}px`,
    borderRadius: `${collapsedHeight / 2}px`,
    boxShadow: style.getPropertyValue("--shadow-popover").trim(),
  };
  return frame.animate(expanded ? [closed, open] : [open, closed], {
    duration: parseFloat(style.getPropertyValue("--ai-dock-morph-duration")),
    easing: style.getPropertyValue("--ai-dock-morph-curve").trim(),
    fill: "both",
  });
}

export function useAiDockContent(expanded: boolean) {
  const { enabled, reducedMotion, getInputMode } = useSiteMotion();
  const frameRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const lastFrame = useRef<{ element: HTMLElement | null; expanded: boolean } | null>(null);
  const id = useId();
  const [presence, setPresence] = useState(() => ({
    expanded, present: expanded, enabled, reducedMotion,
    animate: false,
  }));

  if (presence.expanded !== expanded || presence.enabled !== enabled || presence.reducedMotion !== reducedMotion) {
    const animate = presence.expanded !== expanded && enabled && !reducedMotion && getInputMode() === "pointer";
    setPresence({ expanded, present: expanded || (animate && presence.present), animate, enabled, reducedMotion });
  }

  const present = expanded || (enabled && !reducedMotion && presence.present);
  const state: ContentState = expanded ? "open" : present ? "closing" : "closed";
  const animate = presence.animate && !reducedMotion;

  useLayoutEffect(() => {
    if (enabled && !expanded && contentRef.current?.contains(document.activeElement)) {
      toggleRef.current?.focus({ preventScroll: true });
    }
  }, [enabled, expanded]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const content = contentRef.current;
    const active = animationRef.current;
    const previous = lastFrame.current;
    lastFrame.current = { element: frame, expanded };
    if (!animate || !present || !frame || !content || previous?.element !== frame) {
      active?.cancel();
      animationRef.current = null;
      return;
    }
    if (previous.expanded === expanded) return;
    const animation = active ?? animateDock(frame, content, expanded);
    if (active) animation.reverse();
    animationRef.current = animation;
    animation.onfinish = () => {
      if (animationRef.current !== animation) return;
      if (expanded) {
        animation.cancel();
        animationRef.current = null;
      } else {
        setPresence(current => ({ ...current, present: false }));
      }
    };
  });

  useLayoutEffect(() => () => {
    animationRef.current?.cancel();
    animationRef.current = null;
  }, []);

  return {
    state,
    rendered: enabled || expanded,
    toggleProps: { "aria-controls": id, "aria-expanded": expanded },
    frameRef,
    toggleRef,
    contentRef,
    contentProps: {
      id,
      hidden: !present,
      inert: !expanded || undefined,
      "aria-hidden": !expanded || undefined,
      "data-state": state,
      "data-motion": enabled ? (animate ? "smooth" : "none") : undefined,
    },
  };
}

export function AiDockFrame({ children, expanded, contentState, status, frameRef }: {
  children: ReactNode;
  expanded: boolean;
  contentState: ContentState;
  status: string;
  frameRef: RefObject<HTMLElement | null>;
}) {
  const { enabled, reducedMotion, getInputMode } = useSiteMotion();
  const [entryMotion] = useState(() => !reducedMotion && getInputMode() === "pointer");
  return <section
    aria-label="AI 运行浮窗"
    className="ai-run-dock"
    ref={frameRef}
    data-expanded={String(expanded)}
    data-content-state={contentState}
    data-motion={enabled ? "smooth" : undefined}
    data-entry-motion={entryMotion ? "smooth" : "none"}
    data-overlay-interactive-layer="true"
    data-status={status}
  ><div className="ai-run-dock__layout">{children}</div></section>;
}
