"use client";

import { Hand } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { clamp, createSpring, smoothstep, stepSpring } from "../../../../lib/mobile/spring";
import { useReducedMotion } from "../../../../lib/mobile/useReducedMotion";
import "./hold-confirm.css";

export type HoldConfirmTone = "brand" | "danger" | "positive";

export type HoldConfirmButtonProps = {
  label: string;
  chargingLabel?: string;
  confirmedLabel?: string;
  tone?: HoldConfirmTone;
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
  onError?: (error: unknown) => void;
  actionId?: string;
  className?: string;
};

const HOLD_DURATION = 1.9;
const DRAIN_DURATION = 0.45;
const SUCCESS_HOLD_DURATION = 1.45;
const BOUNDS_PAD = 30;
const REDUCED_HOLD_DURATION = 0.7;
const SEALED_WIDTH = 0.76;
const SEAL_SPRING = { response: 0.42, dampingFraction: 0.58 };
const RESTORE_SPRING = { response: 0.50, dampingFraction: 0.82 };
const SQUASH_DURATION = 0.11;
const REBOUND_DURATION = 0.6;
const POP_X_SPRING = { response: 0.30, dampingFraction: 0.42 };
const POP_Y_SPRING = { response: 0.32, dampingFraction: 0.38 };
const WAVE_STEPS = 26;

type HoldPhase = "idle" | "charging" | "draining" | "confirming" | "confirmed";
type HoldKey = " " | "Enter";
type HoldInput = { kind: "pointer"; id: number } | { kind: "key"; key: HoldKey };

type HoldState = {
  phase: HoldPhase;
  input: HoldInput | null;
  anchorProgress: number;
  startedAt: number;
  duration: number;
  timer: number | undefined;
};

function isHoldKey(key: string): key is HoldKey {
  return key === " " || key === "Enter";
}

function rawProgress(state: HoldState, now: number) {
  const elapsed = Math.max(0, now - state.startedAt) / 1000;
  switch (state.phase) {
    case "idle": return 0;
    case "charging": return clamp(state.anchorProgress + elapsed / state.duration, 0, 1);
    case "draining": return Math.max(0, state.anchorProgress - elapsed / DRAIN_DURATION);
    default: return 1;
  }
}

function easedCharge(progress: number) {
  return 0.62 * progress + 0.38 * smoothstep(progress);
}

function fillRect(width: number, height: number) {
  return `M0 0 H${width} V${height} H0 Z`;
}

function liquidPath(width: number, height: number, p: number, phase: number, amp: number, lead: number) {
  if (p <= 0.002) return "";
  if (p >= 0.998) return fillRect(width, height);

  const envelope = Math.min(1, p * 7) * Math.min(1, (1 - p) * 9);
  const frontX = width * p;
  let path = "M0 0";
  for (let i = 0; i <= WAVE_STEPS; i += 1) {
    const f = i / WAVE_STEPS;
    const waveA = Math.sin(f * Math.PI * 2.3 + phase * 5.2) * amp * envelope;
    const waveB = Math.sin(f * Math.PI * 4.6 - phase * 3.4) * amp * 0.45 * envelope;
    const bulge = Math.sin(f * Math.PI) * amp * 0.9 * envelope;
    const x = frontX + lead * envelope + waveA + waveB + bulge;
    path += ` L${x.toFixed(2)} ${(height * f).toFixed(2)}`;
  }
  return `${path} L0 ${height} Z`;
}

export function HoldConfirmButton({
  label,
  chargingLabel = "按住确认",
  confirmedLabel = "已确认执行",
  tone = "brand",
  disabled = false,
  onConfirm,
  onError,
  actionId,
  className,
}: HoldConfirmButtonProps) {
  const id = useId();
  const reducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<HoldPhase>("idle");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLSpanElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const leadRef = useRef<SVGPathElement>(null);
  const waveRef = useRef<SVGPathElement>(null);
  const widthSpring = useRef(createSpring(1));
  // Keep input ownership and the confirmation lock synchronous across React commits.
  const state = useRef<HoldState>({
    phase: "idle", input: null, anchorProgress: 0, startedAt: 0, duration: HOLD_DURATION, timer: undefined,
  });

  const changePhase = useCallback((next: HoldPhase, anchorProgress = 0, now = performance.now()) => {
    const hold = state.current;
    window.clearTimeout(hold.timer);
    hold.timer = undefined;
    hold.phase = next;
    hold.anchorProgress = anchorProgress;
    hold.startedAt = now;
    setPhase(next);
  }, []);

  const drain = useCallback(() => {
    const hold = state.current;
    if (hold.phase !== "charging") return;
    const now = performance.now();
    changePhase("draining", rawProgress(hold, now), now);
  }, [changePhase]);

  const endHold = useCallback(() => {
    state.current.input = null;
    drain();
  }, [drain]);

  useLayoutEffect(() => {
    const hold = state.current;
    window.addEventListener("blur", endHold);
    return () => {
      window.removeEventListener("blur", endHold);
      window.clearTimeout(hold.timer);
    };
  }, [endHold]);

  useLayoutEffect(() => {
    if (disabled) endHold();
  }, [disabled, endHold]);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    const surface = surfaceRef.current;
    const lead = leadRef.current;
    const wave = waveRef.current;
    if (!button || !surface || !lead || !wave) return;

    const hold = state.current;
    const charging = phase === "charging";
    const confirmed = phase === "confirmed";
    const width = widthSpring.current;
    width.target = confirmed && !reducedMotion ? SEALED_WIDTH : 1;
    if (reducedMotion) {
      width.value = 1;
      width.velocity = 0;
    }
    const popX = createSpring(1.07);
    const popY = createSpring(0.88);
    popX.target = 1;
    popY.target = 1;

    let lastTime = performance.now();
    let frame: number | undefined;

    const paint = (now: number) => {
      if (hold.phase !== phase) return;
      const dt = Math.max(0, now - lastTime) / 1000;
      lastTime = now;
      const t = (now / 1000) % 600;
      const raw = rawProgress(hold, now);
      const progress = reducedMotion ? raw : easedCharge(raw);
      const charge = confirmed ? 0 : progress;
      const draining = phase === "draining" && raw > 0;
      const widthMoving = !reducedMotion && stepSpring(width, dt, confirmed ? SEAL_SPRING : RESTORE_SPRING);

      if (charge > 0) {
        const w = button.clientWidth * width.value;
        const h = button.clientHeight;
        lead.setAttribute("d", reducedMotion ? "" : liquidPath(w, h, charge, t * 0.8 + 1.7, 7, 9));
        wave.setAttribute("d", reducedMotion ? fillRect(w * charge, h) : liquidPath(w, h, charge, t, 5, 0));
      } else {
        lead.setAttribute("d", "");
        wave.setAttribute("d", "");
      }

      const percent = Math.round(progress * 100);
      button.dataset.progress = String(percent);
      progressRef.current?.setAttribute("aria-valuenow", String(percent));
      surface.style.setProperty("--m-hold-percent", `"${percent}%"`);
      button.style.setProperty("--m-hold-charge", String(charge));

      const tau = Math.max(0, now - hold.startedAt) / 1000;
      const popping = confirmed && !reducedMotion && tau < SQUASH_DURATION + REBOUND_DURATION;
      let sx = 1;
      let sy = 1;
      if (popping) {
        if (tau <= SQUASH_DURATION) {
          const cubic = smoothstep(tau / SQUASH_DURATION);
          sx = 1 + 0.07 * cubic;
          sy = 1 - 0.12 * cubic;
        } else {
          const reboundStep = Math.min(dt, tau - SQUASH_DURATION);
          stepSpring(popX, reboundStep, POP_X_SPRING);
          stepSpring(popY, reboundStep, POP_Y_SPRING);
          sx = popX.value;
          sy = popY.value;
        }
      }

      const amp = charging && !reducedMotion ? Math.pow(charge, 1.6) * 1.25 : 0;
      const dx = Math.sin(t * 61) * amp + Math.sin(t * 37) * amp * 0.4;
      const dy = Math.cos(t * 53) * amp * 0.55;
      const scale = reducedMotion ? 1 : (1 - 0.022 * charge) * (charging ? 0.968 : 1);
      surface.style.width = `${width.value * 100}%`;
      surface.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale * sx}, ${scale * sy})`;

      if (phase === "draining" && !draining) changePhase("idle");
      else if (charging || draining || widthMoving || popping) frame = requestAnimationFrame(paint);
    };

    paint(lastTime);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [changePhase, phase, reducedMotion]);

  async function confirm(button: HTMLButtonElement) {
    const hold = state.current;
    if (hold.phase !== "charging" || button.disabled) return;
    changePhase("confirming");
    try {
      await onConfirm();
    } catch (error) {
      if (buttonRef.current === button) changePhase("idle");
      if (onError) onError(error);
      else throw error;
      return;
    }
    if (buttonRef.current !== button) return;
    changePhase("confirmed");
    hold.timer = window.setTimeout(() => changePhase("idle"), SUCCESS_HOLD_DURATION * 1000);
  }

  function beginHold(input: HoldInput, button: HTMLButtonElement) {
    const hold = state.current;
    if (button.disabled || hold.input || (hold.phase !== "idle" && hold.phase !== "draining")) return;

    if (input.kind === "pointer") button.setPointerCapture(input.id);
    const now = performance.now();
    const progress = rawProgress(hold, now);
    hold.input = input;
    hold.duration = reducedMotion ? REDUCED_HOLD_DURATION : HOLD_DURATION;
    changePhase("charging", progress, now);
    hold.timer = window.setTimeout(() => { void confirm(button); }, Math.ceil((1 - progress) * hold.duration * 1000));
  }

  function movePointer(event: PointerEvent<HTMLButtonElement>) {
    const hold = state.current;
    if (hold.phase !== "charging" || hold.input?.kind !== "pointer" || hold.input.id !== event.pointerId) return;
    const { top, right, bottom, left } = event.currentTarget.getBoundingClientRect();
    const { clientX, clientY } = event;
    if (clientX < left - BOUNDS_PAD || clientX > right + BOUNDS_PAD ||
        clientY < top - BOUNDS_PAD || clientY > bottom + BOUNDS_PAD) drain();
  }

  function endPointer(event: PointerEvent<HTMLButtonElement>) {
    const input = state.current.input;
    if (input?.kind === "pointer" && input.id === event.pointerId) endHold();
  }

  function pressKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (!isHoldKey(event.key)) return;
    event.preventDefault();
    if (!event.repeat) beginHold({ kind: "key", key: event.key }, event.currentTarget);
  }

  function releaseKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (!isHoldKey(event.key)) return;
    event.preventDefault();
    const input = state.current.input;
    if (input?.kind === "key" && input.key === event.key) endHold();
  }

  const confirmed = phase === "confirmed";
  const confirming = phase === "confirming";
  const showProgress = phase === "charging" || confirming;
  const fillClip = `url(#${id}-liquid)`;
  const visibleLabel = {
    idle: label,
    charging: chargingLabel,
    draining: label,
    confirming: "执行中…",
    confirmed: confirmedLabel,
  }[phase];
  const content = (
    <>
      {confirmed && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path className="m-hold-confirm__check" d="M2.8 10.8 L8 15.8 L17.4 4.8" pathLength={1}
            stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={1} />
        </svg>
      )}
      {!confirmed && !showProgress && <Hand className="m-hold-confirm__hand" size={16} />}
      <span className="m-hold-confirm__text">{visibleLabel}</span>
      {showProgress && <span className="m-hold-confirm__percent" />}
    </>
  );

  return (
    <button
      aria-busy={confirming}
      aria-disabled={disabled || confirming || confirmed}
      aria-label={label}
      className={["m-hold-confirm", className].filter(Boolean).join(" ")}
      data-action-id={actionId}
      data-phase={phase}
      data-progress="0"
      data-reduced-motion={reducedMotion}
      data-tone={tone}
      disabled={disabled}
      onBlur={endHold}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={pressKey}
      onKeyUp={releaseKey}
      onLostPointerCapture={endPointer}
      onPointerCancel={endPointer}
      onPointerDown={(event) => {
        if (event.button === 0) beginHold({ kind: "pointer", id: event.pointerId }, event.currentTarget);
      }}
      onPointerMove={movePointer}
      onPointerUp={endPointer}
      ref={buttonRef}
      type="button"
    >
      <span
        aria-label={label}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={0}
        className="sr-only"
        ref={progressRef}
        role="progressbar"
      />
      <span aria-hidden="true" className="m-hold-confirm__surface" ref={surfaceRef}>
        <svg className="m-hold-confirm__liquid">
          <defs>
            <path id={`${id}-wave`} ref={waveRef} />
            <clipPath id={`${id}-liquid`} clipPathUnits="userSpaceOnUse">
              <use href={`#${id}-wave`} />
            </clipPath>
            <linearGradient id={`${id}-sheen`} x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--m-on-brand)" stopOpacity={0.30} />
              <stop offset="48%" stopColor="var(--m-on-brand)" stopOpacity={0.04} />
              <stop offset="100%" stopColor="var(--m-ink)" stopOpacity={0.14} />
            </linearGradient>
          </defs>
          <path fill="var(--m-hold-fill)" opacity={0.42} ref={leadRef} />
          <use fill="var(--m-hold-fill)" href={`#${id}-wave`} />
          <use className="m-hold-confirm__sheen" fill={`url(#${id}-sheen)`} href={`#${id}-wave`} />
        </svg>
        <span className="m-hold-confirm__label">{content}</span>
        {!confirmed && (
          <span className="m-hold-confirm__label m-hold-confirm__label--filled" style={{ clipPath: fillClip }}>{content}</span>
        )}
      </span>
    </button>
  );
}
