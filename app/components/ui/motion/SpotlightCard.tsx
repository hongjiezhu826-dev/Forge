"use client";

import { useCallback, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode } from "react";
import { m, useMotionValue, useSpring } from "motion/react";
import { FORGE_SPRINGS } from "../../../design-system/motionPresets";
import { useSiteMotion } from "../Motion";

export type SpotlightCardProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
> & {
  children: ReactNode;
  /** 是否开启悬停轻抬，默认 true */
  lift?: boolean;
  /** 是否开启 3D 陶瓷釉面视差微倾（用于高潜/超级明星/勋章卡片），默认 false */
  tilt?: boolean;
  /** 错峰入场索引，不传则不启用额外入场动画 */
  staggerIndex?: number;
};

/**
 * 暖陶径向聚光与真·3D 陶瓷视差卡片：
 * - tilt=true 时通过 transformTemplate 将 perspective(950px) 置于变换首位，呈现 ±7°/±8° 真实 3D 倾角；
 * - 同步追踪鼠标位置驱动暖瓷径向釉面反光（.forge-spotlight-card--tilt::after），内部元素可配合 .forge-z-pop-1/2 形成 Z 轴悬浮。
 */
export function SpotlightCard({
  children,
  className,
  lift = true,
  tilt = false,
  staggerIndex,
  onPointerMove,
  onPointerEnter,
  onPointerLeave,
  style,
  ...props
}: SpotlightCardProps) {
  const { reducedMotion } = useSiteMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rotateX = useSpring(rawRotateX, FORGE_SPRINGS.vivid);
  const rotateY = useSpring(rawRotateY, FORGE_SPRINGS.vivid);

  const handlePointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(event);
    if (reducedMotion || event.pointerType !== "mouse") return;
    const node = cardRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    node.style.setProperty("--spotlight-x", `${x.toFixed(1)}px`);
    node.style.setProperty("--spotlight-y", `${y.toFixed(1)}px`);
    if (tilt) {
      const px = x / rect.width;
      const py = y / rect.height;
      rawRotateX.set(Number(((0.5 - py) * 14).toFixed(2)));
      rawRotateY.set(Number(((px - 0.5) * 16).toFixed(2)));
    }
  }, [onPointerMove, rawRotateX, rawRotateY, reducedMotion, tilt]);

  const handlePointerEnter = useCallback((event: PointerEvent<HTMLDivElement>) => {
    onPointerEnter?.(event);
    if (!reducedMotion && event.pointerType === "mouse") {
      setActive(true);
    }
  }, [onPointerEnter, reducedMotion]);

  const handlePointerLeave = useCallback((event: PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(event);
    setActive(false);
    if (tilt) {
      rawRotateX.set(0);
      rawRotateY.set(0);
    }
  }, [onPointerLeave, rawRotateX, rawRotateY, tilt]);

  const classes = [
    "forge-spotlight-card",
    tilt ? "forge-spotlight-card--tilt" : "",
    className,
  ].filter(Boolean).join(" ");

  const hasStagger = typeof staggerIndex === "number" && !reducedMotion;

  return (
    <m.div
      {...props}
      ref={cardRef}
      className={classes}
      data-lift={lift && !tilt ? "true" : "false"}
      data-spotlight-active={active ? "true" : "false"}
      initial={hasStagger ? { opacity: 0, y: 12 } : false}
      whileInView={hasStagger ? { opacity: 1, y: 0 } : undefined}
      viewport={hasStagger ? { once: true, margin: "48px" } : undefined}
      transition={hasStagger ? { ...FORGE_SPRINGS.vivid, delay: Math.min(staggerIndex, 8) * 0.045 } : undefined}
      style={tilt && !reducedMotion ? { ...style, rotateX, rotateY } : style}
      transformTemplate={
        tilt && !reducedMotion
          ? (_, generated) => (generated && generated !== "none" ? `perspective(950px) ${generated}` : "perspective(950px)")
          : undefined
      }
      onPointerMove={handlePointerMove}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      {children}
    </m.div>
  );
}
