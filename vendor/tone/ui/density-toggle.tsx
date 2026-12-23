"use client";

import type { ToneLocale } from "../format";
import { useToneLocale } from "../runtime";
import { ToneSegmentedControl } from "./segmented-control";

export type ToneDensity = "compact" | "default" | "spacious";

export type ToneDensityValue = ToneDensity | "comfortable";

export function ToneDensityToggle<T extends ToneDensityValue = ToneDensity>({
  density,
  onChange,
  showSpacious,
  locale: localeProp,
  className = "",
}: {
  density: T;
  onChange: (d: T) => void;
  showSpacious?: boolean;
  locale?: ToneLocale;
  className?: string;
}) {
  const locale = useToneLocale(localeProp);
  const isZh = locale === "zh";
  const isLegacyComfortable = density === "comfortable";
  const includeSpacious = showSpacious ?? !isLegacyComfortable;
  const normalizedValue = isLegacyComfortable ? "default" : density;

  const options = includeSpacious
    ? [
        { value: "compact", label: isZh ? "紧凑" : "Compact" },
        { value: "default", label: isZh ? "标准" : "Default" },
        { value: "spacious", label: isZh ? "舒展" : "Spacious" },
      ]
    : [
        { value: "default", label: isZh ? "标准" : "Default" },
        { value: "compact", label: isZh ? "紧凑" : "Compact" },
      ];

  return (
    <ToneSegmentedControl
      ariaLabel={isZh ? "界面密度" : "Interface density"}
      size="sm"
      value={normalizedValue}
      onChange={(v) => {
        const next = isLegacyComfortable && v === "default" ? "comfortable" : v;
        onChange(next as T);
      }}
      className={className}
      options={options}
    />
  );
}
