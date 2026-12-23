"use client";

import { type CSSProperties, useLayoutEffect, useRef } from "react";
import { settleTabSwipe } from "../settleTabSwipe";
import { useToneMotionMode } from "../../../../vendor/tone/runtime";
import { ToneSegmentedControl } from "../../../../vendor/tone/ui/segmented-control";

export type SegmentedControlProps<T extends string> = {
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
};

export function SegmentedControl<T extends string>({ options, value, onChange, ariaLabel, className }: SegmentedControlProps<T>) {
  const reducedMotion = useToneMotionMode() !== "normal";
  const railRef = useRef<HTMLDivElement>(null);
  const count = options.length;
  const scrollable = count > 4;

  useLayoutEffect(() => {
    const rail = railRef.current;
    const selected = rail?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!rail || !selected) return;
    if (rail.contains(document.activeElement)) selected.focus({ preventScroll: true });
    if (!scrollable) return;
    const reveal = () => {
      if (rail.scrollWidth <= rail.clientWidth) return;
      const bounds = rail.getBoundingClientRect();
      const tab = selected.getBoundingClientRect();
      rail.scrollLeft += tab.left - bounds.left + (tab.width - bounds.width) / 2;
    };
    reveal();
    window.addEventListener("resize", reveal);
    return () => window.removeEventListener("resize", reveal);
  }, [count, scrollable, value]);

  if (count === 0) return null;
  return (
    <div
      className={["m-segmented", className].filter(Boolean).join(" ")}
      data-scrollable={scrollable || undefined}
      style={{ "--m-segment-count": count } as CSSProperties}
    >
      <div className="m-segmented__viewport" ref={railRef} onTouchEnd={scrollable ? event => settleTabSwipe(event, count, reducedMotion) : undefined}>
        <ToneSegmentedControl<T>
          ariaLabel={ariaLabel}
          className="m-segmented__track"
          fullWidth
          onChange={onChange}
          options={options.map((option) => ({
            value: option.value,
            label: (
              <span className="m-segmented__label">
                {option.count === undefined ? option.label : `${option.label} · ${option.count}`}
              </span>
            ),
          }))}
          role="tablist"
          scrollable={scrollable}
          value={value}
        />
      </div>
    </div>
  );
}
