"use client";

import { useIsSupported } from "@number-flow/react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { LayoutGroup, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import { TONE_ICON_STROKE } from "../icons";
import { TONE_SPRING_SNAPPY } from "../motion-tokens";
import { useToneMotionTransition } from "../runtime";
import { ToneButton } from "./button";
import { ToneRollingNumber } from "./rolling-number";
type PageToken = number | "ellipsis-left" | "ellipsis-right";

function buildPageRange(current: number, total: number, siblings: number): PageToken[] {
  const totalSlots = siblings * 2 + 5;
  if (total <= totalSlots) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }

  const leftSibling = Math.max(current - siblings, 1);
  const rightSibling = Math.min(current + siblings, total);
  const showLeftEllipsis = leftSibling > 2;
  const showRightEllipsis = rightSibling < total - 1;

  if (!showLeftEllipsis && showRightEllipsis) {
    const leftCount = 3 + 2 * siblings;
    const head = Array.from({ length: leftCount }, (_, idx) => idx + 1);
    return [...head, "ellipsis-right", total];
  }

  if (showLeftEllipsis && !showRightEllipsis) {
    const rightCount = 3 + 2 * siblings;
    const tail = Array.from({ length: rightCount }, (_, idx) => total - rightCount + 1 + idx);
    return [1, "ellipsis-left", ...tail];
  }

  const middle = Array.from(
    { length: rightSibling - leftSibling + 1 },
    (_, idx) => leftSibling + idx
  );
  return [1, "ellipsis-left", ...middle, "ellipsis-right", total];
}

export const TonePaginationArrow = React.forwardRef<HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { direction: "previous" | "next" }
>(function TonePaginationArrow({ direction, ...props }, ref) {
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
  return (
    <ToneButton
      ref={ref}
      variant="ghost"
      size="icon-sm"
      className="rounded-[var(--tone-radius-pill)] [corner-shape:round]"
      {...props}
    >
      <Icon aria-hidden="true" size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
    </ToneButton>
  );
});

// The host supplies its keyboard toolbar, page labels and optional native GET form.
export function TonePagination({ page, pageCount, animate, pageLabel, pageProps, renderPage }: {
  page: number;
  pageCount: number;
  animate: boolean;
  pageLabel: (page: number) => string;
  pageProps: (page: number) => React.ButtonHTMLAttributes<HTMLButtonElement>;
  renderPage: (page: number, button: React.ReactElement) => React.ReactNode;
}) {
  const paginationId = React.useId();
  const rolling = useIsSupported();
  const springTx = useToneMotionTransition(TONE_SPRING_SNAPPY);
  const [hoveredPage, setHoveredPage] = React.useState<number | null>(null);
  const tokens = buildPageRange(page, pageCount, 1);
  return (
    <LayoutGroup id={paginationId}>
      <span className="ui-pagination__count tone-tabular" aria-hidden="true">
        {rolling ? <ToneRollingNumber value={page} decimals={0} /> : page}
        <span>&nbsp;/ {pageCount}</span>
      </span>
      <div
        data-tone-glass-host=""
        onMouseLeave={() => setHoveredPage(null)}
        className="ui-pagination__numbers relative isolate inline-flex items-center gap-0.5 bg-transparent py-0.5"
      >
        {tokens.map((tok) => {
          if (typeof tok !== "number") {
            return (
              <span
                key={tok}
                aria-hidden="true"
                className="ui-pagination__ellipsis h-[var(--tone-control-h-sm)] w-7 items-center justify-center text-[var(--tone-ink-faint)] select-none"
              >
                <MoreHorizontal
                  size={13}
                  strokeWidth={TONE_ICON_STROKE}
                  absoluteStrokeWidth
                />
              </span>
            );
          }
          const active = tok === page;
          const hovered = hoveredPage === tok && !active;
          return renderPage(tok,
            <button
              key={tok}
              type="button"
              aria-current={active ? "page" : undefined}
              aria-label={pageLabel(tok)}
              onMouseEnter={() => setHoveredPage(tok)}
              {...pageProps(tok)}
              className={toneCn(
                "tone-focus tone-tabular relative inline-flex h-[var(--tone-control-h-sm)] min-w-[var(--tone-control-h-sm)] cursor-pointer items-center justify-center rounded-[var(--tone-radius-pill)] px-2.5 text-[length:var(--tone-text-sm)] font-medium transition-colors duration-[var(--tone-dur-micro)]",
                active
                  ? "font-semibold text-[var(--tone-ink)]"
                  : "text-[var(--tone-ink-secondary)] hover:text-[var(--tone-ink)]"
              )}
            >
              {hovered && (
                <motion.span
                  layoutId={`${paginationId}-hover`}
                  layoutDependency={hoveredPage}
                  transition={springTx}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[var(--tone-radius-pill)] bg-[var(--tone-bg-hover)]"
                />
              )}
              {active && (
                <motion.span
                  layoutId={`${paginationId}-active`}
                  layoutDependency={page}
                  data-tone-glass-highlight=""
                  data-motion={animate ? "transition" : "none"}
                  transition={animate ? springTx : { duration: 0 }}
                  aria-hidden="true"
                  className="tone-glass-pill-active pointer-events-none absolute inset-0 rounded-[var(--tone-radius-pill)]"
                />
              )}
              <span className="relative z-10">{tok}</span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
