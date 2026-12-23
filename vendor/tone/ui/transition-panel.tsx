"use client";

import { AnimatePresence, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import {
  resolveToneTransition,
  TONE_DURATIONS,
  TONE_EASE_DRAWER,
  TONE_EXIT_TRANSITION,
  TONE_SPRING_GENTLE,
} from "../motion-tokens";
import { useIsomorphicLayoutEffect, useToneMotionMode } from "../runtime";

/**
 * Family Drawer / Motion Primitives style height-morphing view transition panel.
 * Keeps caller `className`/`style` (padding, border, glass surface) on a static outer wrapper
 * and animates `height` on a paddingless inner `<motion.div>` so `ResizeObserver` measurements
 * never clash with outer `box-sizing: border-box` padding/border.
 * Applies `overflow-hidden` strictly while height or content animations are active
 * and restores `overflow-visible` once transitions settle.
 */
export function ToneTransitionPanel({
  activeKey,
  direction = 1,
  className = "",
  style,
  children,
}: {
  activeKey: string | number;
  direction?: number;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const mode = useToneMotionMode();
  const reduced = mode !== "normal";
  const innerRef = React.useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = React.useState<number | "auto">("auto");
  const [isAnimating, setIsAnimating] = React.useState(false);
  const prevKeyRef = React.useRef(activeKey);
  const lastHeightRef = React.useRef<number | null>(null);
  const heightAnimatingRef = React.useRef(false);
  const contentAnimatingRef = React.useRef(false);

  const settleIfDone = React.useCallback(() => {
    if (!heightAnimatingRef.current && !contentAnimatingRef.current) {
      setIsAnimating(false);
    }
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (prevKeyRef.current !== activeKey) {
      prevKeyRef.current = activeKey;
      if (!reduced) {
        contentAnimatingRef.current = true;
        setIsAnimating(true);
      } else {
        heightAnimatingRef.current = false;
        contentAnimatingRef.current = false;
        setIsAnimating(false);
      }
    }
  }, [activeKey, reduced]);

  useIsomorphicLayoutEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height;
      if (h > 0) {
        const rounded = Math.round(h * 10) / 10;
        if (lastHeightRef.current !== null && lastHeightRef.current !== rounded && !reduced) {
          heightAnimatingRef.current = true;
          setIsAnimating(true);
        }
        lastHeightRef.current = rounded;
        setHeight(rounded);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeKey, reduced]);

  const offset = direction >= 0 ? 20 : -20;
  const heightTransition = resolveToneTransition(
    { duration: TONE_DURATIONS.sheet, ease: TONE_EASE_DRAWER },
    mode
  );
  const enterTransition = resolveToneTransition(TONE_SPRING_GENTLE, mode);
  const exitTransition = resolveToneTransition(TONE_EXIT_TRANSITION, mode);

  return (
    <div className={toneCn("relative", className)} style={style}>
      <motion.div
        animate={{ height: reduced ? "auto" : height }}
        transition={heightTransition}
        onAnimationComplete={() => {
          heightAnimatingRef.current = false;
          settleIfDone();
        }}
        className={toneCn("relative w-full", isAnimating ? "overflow-hidden" : "overflow-visible")}
      >
        <div ref={innerRef} className="flow-root">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={activeKey}
              initial={
                mode === "instant" ? false : reduced ? { opacity: 0 } : { opacity: 0, x: offset }
              }
              animate={{ opacity: 1, x: 0 }}
              exit={
                reduced
                  ? { opacity: 0, transition: exitTransition }
                  : {
                      opacity: 0,
                      x: -offset * 0.65,
                      transition: exitTransition,
                    }
              }
              transition={enterTransition}
              onAnimationComplete={() => {
                contentAnimatingRef.current = false;
                settleIfDone();
              }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}

export const TransitionPanel = ToneTransitionPanel;
