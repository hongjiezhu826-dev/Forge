"use client";

import { AnimatePresence, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import {
  TONE_PAGE_ENTER_TRANSITION,
  TONE_PAGE_EXIT_TRANSITION,
  TONE_PAGE_TRAVEL,
  TONE_REDUCED_TRANSITION,
} from "../motion-tokens";
import { useReducedMotion, useToneInstantMotion } from "../runtime";

export type TonePageTransitionKind = "sibling" | "forward" | "back" | "fade" | "none";

export interface TonePageTransitionProps {
  /** Key identifying the active page/route segment (e.g. pathname or view id). */
  transitionKey: string | number;
  /** Spatial navigation relationship: `"sibling"` (default), `"forward"`, `"back"`, `"fade"`, or `"none"`. */
  kind?: TonePageTransitionKind;
  /** `"enter"` (default) animates newly mounted views without delaying unmounts; `"presence"` runs full exit + enter via AnimatePresence. */
  mode?: "enter" | "presence";
  /** Optional shared-element or page view-transition-name applied to the container. */
  viewTransitionName?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Router-agnostic page transition container following Tone UI spatial motion rules:
 * - Sibling / Fade: calm 180ms opacity cross-fade with 0px travel
 * - Forward / Back: restrained 14px directional travel + 180ms settle (exit 120ms)
 * - None: 0ms instant cut for high-frequency utility views
 * - Automatically degrades to 120ms opacity-only under `prefers-reduced-motion: reduce`
 */
export function TonePageTransition({
  transitionKey,
  kind = "sibling",
  mode = "enter",
  viewTransitionName,
  className = "",
  children,
}: TonePageTransitionProps) {
  const reduced = useReducedMotion();
  const instant = useToneInstantMotion();
  if (kind === "none" || instant) {
    return (
      <div
        className={toneCn("min-w-0", className)}
        style={viewTransitionName ? { viewTransitionName } : undefined}
      >
        {children}
      </div>
    );
  }

  const travelX =
    reduced || kind === "sibling" || kind === "fade"
      ? 0
      : kind === "forward"
        ? TONE_PAGE_TRAVEL
        : -TONE_PAGE_TRAVEL;

  const exitX =
    reduced || kind === "sibling" || kind === "fade"
      ? 0
      : kind === "forward"
        ? -Math.round(TONE_PAGE_TRAVEL * 0.45)
        : Math.round(TONE_PAGE_TRAVEL * 0.7);

  const enterTransition = reduced ? TONE_REDUCED_TRANSITION : TONE_PAGE_ENTER_TRANSITION;
  const exitTransition = reduced ? TONE_REDUCED_TRANSITION : TONE_PAGE_EXIT_TRANSITION;
  const style = viewTransitionName ? { viewTransitionName } : undefined;

  if (mode === "presence") {
    return (
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={transitionKey}
          initial={{ opacity: 0, x: travelX }}
          animate={{ opacity: 1, x: 0, transition: enterTransition }}
          exit={{ opacity: 0, x: exitX, transition: exitTransition }}
          className={toneCn("min-w-0", className)}
          style={style}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence initial={false}>
      <motion.div
        key={transitionKey}
        initial={{ opacity: 0, x: travelX }}
        animate={{ opacity: 1, x: 0 }}
        transition={enterTransition}
        className={toneCn("min-w-0", className)}
        style={style}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

export const PageTransition = TonePageTransition;
