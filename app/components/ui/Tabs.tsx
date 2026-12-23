"use client";

import { useHydrated } from "../../../lib/client/useHydrated";
import MotionLink from "./MotionLink";
import { settleTabSwipe } from "./settleTabSwipe";
import {
  Children,
  createContext,
  isValidElement,
  type ButtonHTMLAttributes,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getTransitionRegion, transitionContent } from "../../../lib/client/contentTransitions";
import { useSiteMotion } from "./Motion";
import { LayoutGroup } from "motion/react";
import { ToneTabHighlight, ToneTabScrubber, useToneTabScrub } from "../../../vendor/tone/ui/tabs";
import { triggerToneHaptic, useToneMotionMode } from "../../../vendor/tone/runtime";
import { triggerToneSound } from "../../../vendor/tone/format";
import type { ToneMotionMode } from "../../../vendor/tone/motion-tokens";

type TabsContextValue = {
  select: (value: string, control?: HTMLElement, localContent?: boolean, keyboard?: boolean) => void;
  value: string;
  tabId: string;
  hover: string | null;
  mode: ToneMotionMode;
  gliding: boolean;
  scrubbing: boolean;
};

const TabsContext = createContext<TabsContextValue | null>(null);

export type TabsProps = {
  children: ReactNode;
  className?: string;
  contentTransition?: boolean;
  defaultValue?: string;
  label: string;
  onValueChange?: (value: string) => void;
  orientation?: "horizontal" | "vertical";
  value?: string;
};

function firstEnabledValue(children: ReactNode) {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ disabled?: boolean; value?: string }>(child)) continue;
    if (!child.props.disabled && child.props.value) return child.props.value;
  }
  return "";
}

export function Tabs({
  children,
  className,
  contentTransition = true,
  defaultValue,
  label,
  onValueChange,
  orientation = "horizontal",
  value,
}: TabsProps) {
  const [internalValue, setInternalValue] = useState(() => defaultValue ?? firstEnabledValue(children));
  const selectedValue = value ?? internalValue;
  const container = useRef<HTMLDivElement>(null);
  const tabId = useId();
  const motion = useSiteMotion();
  const toneMode = useToneMotionMode();
  const movable = motion.enabled && !motion.reducedMotion && toneMode === "normal";
  const [pointerTarget, setPointerTarget] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const tabRefs = useRef<HTMLElement[]>([]);
  const items = useMemo(() => Children.toArray(children)
    .filter(isValidElement<SharedTabProps>)
    .map(({ props }) => ({ value: props.value, disabled: props.disabled })), [children]);

  useLayoutEffect(() => {
    const list = container.current!;
    tabRefs.current = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  }, [children]);

  useLayoutEffect(() => {
    const list = container.current;
    if (!list || orientation !== "horizontal") return;
    const active = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const updateOverflow = () => {
      const maxScroll = list.scrollWidth - list.clientWidth;
      const offset = Math.abs(list.scrollLeft);
      const tabs = tabRefs.current;
      // A horizontal gesture on a long rail scrolls, and links navigate only on activation.
      list.dataset.scrubbable = String(maxScroll <= 0 && contentTransition &&
        tabs.length === items.length && tabs.length > 1 &&
        tabs.every(tab => tab.tagName === "BUTTON" && tab.offsetTop === tabs[0].offsetTop));
      list.dataset.overflowStart = String(maxScroll > 0 && offset > 0.5);
      list.dataset.overflowEnd = String(maxScroll - offset > 0.5);
    };
    const revealAndUpdate = () => {
      if (active && list.scrollWidth > list.clientWidth) {
        const bounds = list.getBoundingClientRect();
        const tab = active.getBoundingClientRect();
        const left = bounds.left + list.clientLeft;
        const right = left + list.clientWidth;
        if (tab.left < left || tab.width > list.clientWidth) list.scrollLeft += tab.left - left;
        else if (tab.right > right) list.scrollLeft += tab.right - right;
      }
      updateOverflow();
    };
    revealAndUpdate();
    list.addEventListener("scroll", updateOverflow, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(revealAndUpdate) : undefined;
    observer?.observe(list);
    for (const tab of list.querySelectorAll('[role="tab"]')) observer?.observe(tab);
    return () => {
      list.removeEventListener("scroll", updateOverflow);
      observer?.disconnect();
    };
  }, [children, contentTransition, items, orientation, selectedValue]);
  const select = useCallback((nextValue: string, control?: HTMLElement, localContent = true, keyboard = false) => {
    if (nextValue === selectedValue) return;
    const animate = movable && !keyboard && motion.getInputMode() === "pointer";
    setPointerTarget(animate ? nextValue : null);
    triggerToneHaptic("selection");
    triggerToneSound("tick");
    const update = () => {
      if (value === undefined) setInternalValue(nextValue);
      onValueChange?.(nextValue);
    };
    if (!contentTransition || !localContent || !control) { update(); return; }
    const tabs = [...(container.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const previousIndex = tabs.findIndex((tab) => tab.dataset.tabValue === selectedValue);
    const nextIndex = tabs.findIndex((tab) => tab.dataset.tabValue === nextValue);
    transitionContent({
      kind: "tab", direction: nextIndex >= previousIndex ? 1 : -1, update,
      region: () => getTransitionRegion(control, "tab"),
      enabled: animate, reducedMotion: motion.reducedMotion,
    });
  }, [contentTransition, motion, movable, onValueChange, selectedValue, value]);
  const { scrubPillRef, initialScrubStyle, shouldSuppressClick, gliding,
    updateGlint, clearGlint, isScrubbing, startScrub } = useToneTabScrub({
    items, activeValue: selectedValue, enabled: movable && orientation === "horizontal",
    hostRef: container, itemRefs: tabRefs, selectOnRelease: true,
    onSelect: next => {
      const tab = tabRefs.current.find(item => item.dataset.tabValue === next);
      if (container.current?.contains(document.activeElement)) tab?.focus({ preventScroll: true });
      tab?.click();
    },
  });
  const mode = movable && pointerTarget === selectedValue ? toneMode : "instant";
  const context = useMemo<TabsContextValue>(() => ({
    select, value: selectedValue, tabId, hover, mode, gliding, scrubbing: isScrubbing,
  }), [select, selectedValue, tabId, hover, mode, gliding, isScrubbing]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    setHover(null);
    const supported = orientation === "vertical"
      ? ["ArrowDown", "ArrowUp", "Home", "End"]
      : ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!supported.includes(event.key)) return;
    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([aria-disabled="true"])')];
    if (tabs.length === 0) return;
    const current = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="tab"]') : null;
    const currentIndex = Math.max(0, tabs.indexOf(current ?? tabs[0]));
    let nextIndex = currentIndex;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (currentIndex + 1) % tabs.length;
    else nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    const next = tabs[nextIndex];
    const nextValue = next.dataset.tabValue;
    if (!nextValue) return;
    event.preventDefault();
    next.focus();
    if (next.tagName === "A") next.click();
    else select(nextValue, next, true, true);
    next.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  return (
    <LayoutGroup id={tabId}>
      <TabsContext.Provider value={context}>
        <div
          aria-label={label}
          aria-orientation={orientation}
          className={["ui-tabs", className].filter(Boolean).join(" ")}
          data-overflow-end={orientation === "horizontal" ? "false" : undefined}
          data-overflow-start={orientation === "horizontal" ? "false" : undefined}
          data-tone-glass-host=""
          data-glass-host=""
          data-tone-glass-gliding={mode === "normal" && gliding ? "true" : undefined}
          onPointerMove={event => {
            if (event.pointerType !== "mouse") return;
            updateGlint(event.clientX, event.clientY, "0.75");
            const target = (event.target as Element).closest<HTMLElement>('[role="tab"]');
            setHover(target?.dataset.tabValue ?? null);
          }}
          onPointerLeave={() => { setHover(null); clearGlint(); }}
          onTouchEnd={event => settleTabSwipe(event, tabRefs.current.length, !movable)}
          onPointerDown={event => {
            if (event.defaultPrevented || orientation !== "horizontal" || event.currentTarget.dataset.scrubbable !== "true") return;
            const tab = (event.target as Element).closest<HTMLElement>('[role="tab"]');
            if (tab && tab.ariaDisabled !== "true") startScrub(event, tab);
          }}
          onClickCapture={event => {
            if (event.detail && shouldSuppressClick()) { event.preventDefault(); event.stopPropagation(); }
          }}
          onKeyDown={handleKeyDown}
          ref={container}
          role="tablist"
        >
          {isScrubbing && <ToneTabScrubber scrubPillRef={scrubPillRef} initialScrubStyle={initialScrubStyle} />}
          {children}
        </div>
      </TabsContext.Provider>
    </LayoutGroup>
  );
}

function useTabsContext() {
  const context = useContext(TabsContext);
  if (!context) throw new Error("Tab components must be rendered inside Tabs");
  return context;
}

type SharedTabProps = {
  actionId?: string;
  children: ReactNode;
  controls?: string;
  disabled?: boolean;
  icon?: ReactNode;
  value: string;
};

function TabFace({ value, disabled, icon, children }: SharedTabProps) {
  const { value: current, tabId, hover, gliding, scrubbing, mode } = useTabsContext();
  return (
    <>
      <ToneTabHighlight
        tabId={tabId}
        value={value}
        active={current === value && !scrubbing}
        hovered={hover === value && current !== value && !disabled && !scrubbing}
        gliding={gliding}
        motionMode={mode}
      />
      {icon && <span aria-hidden="true" className="ui-tab__icon">{icon}</span>}
      <span className="ui-tab__label">{children}</span>
    </>
  );
}

export type TabProps = SharedTabProps & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "disabled" | "value">;

export function Tab({ actionId, children, className, controls, disabled = false, icon, onClick, value, ...props }: TabProps) {
  const context = useTabsContext();
  const selected = context.value === value;
  return (
    <button
      {...props}
      aria-controls={controls}
      aria-disabled={disabled || undefined}
      aria-selected={selected}
      className={["ui-tab", className].filter(Boolean).join(" ")}
      data-action-id={actionId}
      data-tab-value={value}
      disabled={disabled}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && !disabled) context.select(value, event.currentTarget);
      }}
      role="tab"
      tabIndex={disabled ? -1 : props.tabIndex ?? (selected ? 0 : -1)}
      type="button"
    >
      <TabFace value={value} disabled={disabled} icon={icon}>{children}</TabFace>
    </button>
  );
}

export type TabLinkProps = SharedTabProps & Omit<ComponentPropsWithoutRef<typeof MotionLink>, "children" | "className" | "href"> & {
  className?: string;
  href: ComponentPropsWithoutRef<typeof MotionLink>["href"];
  /** The href also opens the same tab when activated before hydration. */
  localActivation?: boolean;
};

// Links remain reachable before hydration. After hydration the tablist uses a single tab stop.
export function TabLink({ actionId, children, className, controls, disabled = false, href, icon, localActivation=false, onClick, onKeyDown, onNavigate, value, ...props }: TabLinkProps) {
  const context = useTabsContext();
  const selected = context.value === value;
  const roving = useHydrated();
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
    if(localActivation && !event.defaultPrevented && event.button===0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey){
      event.preventDefault();
      context.select(value,event.currentTarget);
    }
  };
  const handleNavigate: NonNullable<TabLinkProps["onNavigate"]> = (event) => {
    let blocked = false;
    onNavigate?.({ preventDefault: () => { blocked = true; event.preventDefault(); } });
    if (!blocked && anchorRef.current) context.select(value, anchorRef.current, false);
  };
  return (
    <MotionLink
      {...props}
      aria-controls={controls}
      aria-disabled={disabled || undefined}
      aria-selected={selected}
      className={["ui-tab", className].filter(Boolean).join(" ")}
      data-action-id={actionId}
      data-tab-value={value}
      href={href}
      onClick={handleClick}
      onKeyDown={event=>{
        onKeyDown?.(event);
        if(localActivation && !disabled && !event.defaultPrevented && event.key===" "){
          event.preventDefault();context.select(value,event.currentTarget,true,true);
        }
      }}
      onNavigate={handleNavigate}
      ref={anchorRef}
      role="tab"
      tabIndex={disabled ? -1 : selected || (localActivation && !roving) ? 0 : -1}
    >
      <TabFace value={value} disabled={disabled} icon={icon}>{children}</TabFace>
    </MotionLink>
  );
}
