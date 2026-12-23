"use client";

import type { CSSProperties, ReactNode } from "react";
import { AnimatePresence, m } from "motion/react";
import { FORGE_SPRINGS } from "../../../design-system/motionPresets";
import { useSiteMotion } from "../Motion";

export type CeramicSkeletonVariant = "line" | "card" | "circle" | "block";

export type CeramicSkeletonProps = {
  variant?: CeramicSkeletonVariant;
  lines?: number;
  className?: string;
  style?: CSSProperties;
  label?: string;
};

/**
 * 暖石骨瓷 -18° 斜光骨架屏，纯 GPU transform 扫掠动画。
 */
export function CeramicSkeleton({
  variant = "line",
  lines = 1,
  className,
  style,
  label = "正在加载内容",
}: CeramicSkeletonProps) {
  if (variant === "line" && lines > 1) {
    return (
      <div
        role="status"
        aria-label={label}
        className={["forge-skeleton-stack", className].filter(Boolean).join(" ")}
        style={style}
      >
        {Array.from({ length: lines }, (_, index) => (
          <div
            key={index}
            aria-hidden="true"
            className={`forge-skeleton ${index === lines - 1 ? "forge-skeleton--line-short" : "forge-skeleton--line"}`}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={label}
      className={["forge-skeleton", `forge-skeleton--${variant}`, className].filter(Boolean).join(" ")}
      style={style}
    />
  );
}

/**
 * 组合骨瓷档案卡片骨架（头像圆 + 双行标题 + 三格信息卡，复刻标准暖石骨瓷形态）。
 */
export function CeramicCardSkeleton({
  label = "正在加载详情",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={["forge-skeleton-card-layout", className].filter(Boolean).join(" ")}
    >
      <div className="forge-skeleton-card-layout__head" aria-hidden="true">
        <div className="forge-skeleton forge-skeleton--circle" />
        <div className="forge-skeleton-stack">
          <div className="forge-skeleton forge-skeleton--line-short" />
          <div className="forge-skeleton forge-skeleton--line" />
        </div>
      </div>
      <div className="forge-skeleton-card-layout__grid" aria-hidden="true">
        <div className="forge-skeleton forge-skeleton--block" />
        <div className="forge-skeleton forge-skeleton--block" />
        <div className="forge-skeleton forge-skeleton--block" />
      </div>
    </div>
  );
}

/**
 * 组合骨瓷列表骨架（默认 3 条柔和行卡片）。
 */
export function CeramicListSkeleton({
  rows = 3,
  label = "正在加载列表",
  className,
}: {
  rows?: number;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={["forge-skeleton-list", className].filter(Boolean).join(" ")}
    >
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="forge-skeleton-list__row" aria-hidden="true">
          <div className="forge-skeleton forge-skeleton--circle" />
          <div className="forge-skeleton-stack">
            <div className="forge-skeleton forge-skeleton--line-short" />
            <div className="forge-skeleton forge-skeleton--line" />
          </div>
        </div>
      ))}
    </div>
  );
}

export type CrossDissolveProps = {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * 骨瓷骨架屏 → 真实数据的柔焦交叉溶入容器（blur(4px) scale(0.985) → 0 scale(1), 340ms）。
 */
export function CrossDissolve({ loading, skeleton, children, className }: CrossDissolveProps) {
  const { reducedMotion } = useSiteMotion();

  if (reducedMotion) {
    return <div className={className}>{loading ? skeleton : children}</div>;
  }

  return (
    <div className={className}>
      <AnimatePresence mode="wait" initial={false}>
        {loading ? (
          <m.div
            key="skeleton"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={FORGE_SPRINGS.crispExit}
          >
            {skeleton}
          </m.div>
        ) : (
          <m.div
            key="content"
            initial={{ opacity: 0, scale: 0.985, filter: "blur(4px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
