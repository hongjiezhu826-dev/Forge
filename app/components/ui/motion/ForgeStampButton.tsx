"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../../../design-system/motionPresets";
import { useSiteMotion } from "../Motion";
import { fireForgeSparksFromElement } from "./ForgeParticles";

export type ForgeStampButtonProps = {
  /** 主动作文案，例如「长按核准通过」 */
  label: string;
  /** 落章完成文案，默认「已核准」 */
  stampedLabel?: string;
  /** 朱砂印章字符（1~2 字），默认「印」 */
  sealText?: string;
  /** 蓄力时长（毫秒），默认 800ms */
  holdDurationMs?: number;
  /** 语义色调 */
  tone?: "brand" | "danger";
  size?: "small" | "medium";
  disabled?: boolean;
  loading?: boolean;
  /** 外部受控已完成状态 */
  stamped?: boolean;
  /** 允许极短单击（< 120ms）直接触发落章确认（仅用于兼容历史单击流程，默认 false 严格长按） */
  allowClickConfirm?: boolean;
  /** 蓄力前校验钩子：返回 false 时阻断蓄力与落章（如表单未填完时立即提示并聚焦） */
  beforeCharge?: () => boolean;
  /** 落章动画触发瞬间回调（用于联动外层朱砂大章 ForgeSealMark） */
  onStampComplete?: () => void;
  className?: string;
  ariaLabel?: string;
  /** 蓄力满格或键盘无障碍确认时触发 */
  onConfirm: () => boolean | Promise<boolean | void> | void;
};

/**
 * 墨黑圆角胶囊 · 长按 800ms 蓄力微震 + 熔金渐变充能 + 全视口火花落章确认组件：
 * - 指针长按期间触发 90ms 高频微震与左→右熔金渐变蓄能；中途松手平滑回退并闪示长按提示；
 * - 满格发射 16 颗视口级火花（永不被按钮裁切），联动外层 ForgeSealMark 朱砂落章；
 * - 键盘聚焦按 Enter / Space 提供无障碍无长按确认路径；完整尊重 prefers-reduced-motion。
 */
export function ForgeStampButton({
  label,
  stampedLabel = "已核准",
  sealText = "印",
  holdDurationMs = 800,
  tone = "brand",
  size = "medium",
  disabled = false,
  loading = false,
  stamped: controlledStamped,
  allowClickConfirm = false,
  beforeCharge,
  onStampComplete,
  className,
  ariaLabel,
  onConfirm,
}: ForgeStampButtonProps) {
  const { reducedMotion } = useSiteMotion();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [charging, setCharging] = useState(false);
  const [retracting, setRetracting] = useState(false);
  const [earlyHint, setEarlyHint] = useState(false);
  const [progress, setProgress] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [internalStamped, setInternalStamped] = useState(false);
  const activePointerIdRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const committedRef = useRef(false);

  const stamped = controlledStamped ?? internalStamped;
  const isDisabled = disabled || loading;
  const holdHint = `${(holdDurationMs / 1000).toFixed(1)}s`;

  if ((isDisabled || stamped) && (charging || earlyHint)) {
    setCharging(false);
    setEarlyHint(false);
    setRetracting(true);
    setProgress(0);
  }

  const clearCharge = useCallback(() => {
    const pointerId = activePointerIdRef.current;
    const button = buttonRef.current;
    activePointerIdRef.current = null;
    if (pointerId !== null && button?.hasPointerCapture?.(pointerId)) button.releasePointerCapture(pointerId);
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
  }, []);

  const stopCharge = useCallback((resetProgress: boolean) => {
    clearCharge();
    setCharging(false);
    setEarlyHint(false);
    if (resetProgress) {
      setRetracting(true);
      setProgress(0);
    }
  }, [clearCharge]);

  useLayoutEffect(() => clearCharge, [clearCharge]);
  useLayoutEffect(() => {
    if (isDisabled || stamped) clearCharge();
  }, [clearCharge, isDisabled, stamped]);

  const flashEarlyHint = useCallback(() => {
    setEarlyHint(true);
    hintTimerRef.current = window.setTimeout(() => {
      setEarlyHint(false);
      hintTimerRef.current = null;
    }, 1050);
  }, []);

  const commitStamp = useCallback(async () => {
    if (committedRef.current || isDisabled || stamped) return;
    if (beforeCharge?.() === false) {
      stopCharge(true);
      return;
    }
    committedRef.current = true;
    stopCharge(false);
    setRetracting(false);
    setProgress(1);
    setConfirming(true);

    let succeeded: boolean;
    try {
      succeeded = (await onConfirm()) !== false;
    } catch {
      succeeded = false;
    }
    if (!buttonRef.current) return;
    setConfirming(false);
    if (!succeeded) {
      committedRef.current = false;
      setInternalStamped(false);
      stopCharge(true);
      return;
    }

    committedRef.current = false;
    setInternalStamped(true);
    onStampComplete?.();
    if (!reducedMotion) {
      fireForgeSparksFromElement(buttonRef.current, {
        count: 16,
        palette: tone === "danger" ? "brand" : "mixed",
      });
    }
  }, [beforeCharge, isDisabled, onConfirm, onStampComplete, reducedMotion, stamped, stopCharge, tone]);
  const latestCommit = useRef(commitStamp);
  useLayoutEffect(() => { latestCommit.current = commitStamp; }, [commitStamp]);

  const handlePointerDown = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    if (isDisabled || stamped || committedRef.current || activePointerIdRef.current !== null) return;
    if (!event.isPrimary || event.button !== 0) return;
    if (beforeCharge?.() === false) {
      event.preventDefault();
      return;
    }
    clearCharge();
    activePointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setRetracting(false);
    setEarlyHint(false);
    setCharging(true);
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      const ratio = Math.min(1, (now - startTimeRef.current) / holdDurationMs);
      setProgress(ratio);
      if (ratio < 1) frameRef.current = window.requestAnimationFrame(tick);
    };

    frameRef.current = window.requestAnimationFrame(tick);
    timeoutRef.current = window.setTimeout(() => {
      void latestCommit.current();
    }, holdDurationMs);
  }, [beforeCharge, clearCharge, holdDurationMs, isDisabled, stamped]);

  const handleCancelHold = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerId === activePointerIdRef.current) stopCharge(true);
  }, [stopCharge]);

  const isInside = (event: PointerEvent<HTMLButtonElement>) => {
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    return event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
  };

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerId !== activePointerIdRef.current) return;
    if (!isInside(event)) {
      stopCharge(true);
      return;
    }
    const elapsed = performance.now() - startTimeRef.current;
    if (elapsed >= holdDurationMs || (allowClickConfirm && elapsed < 120)) {
      void commitStamp();
      return;
    }
    stopCharge(true);
    flashEarlyHint();
  };

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    const native = event.nativeEvent;
    if (event.detail !== 0 || ("pointerType" in native && native.pointerType) || activePointerIdRef.current !== null) return;
    void commitStamp();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) void commitStamp();
    }
  };

  const busy = loading || confirming;
  const displayText = busy
    ? "落章提交中…"
    : stamped
      ? `✓ ${stampedLabel}`
      : charging
        ? "蓄力中…"
        : earlyHint
          ? `请长按 ${holdHint}`
          : label;

  return (
    <m.button
      ref={buttonRef}
      type="button"
      disabled={isDisabled && !confirming}
      aria-disabled={confirming || undefined}
      aria-label={ariaLabel ?? label}
      aria-description={allowClickConfirm ? undefined : `鼠标、触屏或触控笔需长按 ${(holdDurationMs / 1000).toFixed(1)} 秒，键盘可直接按 Enter 或空格确认。`}
      aria-busy={busy || undefined}
      aria-pressed={stamped}
      className={["forge-stamp-btn", charging && !reducedMotion ? "is-charging" : "", className].filter(Boolean).join(" ")}
      data-charging={String(charging)}
      data-progress={progress.toFixed(2)}
      data-retracting={String(retracting)}
      data-size={size}
      data-stamped={String(stamped)}
      data-tone={tone}
      animate={
        reducedMotion
          ? undefined
          : stamped
            ? { scale: [1.08, 1] }
            : { scale: 1 }
      }
      transition={FORGE_SPRINGS.ceremony}
      onPointerDown={handlePointerDown}
      onPointerMove={(event) => {
        if (event.pointerId === activePointerIdRef.current && !isInside(event)) stopCharge(true);
      }}
      onPointerUp={handlePointerUp}
      onPointerCancel={handleCancelHold}
      onPointerLeave={handleCancelHold}
      onLostPointerCapture={handleCancelHold}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <span
        aria-hidden="true"
        className="forge-stamp-btn__fill"
        style={{ transform: `scaleX(${stamped ? 1 : progress})` }}
      />
      <span className="forge-stamp-btn__content">
        <span aria-hidden="true" className="forge-stamp-btn__sizer" data-label={label} data-hint={`长按 ${holdHint}`}>
          <span className="forge-stamp-btn__seal">{sealText}</span>
        </span>
        <span className="forge-stamp-btn__label">
          <m.span
            aria-hidden="true"
            className="forge-stamp-btn__seal"
            animate={
              reducedMotion
                ? undefined
                : stamped
                  ? { rotate: [-18, 0], scale: [1.36, 1] }
                  : { rotate: 0, scale: 1 }
            }
            transition={FORGE_SPRINGS.ceremony}
          >
            {sealText}
          </m.span>
          <span>{displayText}</span>
          {!stamped && !busy && !charging && !earlyHint ? (
            <span className="forge-stamp-btn__hint">长按 {holdHint}</span>
          ) : null}
        </span>
      </span>
    </m.button>
  );
}

/**
 * 倾斜 -12° 朱砂印章（配合 ForgeStampButton 满格落章猛砸入场，支持 16 颗全视口火花迸溅）。
 */
export function ForgeSealMark({
  visible,
  text = "已核准 · FORGED",
  animated = true,
  sparkOnShow = false,
  className,
}: {
  visible: boolean;
  text?: string;
  animated?: boolean;
  sparkOnShow?: boolean;
  className?: string;
}) {
  const { reducedMotion } = useSiteMotion();
  const sealRef = useRef<HTMLSpanElement>(null);
  const prevVisibleRef = useRef(false);

  useEffect(() => {
    if (visible && !prevVisibleRef.current && sparkOnShow && animated && !reducedMotion) {
      fireForgeSparksFromElement(sealRef.current, { count: 16, palette: "mixed" });
    }
    prevVisibleRef.current = visible;
  }, [animated, reducedMotion, sparkOnShow, visible]);

  if (!visible) return null;

  return (
    <span
      ref={sealRef}
      aria-hidden="true"
      className={[
        "forge-seal-mark",
        animated && !reducedMotion ? "forge-seal-mark--slam" : "forge-seal-mark--settled",
        className,
      ].filter(Boolean).join(" ")}
      data-seal-visible="true"
    >
      {text}
    </span>
  );
}
