"use client";

import { useCallback, useImperativeHandle, useRef, useState, type FocusEvent, type HTMLAttributes, type PointerEvent, type ReactNode, type Ref } from "react";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../../../design-system/motionPresets";
import { useSiteMotion } from "../Motion";

type TrackRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  snap: boolean;
};

export type HoverTrackListProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
  /** 用于匹配需要吸附游标的子项 CSS 选择器 */
  itemSelector?: string;
  /** 游标圆角覆盖 */
  pillClassName?: string;
};

const DEFAULT_SELECTOR = '[data-hover-track-item], [role="menuitem"], [role="option"], li > a, li > button';
const TRACK_SPRING = { type: "spring", stiffness: 380, damping: 26, mass: 0.85 } as const;

/**
 * 列表弹簧悬浮游标底板容器：
 * - 首次移入目标行时直贴定位淡入（零跨距飞跃）；
 * - 行间移动以真实物理弹簧（k=380, d=26）丝滑追随位置与尺寸，不干扰业务 DOM 结构。
 */
export function HoverTrackList({
  children,
  className,
  itemSelector = DEFAULT_SELECTOR,
  pillClassName,
  ref,
  onPointerOver,
  onPointerLeave,
  onFocus,
  onBlur,
  ...props
}: HoverTrackListProps) {
  const { reducedMotion } = useSiteMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  useImperativeHandle<HTMLDivElement | null, HTMLDivElement | null>(ref, () => containerRef.current, []);
  const [rect, setRect] = useState<TrackRect>({ x: 0, y: 0, width: 0, height: 0, visible: false, snap: true });

  const trackElement = useCallback((target: EventTarget | null, from?: EventTarget | null) => {
    if (reducedMotion || !(target instanceof Element)) return;
    const container = containerRef.current;
    if (!container) return;
    const item = target.closest(itemSelector);
    if (!item || !container.contains(item) || item === container) return;
    if (from instanceof Element && from.closest(itemSelector) === item) return;
    if (item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true" || item.hasAttribute("data-disabled")) {
      return;
    }
    const containerBox = container.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    if (itemBox.width <= 0 || itemBox.height <= 0) return;
    const nextX = Math.round(itemBox.left - containerBox.left + container.scrollLeft);
    const nextY = Math.round(itemBox.top - containerBox.top + container.scrollTop);
    const nextWidth = Math.round(itemBox.width);
    const nextHeight = Math.round(itemBox.height);
    setRect((current) => ({
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight,
      visible: true,
      snap: !current.visible,
    }));
  }, [itemSelector, reducedMotion]);

  const handlePointerOver = useCallback((event: PointerEvent<HTMLDivElement>) => {
    onPointerOver?.(event);
    if (event.pointerType === "mouse") trackElement(event.target, event.relatedTarget);
  }, [onPointerOver, trackElement]);

  const handlePointerLeave = useCallback((event: PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(event);
    setRect((current) => (current.visible ? { ...current, visible: false, snap: false } : current));
  }, [onPointerLeave]);

  const handleFocus = useCallback((event: FocusEvent<HTMLDivElement>) => {
    onFocus?.(event);
    trackElement(event.target);
  }, [onFocus, trackElement]);

  const handleBlur = useCallback((event: FocusEvent<HTMLDivElement>) => {
    onBlur?.(event);
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setRect((current) => (current.visible ? { ...current, visible: false, snap: false } : current));
    }
  }, [onBlur]);

  const transition = rect.snap
    ? {
        x: { duration: 0 },
        y: { duration: 0 },
        width: { duration: 0 },
        height: { duration: 0 },
        opacity: { duration: 0.18 },
        scale: { duration: 0.18 },
      }
    : rect.visible
      ? TRACK_SPRING
      : FORGE_SPRINGS.crispExit;

  return (
    <div
      {...props}
      ref={containerRef}
      className={["forge-hover-track", className].filter(Boolean).join(" ")}
      onPointerOver={handlePointerOver}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {!reducedMotion && rect.width > 0 ? (
        <m.div
          aria-hidden="true"
          className={["forge-hover-track__pill", pillClassName].filter(Boolean).join(" ")}
          initial={false}
          animate={{
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            opacity: rect.visible ? 1 : 0,
            scale: rect.visible ? 1 : 0.985,
          }}
          transition={transition}
        />
      ) : null}
      {children}
    </div>
  );
}
