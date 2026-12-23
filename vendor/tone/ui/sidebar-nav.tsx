"use client";

import { LayoutGroup, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import { resolveToneTransition, TONE_SPRING_SNAPPY } from "../motion-tokens";
import { useToneMotionMode } from "../runtime";
import { ToneTooltip, ToneTooltipProvider } from "./tooltip";

export interface ToneSidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  link: React.ReactElement<React.AnchorHTMLAttributes<HTMLAnchorElement>>;
  badge?: number | string;
}

export interface ToneSidebarNavGroup {
  label: string;
  heading?: React.ReactNode;
  items: ReadonlyArray<ToneSidebarNavItem>;
}

// The application provides the named nav landmark, heading links and route-aware anchors.
export function ToneSidebarNav({ groups, activeId, collapsed = false, className }: {
  groups: ReadonlyArray<ToneSidebarNavGroup>;
  activeId: string;
  collapsed?: boolean;
  className?: string;
}) {
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const motionMode = useToneMotionMode();
  const springTx = resolveToneTransition(TONE_SPRING_SNAPPY, motionMode);
  const navId = React.useId();
  const rail = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const list = rail.current!;
    const active = list.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const reveal = () => {
      // Move this directory only. Navigating to a module must not scroll its page.
      const frame = list.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.bottom > frame.bottom - 8) list.scrollTop += item.bottom - frame.bottom + 8;
      else if (item.top < frame.top + 8) list.scrollTop += item.top - frame.top - 8;
    };
    reveal();
    window.addEventListener("resize", reveal);
    return () => window.removeEventListener("resize", reveal);
  }, [activeId, collapsed]);

  return (
    <ToneTooltipProvider>
      <LayoutGroup id={navId}>
        <div ref={rail} onMouseLeave={() => setHoveredId(null)} className={toneCn("tone-scrollbar space-y-4", className)}>
          {groups.map(group => (
            <section className="global-app-nav-group space-y-1" key={group.label} aria-label={group.label}>
              {!collapsed && <h2 className="px-2.5 pb-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
                {group.heading ?? group.label}
              </h2>}
              <div className="space-y-0.5">
                {group.items.map(item => {
                  const isActive = item.id === activeId;
                  const isHovered = item.id === hoveredId;
                  const link = React.cloneElement(item.link, {
                    "aria-current": isActive ? "page" : undefined,
                    onMouseEnter: () => setHoveredId(item.id),
                    className: toneCn(
                      "tone-focus relative flex w-full cursor-pointer items-center rounded-[var(--tone-radius-md)] text-[length:var(--tone-text-caption)] font-medium transition-colors duration-[var(--tone-dur-micro)]",
                      collapsed ? "h-[calc(var(--tone-control-h)-4px)] justify-center px-0" : "justify-between gap-2 px-2.5 py-[calc(var(--tone-row-py)*0.65)]",
                      isActive ? "text-[var(--tone-ink)]" : "text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]",
                      item.link.props.className,
                    ),
                  }, <>
                    {isActive && (
                      <motion.span
                        aria-hidden="true"
                        layoutId={`${navId}-active`}
                        transition={springTx}
                        className="tone-nav-item-active pointer-events-none absolute inset-0"
                      />
                    )}
                    {isHovered && !isActive && (
                      <motion.span
                        aria-hidden="true"
                        layoutId={`${navId}-hover`}
                        transition={springTx}
                        className="pointer-events-none absolute inset-0 rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-hover)]"
                      />
                    )}
                    <span className="relative z-10 flex min-w-0 items-center gap-2">
                      {item.icon && (
                        <span
                          className={`shrink-0 ${isActive ? "text-[var(--tone-ink)]" : "text-[var(--tone-ink-muted)]"}`}
                        >
                          {item.icon}
                        </span>
                      )}
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.badge !== undefined && (
                      <span className="tone-tabular relative z-10 inline-flex shrink-0 items-center rounded-[var(--tone-radius-sm)] bg-[var(--tone-bg-subtle)] px-1.5 py-0.5 text-[length:var(--tone-text-xs)] font-medium text-[var(--tone-ink-secondary)]">
                        {item.badge}
                      </span>
                    )}
                  </>);
                  return (
                    <div key={item.id}>
                      <ToneTooltip content={item.label} side="right" disabled={!collapsed}>{link}</ToneTooltip>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </LayoutGroup>
    </ToneTooltipProvider>
  );
}
