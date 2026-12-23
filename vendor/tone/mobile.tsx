"use client";

import { ChevronLeft } from "lucide-react";
import { TONE_ICON_STROKE } from "./icons";
import { LayoutGroup, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "./cn";
import { resolveToneTransition, TONE_SPRING_SNAPPY } from "./motion-tokens";
import { ToneGlassSurfaceProvider, triggerToneHaptic, useToneGlassContext, useToneLocale, useToneMotionMode, useTonePillScrub } from "./runtime";
import { ToneTabScrubber } from "./ui/tabs";

/** Independent 4-slice progressive edge blur layer (`z-index: -1`) that feathers
 *  scrolling text behind floating chrome without setting `backdrop-filter` on
 *  sticky/fixed ancestors (preventing fixed-descendant containing-block traps). */
function ToneEdgeBlurLayer({ edge }: { edge: "top" | "bottom" }) {
  return (
    <div
      aria-hidden="true"
      className={edge === "top" ? "tone-edge-blur-top" : "tone-edge-blur-bottom"}
    >
      <span className="tone-edge-blur-slice" />
      <span className="tone-edge-blur-slice" />
      <span className="tone-edge-blur-slice" />
      <span className="tone-edge-blur-slice" />
    </div>
  );
}

/* --- 5.1 ToneMobileHeader --- */

export interface ToneMobileHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** Renders a touch-friendly back button when `left` is omitted */
  onBack?: () => void;
  /** Makes the header title interactive (e.g. room/workspace switcher) */
  onTitleClick?: () => void;
  backLabel?: string;
  align?: "center" | "left";
  sticky?: boolean;
  bordered?: boolean;
  safeTop?: boolean;
  /** Anchor this header during View Transitions via `.tone-vt-persist-header` */
  persistViewTransition?: boolean;
  locale?: "zh" | "en";
  className?: string;
}

export function ToneMobileHeader({
  title,
  subtitle,
  left,
  right,
  onBack,
  onTitleClick,
  backLabel,
  align,
  sticky = true,
  bordered = true,
  safeTop = false,
  persistViewTransition = false,
  locale,
  className = "",
}: ToneMobileHeaderProps) {
  const contextLocale = useToneLocale();
  const isZh = (locale ?? contextLocale) === "zh";
  const resolvedBackLabel = backLabel ?? (isZh ? "返回" : "Back");
  const { insideGlass } = useToneGlassContext();
  const vtHeaderClass = persistViewTransition ? "tone-vt-persist-header" : "";

  const leftNode =
    left ??
    (onBack ? (
      <button
        type="button"
        onClick={onBack}
        aria-label={resolvedBackLabel}
        className="tone-focus tone-tap-highlight-none tone-pressable inline-flex h-11 min-w-[44px] cursor-pointer items-center justify-start gap-0.5 rounded-[var(--tone-radius-md)] px-1 text-[var(--tone-ink)] hover:bg-[var(--tone-bg-hover)]"
      >
        <ChevronLeft size={18} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
      </button>
    ) : null);

  const effectiveAlign = align ?? (leftNode ? "center" : "left");

  const renderTitleBlock = (centered: boolean) => {
    const body = (
      <>
        <div
          style={{ fontSize: "var(--tone-text-base)" }}
          className="truncate font-semibold tracking-[var(--tone-tracking-heading)] text-[var(--tone-ink)]"
        >
          {title}
        </div>
        {subtitle && (
          <div
            style={{ fontSize: "var(--tone-text-sm)" }}
            className="truncate text-[var(--tone-ink-muted)]"
          >
            {subtitle}
          </div>
        )}
      </>
    );

    if (onTitleClick) {
      return (
        <button
          type="button"
          onClick={onTitleClick}
          className={[
            "tone-focus tone-tap-highlight-none tone-pressable inline-flex min-h-[44px] max-w-full cursor-pointer flex-col justify-center rounded-[var(--tone-radius-md)] px-1.5 py-0.5 hover:bg-[var(--tone-bg-hover)]",
            centered ? "mx-auto items-center text-center" : "items-start text-left",
          ].join(" ")}
        >
          {body}
        </button>
      );
    }

    return body;
  };

  const headerContent =
    effectiveAlign === "center" ? (
      <>
        <div className="flex min-w-[44px] shrink-0 items-center justify-start">{leftNode}</div>
        <div className="min-w-0 flex-1 text-center">{renderTitleBlock(true)}</div>
        <div className="flex min-w-[44px] shrink-0 items-center justify-end gap-1">{right}</div>
      </>
    ) : (
      <>
        {leftNode && <div className="flex shrink-0 items-center">{leftNode}</div>}
        <div className="min-w-0 flex-1">{renderTitleBlock(false)}</div>
        {right && <div className="flex shrink-0 items-center justify-end gap-1">{right}</div>}
      </>
    );

  return (
    <header
      data-tone-surface={insideGlass ? "solid" : undefined}
      data-tone-glass-surface={!insideGlass ? "true" : undefined}
      data-tone-glass-edge="bar"
      style={{
        minHeight: "var(--tone-mobile-header-h)",
        color: "var(--tone-ink)",
      }}
      className={toneCn(
        "isolate z-[var(--tone-z-header)] flex w-full items-center gap-2 pl-[max(12px,var(--tone-safe-left))] pr-[max(12px,var(--tone-safe-right))]",
        insideGlass ? "bg-[var(--tone-bg-surface)]" : "tone-glass-bar",
        sticky ? "sticky top-0" : "relative",
        bordered && "border-b border-[var(--tone-rail)]",
        safeTop && "tone-pt-safe",
        vtHeaderClass,
        className
      )}
    >
      {!insideGlass && <ToneEdgeBlurLayer edge="top" />}
      <ToneGlassSurfaceProvider tier="bar">{headerContent}</ToneGlassSurfaceProvider>
    </header>
  );
}

export interface ToneBottomTabItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  href: string;
}

export interface ToneBottomTabBarProps {
  items: ReadonlyArray<ToneBottomTabItem>;
  activeId?: string;
  linkComponent: React.ElementType;
  pathname: string;
  position?: "fixed" | "sticky" | "static";
  /** Anchor bottom navigation bar during View Transitions */
  persistViewTransition?: boolean;
  ariaLabel?: string;
  locale?: "zh" | "en";
  className?: string;
}

export function ToneBottomTabBar({
  items,
  activeId,
  linkComponent: Link,
  pathname,
  position = "sticky",
  persistViewTransition = false,
  ariaLabel,
  locale,
  className = "",
}: ToneBottomTabBarProps) {
  const barId = React.useId();
  const contextLocale = useToneLocale();
  const isZh = (locale ?? contextLocale) === "zh";
  const resolvedAriaLabel = ariaLabel ?? (isZh ? "主导航" : "Main navigation");
  const motionMode = useToneMotionMode();
  const pillSpringTx = resolveToneTransition(TONE_SPRING_SNAPPY, motionMode);
  const { insideGlass } = useToneGlassContext();
  const vtTabBarClass = persistViewTransition ? "tone-vt-persist-sidebar" : "";
  const tabRefs = React.useRef<Array<HTMLAnchorElement | null>>([]);
  const hostRef = React.useRef<HTMLDivElement>(null);
  const { gliding, isScrubbing, scrubPillRef, initialScrubStyle, startScrub, shouldSuppressClick, updateGlint, clearGlint } =
    useTonePillScrub({
      items: items.map(({ id }) => ({ value: id })),
      activeValue: activeId,
      enabled: true,
      hostRef,
      itemRefs: tabRefs,
      selectOnRelease: true,
      onSelect: id => tabRefs.current[items.findIndex(item => item.id === id)]?.click(),
    });
  const moving = isScrubbing && motionMode === "normal";

  const handleTabListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const current = tabRefs.current.findIndex(link => link === e.target);
    let index: number;
    switch (e.key) {
      case "ArrowRight": index = (current + 1) % items.length; break;
      case "ArrowLeft": index = (current + items.length - 1) % items.length; break;
      case "Home": index = 0; break;
      case "End": index = items.length - 1; break;
      default: return;
    }
    e.preventDefault();
    const link = tabRefs.current[index];
    link?.focus({ preventScroll: true });
    if (items[index].id !== activeId) link?.click();
  };

  const positionClass =
    position === "fixed"
      ? "fixed inset-x-0 bottom-0 z-[var(--tone-z-dock)]"
      : position === "sticky"
        ? "sticky bottom-0 z-[var(--tone-z-dock)]"
        : "relative";

  return (
    <LayoutGroup id={barId}>
      <div
        className={toneCn(
          positionClass,
          vtTabBarClass,
          "pointer-events-none isolate flex w-full justify-center pt-1.5 pl-[max(12px,var(--tone-safe-left))] pr-[max(12px,var(--tone-safe-right))] pb-[max(10px,var(--tone-safe-bottom))]",
          className
        )}
      >
        {position !== "static" && !insideGlass && <ToneEdgeBlurLayer edge="bottom" />}
        <nav
          data-tone-glass-host=""
          data-tone-glass-surface="true"
          aria-label={resolvedAriaLabel}
          style={{
            minHeight: "var(--tone-mobile-tabbar-h)",
            color: "var(--tone-ink)",
          }}
          className="m-dock tone-glass-floating pointer-events-auto relative w-full max-w-[380px] overflow-visible rounded-[var(--tone-radius-pill)] border p-1.5"
        >
          <ToneGlassSurfaceProvider tier="floating">
            <div
              ref={hostRef}
              data-tone-glass-gliding={gliding && motionMode === "normal" ? "true" : undefined}
              onPointerDown={event => {
                if (!event.isPrimary || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                const link = (event.target as Element).closest("a");
                if (link) startScrub(event, link);
              }}
              onPointerMove={event => {
                if (motionMode === "normal" && event.pointerType === "mouse") updateGlint(event.clientX, event.clientY, "0.75");
              }}
              onPointerLeave={clearGlint}
              onClickCapture={event => {
                if (event.detail && shouldSuppressClick()) { event.preventDefault(); event.stopPropagation(); }
              }}
              onKeyDown={handleTabListKeyDown}
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))`,
              }}
              className="relative z-10 grid items-stretch gap-1 touch-pan-y select-none"
            >
              {moving && <ToneTabScrubber scrubPillRef={scrubPillRef} initialScrubStyle={initialScrubStyle} />}
              {items.map((item, idx) => {
                const active = item.id === activeId;
                return (
                  <Link
                    key={item.id}
                    ref={(el: HTMLAnchorElement | null) => {
                      tabRefs.current[idx] = el;
                    }}
                    href={item.href}
                    draggable={false}
                    aria-current={active ? pathname === item.href ? "page" : "location" : undefined}
                    onClick={() => { if (!active) triggerToneHaptic("selection"); }}
                    className="tone-focus tone-tap-highlight-none relative flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[var(--tone-radius-pill)] px-1 py-1 transition-colors"
                    style={{
                      color: active ? "var(--tone-ink)" : "var(--tone-ink-secondary)",
                    }}
                  >
                    {active && !moving && (
                      <motion.span
                        layoutId={`${barId}-pill`}
                        data-tone-glass-highlight=""
                        aria-hidden="true"
                        transition={pillSpringTx}
                        className="tone-glass-pill-active pointer-events-none absolute inset-0 rounded-[var(--tone-radius-pill)]"
                      />
                    )}
                    <span className="relative z-10 flex h-5 w-5 items-center justify-center">
                      {item.icon}
                    </span>
                    <span
                      style={{ fontSize: "var(--tone-text-sm)" }}
                      className={`relative z-10 max-w-full truncate leading-tight ${
                        active ? "font-semibold" : "font-medium"
                      }`}
                    >
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </ToneGlassSurfaceProvider>
        </nav>
      </div>
    </LayoutGroup>
  );
}
