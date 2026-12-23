"use client";

import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "../Button";

export type MorphButtonPhase = "idle" | "loading" | "success" | "error";

export type MorphActionButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
> & {
  /** 受控阶段；若省略则可由 onAction Promise 自动驱动 */
  phase?: MorphButtonPhase;
  /** 异步动作，自动流转 idle → loading → success / error 并在短暂展示后回落 */
  onAction?: () => Promise<void> | void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loadingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  resetAfterMs?: number;
};

export function MorphActionButton({
  children,
  className,
  disabled = false,
  icon,
  loadingLabel = "处理中…",
  successLabel = "已完成",
  errorLabel = "请重试",
  onAction,
  onClick,
  phase: controlledPhase,
  resetAfterMs = 1600,
  size = "medium",
  type = "button",
  variant = "primary",
  ...props
}: MorphActionButtonProps) {
  const [internalPhase, setInternalPhase] = useState<MorphButtonPhase>("idle");
  const timerRef = useRef<number | null>(null);

  const phase = controlledPhase ?? internalPhase;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = useCallback(async (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || !onAction || disabled || phase === "loading") return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (controlledPhase === undefined) setInternalPhase("loading");
    try {
      await onAction();
      if (controlledPhase === undefined) {
        setInternalPhase("success");
        timerRef.current = window.setTimeout(() => {
          setInternalPhase("idle");
          timerRef.current = null;
        }, resetAfterMs);
      }
    } catch {
      if (controlledPhase === undefined) {
        setInternalPhase("error");
        timerRef.current = window.setTimeout(() => {
          setInternalPhase("idle");
          timerRef.current = null;
        }, resetAfterMs + 200);
      }
    }
  }, [controlledPhase, disabled, onAction, onClick, phase, resetAfterMs]);

  const label = { idle: children, loading: loadingLabel, success: successLabel, error: errorLabel }[phase];
  return (
    <Button
      {...props}
      type={type}
      disabled={disabled}
      loading={phase === "loading"}
      className={className}
      data-phase={phase}
      size={size}
      status={phase === "success" || phase === "error" ? phase : "idle"}
      variant={variant}
      icon={phase === "idle" ? icon : undefined}
      onClick={handleClick}
    >
      {label}
    </Button>
  );
}
