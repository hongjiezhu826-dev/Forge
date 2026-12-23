"use client";

import { type CSSProperties } from "react";
import { clamp } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";
import "./mobile-interactions.css";

export type MobileChartTone = "brand" | "positive" | "warning" | "danger" | "info";

export type MatchScoreRingProps = {
  score: number;
  max?: number;
  label?: string;
  size?: number;
  tone?: MobileChartTone;
};

export function MatchScoreRing({
  score,
  max = 100,
  label,
  size = 54,
  tone = "brand",
}: MatchScoreRingProps) {
  const reducedMotion = useReducedMotion();
  const safeMax = max > 0 ? max : 100;
  const ratio = clamp(score / safeMax, 0, 1);
  const strokeWidth = 4.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - ratio);
  const centerLabel = label ?? String(Math.round(score));

  return (
    <span
      aria-label={`匹配度 ${centerLabel}`}
      className="m-score-ring"
      data-reduced-motion={reducedMotion}
      data-tone={tone}
      role="img"
      style={{
        "--m-ring-size": `${size}px`,
        "--m-ring-circumference": String(circumference),
        "--m-ring-offset": String(targetOffset),
      } as CSSProperties}
    >
      <svg aria-hidden="true" className="m-score-ring__svg" height={size} viewBox={`0 0 ${size} ${size}`} width={size}>
        <circle
          className="m-score-ring__track"
          cx={size / 2}
          cy={size / 2}
          fill="none"
          r={radius}
          strokeWidth={strokeWidth}
        />
        <circle
          className="m-score-ring__arc"
          cx={size / 2}
          cy={size / 2}
          fill="none"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={targetOffset}
          strokeLinecap="round"
          strokeWidth={strokeWidth}
        />
      </svg>
      <span className="m-score-ring__label m-num">{centerLabel}</span>
    </span>
  );
}

export type WaveBarItem = {
  id: string;
  label: string;
  value: number;
  displayValue?: string;
  tone?: MobileChartTone;
};

export type WaveBarListProps = {
  items: readonly WaveBarItem[];
  className?: string;
};

export function WaveBarList({ items, className }: WaveBarListProps) {
  const reducedMotion = useReducedMotion();
  const maxValue = items.reduce((highest, item) => Math.max(highest, item.value), 0);

  return (
    <ul className={["m-wave-bars", className].filter(Boolean).join(" ")} data-reduced-motion={reducedMotion}>
      {items.map((item, index) => {
        const ratio = maxValue > 0 ? clamp(item.value / maxValue, 0, 1) : 0;
        const delayMs = Math.min(index, 6) * 45;
        return (
          <li className="m-wave-bars__item" data-tone={item.tone ?? "brand"} key={item.id}>
            <div className="m-wave-bars__meta">
              <span className="m-wave-bars__label">{item.label}</span>
              <span className="m-wave-bars__value m-num">{item.displayValue ?? String(item.value)}</span>
            </div>
            <div className="m-wave-bars__track">
              <span
                className="m-wave-bars__fill"
                style={{
                  "--m-bar-ratio": String(ratio),
                  "--m-bar-delay": `${delayMs}ms`,
                } as CSSProperties}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
