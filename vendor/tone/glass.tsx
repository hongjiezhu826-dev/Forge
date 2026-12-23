"use client";

import * as React from "react";
import { toneCn } from "./cn";
import { ToneGlassSurfaceProvider, type ToneGlassTier } from "./runtime";

export {
  ToneGlassSurfaceContext,
  ToneGlassSurfaceProvider,
  ToneGlassSwap,
  ToneGlassTierContext,
  useToneGlassContext,
  type ToneGlassContextState,
  type ToneGlassSurfaceLevel,
  type ToneGlassSurfaceProviderProps,
  type ToneGlassSwapProps,
  type ToneGlassTier,
} from "./runtime";

/* ==========================================================================
 * Tone UI · Pure CSS Refined Glass & Tactile Surface Primitives
 *
 * - Pure CSS compositor architecture: zero DOM snapshots, zero canvas overhead, zero SVG filter quirks.
 * - Uses native browser compositor `backdrop-filter` + calibrated dual-layer 1px
 *   specular inner highlights + light/dark adaptive tinting + solid fallback on
 *   `[data-tone-surface="solid"]`, `prefers-reduced-transparency`, and `forced-colors`.
 * ========================================================================== */

export type ToneGlassGlintMode = "press" | "hover" | "both";

function isGlassMotionReduced(): boolean {
  if (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-tone-motion") === "instant"
  ) {
    return true;
  }
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Zero-rerender CSS custom property press-glint handler for tactile surfaces.
 * Caches element bounds on pointer enter/down and coalesces pointermove writes via rAF.
 */
export function useToneGlassGlint(enabled = true, options: { mode?: ToneGlassGlintMode } = {}) {
  const mode = options.mode ?? "press";
  const allowHover = mode === "hover" || mode === "both";
  const allowPress = mode === "press" || mode === "both";

  const rectRef = React.useRef<DOMRect | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const pendingMoveRef = React.useRef<{ el: HTMLElement; clientX: number; clientY: number } | null>(
    null
  );

  const cancelPendingMove = React.useCallback(() => {
    if (rafRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingMoveRef.current = null;
  }, []);

  React.useEffect(() => cancelPendingMove, [cancelPendingMove]);

  const applyPoint = React.useCallback(
    (el: HTMLElement, clientX: number, clientY: number, forceMeasure = false) => {
      const rect = !forceMeasure && rectRef.current ? rectRef.current : el.getBoundingClientRect();
      rectRef.current = rect;
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Math.round(((clientX - rect.left) / rect.width) * 1000) / 10;
      const y = Math.round(((clientY - rect.top) / rect.height) * 1000) / 10;
      el.style.setProperty("--tone-glint-x", `${x}%`);
      el.style.setProperty("--tone-glint-y", `${y}%`);
    },
    []
  );

  const onPointerEnter = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || !allowHover || e.pointerType !== "mouse" || isGlassMotionReduced()) return;
      rectRef.current = e.currentTarget.getBoundingClientRect();
    },
    [enabled, allowHover]
  );

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || !allowHover || e.pointerType !== "mouse" || isGlassMotionReduced()) return;
      pendingMoveRef.current = { el: e.currentTarget, clientX: e.clientX, clientY: e.clientY };
      if (rafRef.current !== null || typeof window === "undefined") return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const pending = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (!pending) return;
        applyPoint(pending.el, pending.clientX, pending.clientY, false);
        pending.el.style.setProperty("--tone-glint-o", "0.55");
      });
    },
    [enabled, allowHover, applyPoint]
  );

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || !allowPress || e.button !== 0 || isGlassMotionReduced()) return;
      cancelPendingMove();
      const el = e.currentTarget;
      applyPoint(el, e.clientX, e.clientY, true);
      el.dataset.toneGlassPress = "true";
      el.style.setProperty("--tone-glint-o", "1");
    },
    [enabled, allowPress, applyPoint, cancelPendingMove]
  );

  const releasePress = React.useCallback(
    (el: HTMLElement) => {
      delete el.dataset.toneGlassPress;
      el.style.setProperty("--tone-glint-o", allowHover ? "0.55" : "0");
    },
    [allowHover]
  );

  const onPointerUp = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => releasePress(e.currentTarget),
    [releasePress]
  );

  const onPointerCancel = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      cancelPendingMove();
      rectRef.current = null;
      releasePress(e.currentTarget);
    },
    [cancelPendingMove, releasePress]
  );

  const onPointerLeave = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      cancelPendingMove();
      rectRef.current = null;
      delete e.currentTarget.dataset.toneGlassPress;
      e.currentTarget.style.setProperty("--tone-glint-o", "0");
    },
    [cancelPendingMove]
  );

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (!enabled || !allowPress || e.repeat || isGlassMotionReduced()) return;
      if (e.key !== " " && e.key !== "Enter") return;
      const el = e.currentTarget;
      el.style.setProperty("--tone-glint-x", "50%");
      el.style.setProperty("--tone-glint-y", "50%");
      el.dataset.toneGlassPress = "true";
      el.style.setProperty("--tone-glint-o", "1");
    },
    [enabled, allowPress]
  );

  const onKeyUp = React.useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key !== " " && e.key !== "Enter") return;
      releasePress(e.currentTarget);
    },
    [releasePress]
  );

  const onBlur = React.useCallback((e: React.FocusEvent<HTMLElement>) => {
    delete e.currentTarget.dataset.toneGlassPress;
    e.currentTarget.style.setProperty("--tone-glint-o", "0");
  }, []);

  return {
    onPointerEnter,
    onPointerMove,
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    onKeyDown,
    onKeyUp,
    onBlur,
  };
}

export type ToneGlassRadius = "none" | "md" | "lg" | "xl" | "pill";
export type ToneGlassClarity = "clear" | "regular" | "frosted" | "tinted";

export interface ToneGlassOptics {
  /** Normalized clarity calibration index (0 = clear crystal, 100 = dense tinted). */
  frost: number;
  clarity: ToneGlassClarity;
  blurPx: number;
  saturate: number;
  tintPercent: number;
  darkTintPercent: number;
  rimOpacity: number;
  barBlurPx: number;
  barTintPercent: number;
  sheenPercent: number;
  refractionScale: number;
  dispersionPx: number;
}

export function resolveToneGlassOptics(frostInput: number): ToneGlassOptics {
  const frost = Math.max(0, Math.min(100, Math.round(frostInput)));
  const t = frost / 100;
  const clarity: ToneGlassClarity =
    frost < 22 ? "clear" : frost < 52 ? "regular" : frost < 80 ? "frosted" : "tinted";
  const blurPx = Math.round(4 + t * 24);
  const tintPercent = Math.round(14 + t * 72);
  return {
    frost,
    clarity,
    blurPx,
    saturate: Number((1.65 + Math.sin(t * Math.PI) * 0.45).toFixed(2)),
    tintPercent,
    darkTintPercent: Math.round(12 + t * 68),
    rimOpacity: Number((0.92 - t * 0.36).toFixed(2)),
    barBlurPx: blurPx + 4,
    barTintPercent: Math.min(94, tintPercent + 12),
    sheenPercent: Math.round(36 - t * 22),
    refractionScale: 0,
    dispersionPx: 0,
  };
}

/** Single-source clarity stop table derived directly from `resolveToneGlassOptics` (1:1 parity with tokens.css). */
export const TONE_GLASS_CLARITY_STOPS: ReadonlyArray<ToneGlassOptics & { id: ToneGlassClarity }> = (
  [
    ["clear", 10],
    ["regular", 35],
    ["frosted", 68],
    ["tinted", 92],
  ] as const
).map(([id, frost]) => ({ id, ...resolveToneGlassOptics(frost) }));

export interface ToneGlassProps extends React.HTMLAttributes<HTMLElement> {
  /** Render host HTML element (default `"div"`). */
  as?: "div" | "section" | "aside" | "header" | "nav" | "footer" | "article" | "button";
  /** Optional button type when `as="button"`. */
  type?: "button" | "submit" | "reset";
  /** Strict overlay-only glass tier: sticky chrome bar (`"bar"`) or floating overlay (`"floating"`, default). */
  tier?: ToneGlassTier;
  rounded?: ToneGlassRadius;
  interactive?: boolean;
  glintMode?: ToneGlassGlintMode;
  children?: React.ReactNode;
}

const RADIUS_CLASS: Record<ToneGlassRadius, string> = {
  none: "rounded-none",
  md: "rounded-[var(--tone-radius-md)]",
  lg: "rounded-[var(--tone-radius-lg)]",
  xl: "rounded-[var(--tone-radius-xl)]",
  pill: "rounded-[var(--tone-radius-pill)]",
};

export const ToneGlass = React.forwardRef<HTMLElement, ToneGlassProps>(function ToneGlass(
  {
    as = "div",
    tier = "floating",
    rounded = "xl",
    interactive = false,
    glintMode = "press",
    className = "",
    style,
    onPointerEnter,
    onPointerMove,
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    onKeyDown,
    onKeyUp,
    onBlur,
    children,
    ...rest
  },
  forwardedRef
) {
  const resolvedTier: ToneGlassTier = tier === "bar" ? "bar" : "floating";
  const glint = useToneGlassGlint(interactive, { mode: glintMode });
  const tierClass = resolvedTier === "bar" ? "tone-glass-bar" : "tone-glass-floating";

  const interactiveHandlers = interactive
    ? {
        onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
          glint.onPointerEnter(e);
          onPointerEnter?.(e);
        },
        onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
          glint.onPointerMove(e);
          onPointerMove?.(e);
        },
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
          glint.onPointerDown(e);
          onPointerDown?.(e);
        },
        onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
          glint.onPointerUp(e);
          onPointerUp?.(e);
        },
        onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
          glint.onPointerCancel(e);
          onPointerCancel?.(e);
        },
        onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
          glint.onPointerLeave(e);
          onPointerLeave?.(e);
        },
        onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
          glint.onKeyDown(e);
          onKeyDown?.(e);
        },
        onKeyUp: (e: React.KeyboardEvent<HTMLElement>) => {
          glint.onKeyUp(e);
          onKeyUp?.(e);
        },
        onBlur: (e: React.FocusEvent<HTMLElement>) => {
          glint.onBlur(e);
          onBlur?.(e);
        },
      }
    : {
        onPointerEnter,
        onPointerMove,
        onPointerDown,
        onPointerUp,
        onPointerCancel,
        onPointerLeave,
        onKeyDown,
        onKeyUp,
        onBlur,
      };

  const Component = as as React.ElementType;

  return (
    <ToneGlassSurfaceProvider tier={resolvedTier}>
      <Component
        ref={forwardedRef}
        data-tone-glass-surface="true"
        data-tone-glass-edge={resolvedTier === "bar" ? "bar" : undefined}
        style={style}
        {...interactiveHandlers}
        className={toneCn(
          "relative overflow-hidden border text-[var(--tone-ink)]",
          tierClass,
          RADIUS_CLASS[rounded],
          interactive && "tone-glass-interactive tone-pressable",
          className
        )}
        {...rest}
      >
        {children}
      </Component>
    </ToneGlassSurfaceProvider>
  );
});

export interface ToneGlassPillProps extends React.HTMLAttributes<HTMLElement> {
  ref?: React.Ref<HTMLElement>;
  as?: "div" | "button";
  type?: "button";
  interactive?: boolean;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  children?: React.ReactNode;
}

export function ToneGlassPill({
  ref,
  interactive = false,
  icon,
  badge,
  className = "",
  children,
  ...rest
}: ToneGlassPillProps) {
  return (
    <ToneGlass
      ref={ref}
      tier="floating"
      rounded="pill"
      interactive={interactive}
      className={toneCn("inline-flex items-center gap-2 px-3.5 py-1.5", className)}
      {...rest}
    >
      {icon}
      {children}
      {badge}
    </ToneGlass>
  );
}

export interface ToneScrollHeaderProps extends React.HTMLAttributes<HTMLElement> {
  scrollTarget?: React.RefObject<HTMLElement | null>;
  /** Alias for `scrollTarget`. */
  scrollTargetRef?: React.RefObject<HTMLElement | null>;
  sticky?: boolean;
  threshold?: number;
  blur?: boolean;
  progressiveBlur?: boolean;
  children?: React.ReactNode;
}

export function ToneScrollHeader({
  scrollTarget,
  scrollTargetRef,
  sticky = true,
  threshold = 8,
  blur = true,
  progressiveBlur = false,
  className = "",
  children,
  ...rest
}: ToneScrollHeaderProps) {
  const [scrolled, setScrolled] = React.useState(false);
  const resolvedTarget = scrollTarget ?? scrollTargetRef;

  React.useEffect(() => {
    const target = resolvedTarget?.current ?? window;
    const readTop = () =>
      resolvedTarget?.current ? resolvedTarget.current.scrollTop : window.scrollY;
    const onScroll = () => setScrolled(readTop() > threshold);
    onScroll();
    target.addEventListener("scroll", onScroll, { passive: true });
    return () => target.removeEventListener("scroll", onScroll);
  }, [resolvedTarget, threshold]);

  return (
    <header
      data-scrolled={scrolled ? "true" : "false"}
      data-progressive-blur={progressiveBlur ? "true" : undefined}
      data-tone-glass-edge="bar"
      className={toneCn(
        "tone-scroll-header",
        sticky ? "sticky top-0 z-[var(--tone-z-header)]" : "relative",
        "flex w-full items-center transition-[background-color,border-color,box-shadow] duration-[var(--tone-dur-surface)]",
        scrolled
          ? blur
            ? "tone-glass-bar border-b border-[var(--tone-border)]"
            : "border-b border-[var(--tone-border)] bg-[var(--tone-bg)]"
          : "border-b border-transparent bg-transparent",
        className
      )}
      {...rest}
    >
      {progressiveBlur && scrolled && <div aria-hidden="true" className="tone-edge-blur-top" />}
      {children}
    </header>
  );
}
