"use client";

import { useSiteMotion } from "../Motion";

export type OdometerNumberProps = {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  grouping?: boolean;
  className?: string;
};

function formatNumeric(value: number, decimals: number, grouping: boolean): string {
  if (!Number.isFinite(value)) return "0";
  if (grouping) {
    return value.toLocaleString("zh-CN", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
}

/**
 * 精密机械滚轮跳表数字（Odometer Digit Roll）：
 * - 每位数字通过 CSS 10 格纵向数字滚筒（0–9）按 translateY(-digit * 1.2em) 真实翻滚并带 55ms 逐位错峰；
 * - DOM textContent 保持 100% 干净（无冗余 0–9 字符污染），完整兼容读屏与自动化测试；
 * - 自动响应 prefers-reduced-motion。
 */
export function OdometerNumber({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  grouping = false,
  className,
}: OdometerNumberProps) {
  const { reducedMotion } = useSiteMotion();

  const formatted = formatNumeric(value, decimals, grouping);
  const fullText = `${prefix}${formatted}${suffix}`;

  if (reducedMotion) {
    return (
      <span className={["forge-odometer", className].filter(Boolean).join(" ")} data-odometer-value={String(value)}>
        {fullText}
      </span>
    );
  }

  const chars = [...formatted];
  let digitOrder = 0;

  return (
    <span
      className={["forge-odometer", className].filter(Boolean).join(" ")}
      data-odometer-value={String(value)}
    >
      {prefix ? <span className="forge-odometer__affix">{prefix}</span> : null}
      {chars.map((char, index) => {
        const isDigit = char >= "0" && char <= "9";
        if (!isDigit) {
          return (
            <span key={`sep-${index}-${char}`} className="forge-odometer__sep">
              {char}
            </span>
          );
        }
        const order = digitOrder;
        digitOrder += 1;
        const digit = Number(char);
        const targetOffset = -digit * 1.2;
        return (
          <span key={`slot-${chars.length - index}`} className="forge-odometer__slot">
            <span className="forge-odometer__value">{char}</span>
            <span
              aria-hidden="true"
              className="forge-odometer__strip"
              data-digit={char}
              style={{
                transform: `translateY(${targetOffset}em)`,
                transitionDelay: `${order * 55}ms`,
              }}
            />
          </span>
        );
      })}
      {suffix ? <span className="forge-odometer__affix">{suffix}</span> : null}
    </span>
  );
}
