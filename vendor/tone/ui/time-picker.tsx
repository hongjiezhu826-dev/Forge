"use client";

import { getLocalTimeZone, parseTime, Time, today } from "@internationalized/date";
import { Calendar as CalendarIcon, ChevronDown, Clock, X } from "lucide-react";
import { AnimatePresence, LayoutGroup, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import { type ToneLocale, triggerToneSound } from "../format";
import { TONE_ICON_STROKE } from "../icons";
import { resolveToneTransition, TONE_EXIT_TRANSITION, TONE_SPRING_SNAPPY } from "../motion-tokens";
import { triggerToneHaptic, useToneIsMobile, useToneLocale, useToneMotionMode } from "../runtime";
import { ToneButton } from "./button";
import { ToneCalendar } from "./calendar";
import { useToneFieldContext, useToneFormError } from "./field";
import { TonePopover } from "./popover";
import { ToneCollapse } from "./presence";
import { ToneSheet } from "./sheet";
import { ToneTransitionPanel } from "./transition-panel";

export interface ToneTimePreset {
  label: string;
  value: string;
}

export interface ToneTimePickerProps {
  /** Controlled 24h time string (`HH:mm` or `HH:mm:ss` when `showSeconds` is true). */
  value?: string;
  /** Uncontrolled initial time string. */
  defaultValue?: string;
  onChange?: (time: string) => void;
  showSeconds?: boolean;
  minuteStep?: number;
  secondStep?: number;
  use12Hour?: boolean;
  minTime?: string;
  maxTime?: string;
  presets?: ReadonlyArray<ToneTimePreset | string>;
  showNowButton?: boolean;
  clearable?: boolean;
  size?: "sm" | "md" | "lg";
  placeholder?: string;
  mobileSheet?: boolean;
  mobileTitle?: string;
  forceMobileSheet?: boolean;
  locale?: ToneLocale;
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  error?: string | boolean | null;
  "aria-invalid"?: React.AriaAttributes["aria-invalid"];
  "aria-describedby"?: string;
  "aria-labelledby"?: string;
  "aria-required"?: React.AriaAttributes["aria-required"];
  className?: string;
}

export interface ToneDateTimePickerProps {
  /** Controlled date-time string (`YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss`). */
  value?: string;
  /** Uncontrolled initial date-time string. */
  defaultValue?: string;
  onChange?: (dateTime: string) => void;
  minDate?: string;
  maxDate?: string;
  minTimeOnStartDate?: string;
  maxTimeOnEndDate?: string;
  isDateDisabled?: (isoDate: string) => boolean;
  weekStartsOn?: 0 | 1;
  showSeconds?: boolean;
  minuteStep?: number;
  secondStep?: number;
  use12Hour?: boolean;
  presets?: ReadonlyArray<ToneTimePreset | string>;
  showNowButton?: boolean;
  clearable?: boolean;
  size?: "sm" | "md" | "lg";
  placeholder?: string;
  mobileSheet?: boolean;
  mobileTitle?: string;
  forceMobileSheet?: boolean;
  locale?: ToneLocale;
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  error?: string | boolean | null;
  "aria-invalid"?: React.AriaAttributes["aria-invalid"];
  "aria-describedby"?: string;
  "aria-labelledby"?: string;
  "aria-required"?: React.AriaAttributes["aria-required"];
  className?: string;
}

interface TimePickerParts {
  hour: number;
  minute: number;
  second: number;
}

const DEFAULT_TIME_PICKER_PRESETS: ReadonlyArray<string> = ["09:00", "12:00", "14:00", "18:00"];

function padTimePickerUnit(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function parseTimePickerValue(raw?: string): TimePickerParts | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const normalized = /^\d:\d{2}(:\d{2})?$/.test(trimmed) ? `0${trimmed}` : trimmed;
  try {
    const parsed = parseTime(normalized);
    return { hour: parsed.hour, minute: parsed.minute, second: parsed.second };
  } catch {
    return null;
  }
}

function formatTimePickerValue(parts: TimePickerParts, showSeconds: boolean): string {
  const t = new Time(
    Math.max(0, Math.min(23, Math.floor(parts.hour))),
    Math.max(0, Math.min(59, Math.floor(parts.minute))),
    Math.max(0, Math.min(59, Math.floor(parts.second)))
  );
  const base = `${padTimePickerUnit(t.hour)}:${padTimePickerUnit(t.minute)}`;
  return showSeconds ? `${base}:${padTimePickerUnit(t.second)}` : base;
}

function formatTimePickerDisplay(
  parts: TimePickerParts,
  showSeconds: boolean,
  use12Hour: boolean,
  isZh: boolean
): string {
  if (!use12Hour) return formatTimePickerValue(parts, showSeconds);
  const isPm = parts.hour >= 12;
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const period = isZh ? (isPm ? "下午" : "上午") : isPm ? "PM" : "AM";
  const body = `${padTimePickerUnit(hour12)}:${padTimePickerUnit(parts.minute)}${
    showSeconds ? `:${padTimePickerUnit(parts.second)}` : ""
  }`;
  return isZh ? `${period} ${body}` : `${body} ${period}`;
}

function timePickerToSeconds(parts: TimePickerParts): number {
  return parts.hour * 3600 + parts.minute * 60 + parts.second;
}

function getNowTimePickerParts(minuteStep: number, secondStep: number): TimePickerParts {
  const now = new Date();
  const safeMinStep = Math.max(1, Math.min(60, Math.floor(minuteStep)));
  const safeSecStep = Math.max(1, Math.min(30, Math.floor(secondStep)));
  return {
    hour: now.getHours(),
    minute: Math.floor(now.getMinutes() / safeMinStep) * safeMinStep,
    second: Math.floor(now.getSeconds() / safeSecStep) * safeSecStep,
  };
}

function getTodayDateIso(): string {
  return today(getLocalTimeZone()).toString();
}

function parseDateTimePickerValue(raw?: string): { date: string; time: TimePickerParts | null } {
  if (!raw) return { date: "", time: null };
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{1,2}:\d{2}(?::\d{2})?))?$/);
  if (!match) return { date: "", time: null };
  return {
    date: match[1] ?? "",
    time: parseTimePickerValue(match[2]),
  };
}

function buildTimePickerRange(maxExclusive: number, step: number): number[] {
  const safeStep = Math.max(1, Math.floor(step));
  const list: number[] = [];
  for (let i = 0; i < maxExclusive; i += safeStep) {
    list.push(i);
  }
  return list;
}

function normalizeTimePickerPresets(
  presets: ReadonlyArray<ToneTimePreset | string> | undefined,
  showSeconds: boolean
): ToneTimePreset[] {
  const source = presets ?? DEFAULT_TIME_PICKER_PRESETS;
  const out: ToneTimePreset[] = [];
  for (const item of source) {
    const raw = typeof item === "string" ? item : item.value;
    const parsed = parseTimePickerValue(raw);
    if (!parsed) continue;
    out.push({
      label: typeof item === "string" ? raw : item.label,
      value: formatTimePickerValue(parsed, showSeconds),
    });
  }
  return out;
}

interface TimePickerWheelColumnProps {
  label: string;
  options: ReadonlyArray<{ value: number; label: string; disabled?: boolean }>;
  selectedValue: number;
  onSelect: (value: number) => void;
  touch: boolean;
}

function TimePickerWheelColumn({
  label,
  options,
  selectedValue,
  onSelect,
  touch,
}: TimePickerWheelColumnProps) {
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const itemRefs = React.useRef<Record<number, HTMLButtonElement | null>>({});
  const mountedRef = React.useRef(false);
  const motionMode = useToneMotionMode();

  const enabledOptions = React.useMemo(() => options.filter((opt) => !opt.disabled), [options]);

  const tabStopValue = React.useMemo(() => {
    const selectedOpt = options.find((opt) => opt.value === selectedValue && !opt.disabled);
    if (selectedOpt) return selectedOpt.value;
    return enabledOptions[0]?.value ?? options[0]?.value;
  }, [options, enabledOptions, selectedValue]);

  React.useEffect(() => {
    const activeEl = itemRefs.current[selectedValue];
    const container = listRef.current;
    if (!activeEl || !container) return;
    const targetTop = Math.max(
      0,
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2
    );
    if (mountedRef.current && motionMode === "normal" && typeof container.scrollTo === "function") {
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    } else {
      container.scrollTop = targetTop;
    }
    mountedRef.current = true;
  }, [selectedValue, motionMode]);

  const handleOptionKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentValue: number) => {
    if (enabledOptions.length === 0) return;
    const pos = enabledOptions.findIndex((opt) => opt.value === currentValue);
    let nextIdx: number | null = null;

    if (e.key === "ArrowDown") {
      nextIdx = pos < 0 ? 0 : (pos + 1) % enabledOptions.length;
    } else if (e.key === "ArrowUp") {
      nextIdx =
        pos < 0
          ? enabledOptions.length - 1
          : (pos - 1 + enabledOptions.length) % enabledOptions.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = enabledOptions.length - 1;
    } else if (e.key === "PageDown") {
      nextIdx = Math.min(enabledOptions.length - 1, (pos < 0 ? 0 : pos) + 5);
    } else if (e.key === "PageUp") {
      nextIdx = Math.max(0, (pos < 0 ? 0 : pos) - 5);
    }

    if (nextIdx !== null) {
      e.preventDefault();
      const target = enabledOptions[nextIdx];
      if (target) {
        triggerToneHaptic("selection");
        triggerToneSound("tick");
        onSelect(target.value);
        itemRefs.current[target.value]?.focus();
      }
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="border-b border-[var(--tone-border-subtle)] px-1 py-1 text-center text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
        {label}
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={label}
        className={toneCn(
          "tone-scrollbar tone-overscroll-contain relative snap-y snap-mandatory overflow-y-auto p-1",
          touch ? "max-h-[220px]" : "max-h-[192px]"
        )}
      >
        <div className="space-y-0.5">
          {options.map((opt) => {
            const active = opt.value === selectedValue;
            const isTabStop = !opt.disabled && opt.value === tabStopValue;
            return (
              <button
                key={opt.value}
                ref={(el) => {
                  itemRefs.current[opt.value] = el;
                }}
                type="button"
                role="option"
                tabIndex={isTabStop ? 0 : -1}
                aria-selected={active}
                disabled={opt.disabled}
                onKeyDown={(e) => handleOptionKeyDown(e, opt.value)}
                onClick={() => {
                  if (opt.disabled) return;
                  triggerToneHaptic("selection");
                  triggerToneSound("tick");
                  onSelect(opt.value);
                }}
                className={toneCn(
                  "tone-tabular tone-focus flex w-full snap-center items-center justify-center rounded-[var(--tone-radius-sm)] border font-medium transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)]",
                  touch
                    ? "h-11 text-[length:var(--tone-text-base)]"
                    : "h-7 text-[length:var(--tone-text-sm)]",
                  active
                    ? "border-[var(--tone-border-subtle)] bg-[var(--tone-bg-selected)] font-semibold text-[var(--tone-ink)]"
                    : "border-transparent text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]",
                  opt.disabled ? "cursor-not-allowed opacity-35" : "cursor-pointer"
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface TimePickerPanelBodyProps {
  parts: TimePickerParts;
  showSeconds: boolean;
  minuteStep: number;
  secondStep: number;
  use12Hour: boolean;
  minTime?: string;
  maxTime?: string;
  presets?: ReadonlyArray<ToneTimePreset | string>;
  showNowButton: boolean;
  touch: boolean;
  isZh: boolean;
  onUpdate: (next: TimePickerParts) => void;
  onConfirm?: () => void;
}

function TimePickerPanelBody({
  parts,
  showSeconds,
  minuteStep,
  secondStep,
  use12Hour,
  minTime,
  maxTime,
  presets,
  showNowButton,
  touch,
  isZh,
  onUpdate,
  onConfirm,
}: TimePickerPanelBodyProps) {
  const minParts = React.useMemo(() => parseTimePickerValue(minTime), [minTime]);
  const maxParts = React.useMemo(() => parseTimePickerValue(maxTime), [maxTime]);
  const minSec = minParts ? timePickerToSeconds(minParts) : null;
  const maxSec = maxParts ? timePickerToSeconds(maxParts) : null;

  const isOutOfRange = React.useCallback(
    (candidate: TimePickerParts) => {
      const sec = timePickerToSeconds(candidate);
      if (minSec !== null && sec < minSec) return true;
      if (maxSec !== null && sec > maxSec) return true;
      return false;
    },
    [minSec, maxSec]
  );

  const clampPartsToRange = React.useCallback(
    (candidate: TimePickerParts): TimePickerParts => {
      let next = { ...candidate };
      const sec = timePickerToSeconds(next);
      if (minParts && minSec !== null && sec < minSec) {
        const safeMinStep = Math.max(1, Math.floor(minuteStep));
        const safeSecStep = Math.max(1, Math.floor(secondStep));
        let m = Math.ceil(minParts.minute / safeMinStep) * safeMinStep;
        let h = minParts.hour;
        if (m >= 60) {
          h = Math.min(23, h + 1);
          m = 0;
        }
        let s = showSeconds
          ? h === minParts.hour && m === minParts.minute
            ? Math.ceil(minParts.second / safeSecStep) * safeSecStep
            : 0
          : 0;
        if (s >= 60) {
          s = 0;
          m += safeMinStep;
          if (m >= 60) {
            h = Math.min(23, h + 1);
            m = 0;
          }
        }
        next = { hour: h, minute: m, second: s };
      }
      if (maxParts && maxSec !== null && timePickerToSeconds(next) > maxSec) {
        const safeMinStep = Math.max(1, Math.floor(minuteStep));
        const safeSecStep = Math.max(1, Math.floor(secondStep));
        const h = maxParts.hour;
        const m = Math.floor(maxParts.minute / safeMinStep) * safeMinStep;
        const s = showSeconds
          ? m === maxParts.minute
            ? Math.floor(maxParts.second / safeSecStep) * safeSecStep
            : Math.floor(59 / safeSecStep) * safeSecStep
          : 0;
        next = { hour: h, minute: m, second: s };
      }
      return next;
    },
    [minParts, minSec, maxParts, maxSec, minuteStep, secondStep, showSeconds]
  );

  const amBlocked = minSec !== null && 11 * 3600 + 3599 < minSec;
  const pmBlocked = maxSec !== null && 12 * 3600 > maxSec;

  const isPm = parts.hour >= 12;

  const hourOptions = React.useMemo(() => {
    if (use12Hour) {
      return [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h12) => {
        const h24 = isPm ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12;
        const allBlocked =
          (minSec !== null && h24 * 3600 + 3599 < minSec) ||
          (maxSec !== null && h24 * 3600 > maxSec);
        return { value: h24, label: padTimePickerUnit(h12), disabled: allBlocked };
      });
    }
    return buildTimePickerRange(24, 1).map((h) => {
      const allBlocked =
        (minSec !== null && h * 3600 + 3599 < minSec) || (maxSec !== null && h * 3600 > maxSec);
      return { value: h, label: padTimePickerUnit(h), disabled: allBlocked };
    });
  }, [use12Hour, isPm, minSec, maxSec]);

  const minuteOptions = React.useMemo(
    () =>
      buildTimePickerRange(60, minuteStep).map((m) => ({
        value: m,
        label: padTimePickerUnit(m),
        disabled: isOutOfRange({ hour: parts.hour, minute: m, second: parts.second }),
      })),
    [minuteStep, isOutOfRange, parts.hour, parts.second]
  );

  const secondOptions = React.useMemo(
    () =>
      buildTimePickerRange(60, secondStep).map((s) => ({
        value: s,
        label: padTimePickerUnit(s),
        disabled: isOutOfRange({ hour: parts.hour, minute: parts.minute, second: s }),
      })),
    [secondStep, isOutOfRange, parts.hour, parts.minute]
  );

  const normalizedPresets = React.useMemo(
    () => normalizeTimePickerPresets(presets, showSeconds),
    [presets, showSeconds]
  );

  const currentCanonical = formatTimePickerValue(parts, showSeconds);

  return (
    <div className="space-y-2.5 select-none">
      {normalizedPresets.length > 0 && (
        <div className="grid grid-cols-4 gap-1">
          {normalizedPresets.map((preset) => {
            const parsed = parseTimePickerValue(preset.value);
            if (!parsed) return null;
            const disabledPreset = isOutOfRange(parsed);
            const active = currentCanonical === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                disabled={disabledPreset}
                onClick={() => {
                  if (disabledPreset) return;
                  triggerToneHaptic("selection");
                  triggerToneSound("tick");
                  onUpdate(parsed);
                }}
                className={toneCn(
                  touch ? "min-h-11" : "min-h-7",
                  "tone-tabular tone-focus min-w-0 rounded-[var(--tone-radius-sm)] border py-0.5 text-[length:var(--tone-text-sm)] font-medium transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)]",
                  active
                    ? "border-[var(--tone-border-strong)] bg-[var(--tone-bg-selected)] font-semibold text-[var(--tone-ink)]"
                    : "border-[var(--tone-border)] bg-[var(--tone-bg-surface)] text-[var(--tone-ink-secondary)] hover:border-[var(--tone-border-hover)] hover:text-[var(--tone-ink)]",
                  disabledPreset ? "cursor-not-allowed opacity-40" : "cursor-pointer"
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex divide-x divide-[var(--tone-border)] overflow-hidden rounded-[var(--tone-radius-md)] border border-[var(--tone-border)] bg-[var(--tone-bg-surface)]">
        <TimePickerWheelColumn
          label={isZh ? "时" : "Hr"}
          options={hourOptions}
          selectedValue={parts.hour}
          onSelect={(hour) => onUpdate(clampPartsToRange({ ...parts, hour }))}
          touch={touch}
        />
        <TimePickerWheelColumn
          label={isZh ? "分" : "Min"}
          options={minuteOptions}
          selectedValue={parts.minute}
          onSelect={(minute) => onUpdate(clampPartsToRange({ ...parts, minute }))}
          touch={touch}
        />
        {showSeconds && (
          <TimePickerWheelColumn
            label={isZh ? "秒" : "Sec"}
            options={secondOptions}
            selectedValue={parts.second}
            onSelect={(second) => onUpdate(clampPartsToRange({ ...parts, second }))}
            touch={touch}
          />
        )}
        {use12Hour && (
          <TimePickerWheelColumn
            label={isZh ? "时段" : "AM/PM"}
            options={[
              { value: 0, label: isZh ? "上午" : "AM", disabled: amBlocked },
              { value: 1, label: isZh ? "下午" : "PM", disabled: pmBlocked },
            ]}
            selectedValue={isPm ? 1 : 0}
            onSelect={(period) => {
              const nextHour = period === 1 ? (parts.hour % 12) + 12 : parts.hour % 12;
              onUpdate(clampPartsToRange({ ...parts, hour: nextHour }));
            }}
            touch={touch}
          />
        )}
      </div>

      {(showNowButton || onConfirm) && (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--tone-border-subtle)] pt-2">
          <span className="tone-tabular text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
            {formatTimePickerDisplay(parts, showSeconds, use12Hour, isZh)}
          </span>
          <div className="flex items-center gap-1.5">
            {showNowButton && (
              <button
                type="button"
                onClick={() => {
                  const nowParts = getNowTimePickerParts(minuteStep, secondStep);
                  if (isOutOfRange(nowParts)) return;
                  triggerToneHaptic("selection");
                  triggerToneSound("tick");
                  onUpdate(nowParts);
                }}
                className="tone-focus cursor-pointer rounded-[var(--tone-radius-sm)] px-2 py-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-accent-ink)] transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)] hover:bg-[var(--tone-accent-soft)]"
              >
                {isZh ? "此刻" : "Now"}
              </button>
            )}
            {onConfirm && (
              <ToneButton size="sm" variant="primary" onClick={onConfirm}>
                {isZh ? "确定" : "Done"}
              </ToneButton>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Tabular-numeral time picker with overlay glass popover columns + quick time capsules on desktop
 * and tactile bottom `ToneSheet` fallback on mobile viewports.
 */
export const ToneTimePicker = React.forwardRef<HTMLButtonElement, ToneTimePickerProps>(
  function ToneTimePicker(
    {
      value: controlledValue,
      defaultValue = "",
      onChange,
      showSeconds = false,
      minuteStep = 1,
      secondStep = 1,
      use12Hour = false,
      minTime,
      maxTime,
      presets,
      showNowButton = true,
      clearable = false,
      size = "md",
      placeholder,
      mobileSheet = true,
      mobileTitle,
      forceMobileSheet = false,
      locale: localeProp,
      id: idProp,
      name: nameProp,
      disabled: disabledProp = false,
      required: requiredProp,
      error: errorProp,
      "aria-invalid": ariaInvalidProp,
      "aria-describedby": ariaDescribedbyProp,
      "aria-labelledby": ariaLabelledbyProp,
      "aria-required": ariaRequiredProp,
      className = "",
    },
    forwardedRef
  ) {
    const locale = useToneLocale(localeProp);
    const motionMode = useToneMotionMode();
    const isZh = locale === "zh";
    const isMobile = useToneIsMobile();
    const useSheet = forceMobileSheet || (isMobile && mobileSheet);

    const field = useToneFieldContext();
    const name = nameProp ?? field?.name;
    const formError = useToneFormError(name);
    const id = idProp ?? field?.controlId;
    const disabled = disabledProp || Boolean(field?.disabled);
    const required = requiredProp ?? field?.required;
    const autoId = React.useId();
    const inlineErrorId = `${id ?? autoId}-err`;

    const isAriaInvalid = ariaInvalidProp === true || ariaInvalidProp === "true";
    const errorMessage =
      typeof errorProp === "string" && errorProp.length > 0 ? errorProp : undefined;
    const showInlineError = Boolean(errorMessage && !field?.errorMessage);
    const [lastError, setLastError] = React.useState(errorMessage);
    if (showInlineError && errorMessage !== lastError) setLastError(errorMessage);
    const renderedError = showInlineError ? errorMessage : lastError;
    const hasError =
      Boolean(errorProp) || Boolean(formError) || Boolean(field?.invalid) || isAriaInvalid;
    const describedBy =
      [field?.describedBy, ariaDescribedbyProp, errorMessage ? inlineErrorId : undefined]
        .filter(Boolean)
        .join(" ") || undefined;

    const isControlled = controlledValue !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
    const activeValue = isControlled ? controlledValue : uncontrolledValue;
    const [open, setOpen] = React.useState(false);

    const parsed = React.useMemo(() => parseTimePickerValue(activeValue), [activeValue]);
    const activeParts: TimePickerParts = parsed ?? { hour: 9, minute: 0, second: 0 };

    const commitParts = (next: TimePickerParts) => {
      const formatted = formatTimePickerValue(next, showSeconds);
      if (!isControlled) setUncontrolledValue(formatted);
      onChange?.(formatted);
    };

    const handleClear = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (disabled) return;
      triggerToneHaptic("selection");
      if (!isControlled) setUncontrolledValue("");
      onChange?.("");
    };

    const displayLabel = parsed
      ? formatTimePickerDisplay(parsed, showSeconds, use12Hour, isZh)
      : (placeholder ?? (isZh ? "选择时间" : "Select time"));
    const sheetTitle = mobileTitle ?? (isZh ? "选择时间" : "Select time");
    const showClear = Boolean(clearable && parsed && !disabled);
    const resolvedLabelledBy = ariaLabelledbyProp ?? field?.labelId;

    const pickerPanelId = React.useId();
    const triggerButton = (
      <button
        role="combobox"
        aria-controls={open ? pickerPanelId : undefined}
        data-state={open ? "open" : "closed"}
        ref={forwardedRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-invalid={hasError ? true : ariaInvalidProp}
        aria-describedby={describedBy}
        aria-labelledby={resolvedLabelledBy}
        aria-required={required || ariaRequiredProp || undefined}
        onClick={
          useSheet
            ? () => {
                if (!disabled) setOpen((v) => !v);
              }
            : undefined
        }
        className={toneCn(
          "tone-input-focus flex h-full min-w-0 flex-1 items-center justify-between gap-2 rounded-[inherit] pl-3.5 pr-3 text-left font-normal outline-none select-none",
          disabled ? "cursor-not-allowed" : "cursor-pointer"
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <Clock
            size={14}
            strokeWidth={TONE_ICON_STROKE}
            absoluteStrokeWidth
            className="shrink-0 text-[var(--tone-ink-muted)]"
          />
          <span
            className={toneCn(
              "tone-tabular truncate",
              size === "sm"
                ? "text-[length:var(--tone-text-sm)]"
                : size === "lg"
                  ? "text-[length:var(--tone-text-base)]"
                  : "text-[length:var(--tone-text-caption)]",
              parsed ? "text-[var(--tone-ink)]" : "text-[var(--tone-ink-faint)]"
            )}
          >
            {displayLabel}
          </span>
        </span>
        <ChevronDown
          size={13}
          strokeWidth={TONE_ICON_STROKE}
          absoluteStrokeWidth
          className={toneCn(
            "shrink-0 text-[var(--tone-ink-muted)] transition-transform duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)]",
            open && "rotate-180"
          )}
        />
      </button>
    );

    const clearButton = (
      <AnimatePresence initial={false}>
        {showClear && (
          <motion.div
            key="clear-time"
            initial={
              motionMode === "normal"
                ? { opacity: 0, scale: 0.85 }
                : motionMode === "reduced"
                  ? { opacity: 0 }
                  : false
            }
            animate={{ opacity: 1, scale: 1 }}
            exit={motionMode === "normal" ? { opacity: 0, scale: 0.85 } : { opacity: 0 }}
            transition={resolveToneTransition(TONE_EXIT_TRANSITION, motionMode)}
            className="tone-field-trigger-trailing pr-2 pl-0.5"
          >
            <button
              type="button"
              aria-label={isZh ? "清除时间" : "Clear time"}
              onClick={handleClear}
              className="tone-focus inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-faint)] transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
            >
              <X size={11} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    );

    const panelBody = (
      <TimePickerPanelBody
        parts={activeParts}
        showSeconds={showSeconds}
        minuteStep={minuteStep}
        secondStep={secondStep}
        use12Hour={use12Hour}
        minTime={minTime}
        maxTime={maxTime}
        presets={presets}
        showNowButton={showNowButton}
        touch={useSheet}
        isZh={isZh}
        onUpdate={commitParts}
        onConfirm={() => setOpen(false)}
      />
    );

    return (
      <div className="min-w-0">
        {name && (
          <input
            type="hidden"
            name={name}
            value={activeValue}
            disabled={disabled}
            required={required}
          />
        )}
        <div
          data-invalid={hasError ? "true" : undefined}
          data-disabled={disabled ? "true" : undefined}
          data-state={open ? "open" : undefined}
          className={toneCn(
            "tone-field-trigger tone-field-surface rounded-[var(--tone-radius-md)]",
            size === "sm"
              ? "h-[var(--tone-control-h-sm)] min-h-[var(--tone-control-h-sm)]"
              : size === "lg"
                ? "h-[var(--tone-control-h-lg)] min-h-[var(--tone-control-h-lg)]"
                : "h-[var(--tone-control-h-md)]",
            className
          )}
        >
          {useSheet ? (
            <>
              {triggerButton}
              <ToneSheet
                open={disabled ? false : open}
                onClose={() => setOpen(false)}
                side="bottom"
                title={sheetTitle}
                locale={locale}
              >
                <div id={pickerPanelId}>{panelBody}</div>
              </ToneSheet>
            </>
          ) : (
            <TonePopover
              open={disabled ? false : open}
              onOpenChange={(next) => {
                if (!disabled) setOpen(next);
              }}
              side="bottom"
              align="start"
              className={toneCn(
                "p-3",
                showSeconds || use12Hour
                  ? "w-[min(272px,calc(100vw-16px))]"
                  : "w-[min(236px,calc(100vw-16px))]"
              )}
              trigger={triggerButton}
            >
              <div id={pickerPanelId}>{panelBody}</div>
            </TonePopover>
          )}
          {clearButton}
        </div>
        <ToneCollapse open={showInlineError} unmountOnExit>
          {renderedError && (
            <p
              id={inlineErrorId}
              role="alert"
              className="pt-1.5 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-danger-ink)]"
            >
              {renderedError}
            </p>
          )}
        </ToneCollapse>
      </div>
    );
  }
);

ToneTimePicker.displayName = "ToneTimePicker";

/**
 * Combined date + time picker composing `ToneCalendar` with tabular time scroll columns inside a
 * Overlay glass popover on desktop and a bottom `ToneSheet` on mobile viewports.
 */
export const ToneDateTimePicker = React.forwardRef<HTMLButtonElement, ToneDateTimePickerProps>(
  function ToneDateTimePicker(
    {
      value: controlledValue,
      defaultValue = "",
      onChange,
      minDate,
      maxDate,
      minTimeOnStartDate,
      maxTimeOnEndDate,
      isDateDisabled,
      weekStartsOn,
      showSeconds = false,
      minuteStep = 1,
      secondStep = 1,
      use12Hour = false,
      presets,
      showNowButton = true,
      clearable = false,
      size = "md",
      placeholder,
      mobileSheet = true,
      mobileTitle,
      forceMobileSheet = false,
      locale: localeProp,
      id: idProp,
      name: nameProp,
      disabled: disabledProp = false,
      required: requiredProp,
      error: errorProp,
      "aria-invalid": ariaInvalidProp,
      "aria-describedby": ariaDescribedbyProp,
      "aria-labelledby": ariaLabelledbyProp,
      "aria-required": ariaRequiredProp,
      className = "",
    },
    forwardedRef
  ) {
    const locale = useToneLocale(localeProp);
    const motionMode = useToneMotionMode();
    const isZh = locale === "zh";
    const isMobile = useToneIsMobile();
    const useSheet = forceMobileSheet || (isMobile && mobileSheet);

    const field = useToneFieldContext();
    const name = nameProp ?? field?.name;
    const formError = useToneFormError(name);
    const id = idProp ?? field?.controlId;
    const disabled = disabledProp || Boolean(field?.disabled);
    const required = requiredProp ?? field?.required;
    const autoId = React.useId();
    const inlineErrorId = `${id ?? autoId}-err`;

    const isAriaInvalid = ariaInvalidProp === true || ariaInvalidProp === "true";
    const errorMessage =
      typeof errorProp === "string" && errorProp.length > 0 ? errorProp : undefined;
    const showInlineError = Boolean(errorMessage && !field?.errorMessage);
    const [lastError, setLastError] = React.useState(errorMessage);
    if (showInlineError && errorMessage !== lastError) setLastError(errorMessage);
    const renderedError = showInlineError ? errorMessage : lastError;
    const hasError =
      Boolean(errorProp) || Boolean(formError) || Boolean(field?.invalid) || isAriaInvalid;
    const describedBy =
      [field?.describedBy, ariaDescribedbyProp, errorMessage ? inlineErrorId : undefined]
        .filter(Boolean)
        .join(" ") || undefined;

    const isControlled = controlledValue !== undefined;
    const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
    const activeValue = isControlled ? controlledValue : uncontrolledValue;
    const [open, setOpen] = React.useState(false);
    const mobileTabPillId = React.useId();
    const [mobileTab, setMobileTab] = React.useState<"date" | "time">("date");
    const mobileTabRefs = React.useRef<Record<"date" | "time", HTMLButtonElement | null>>({
      date: null,
      time: null,
    });
    const dateTabId = `${id ?? autoId}-tab-date`;
    const timeTabId = `${id ?? autoId}-tab-time`;
    const datePanelId = `${id ?? autoId}-panel-date`;
    const timePanelId = `${id ?? autoId}-panel-time`;

    const parsed = React.useMemo(() => parseDateTimePickerValue(activeValue), [activeValue]);
    const currentDate = parsed.date;
    const currentTime: TimePickerParts = parsed.time ?? { hour: 9, minute: 0, second: 0 };

    const emitValue = (nextDate: string, nextTime: TimePickerParts) => {
      const resolvedDate = nextDate || getTodayDateIso();
      let time = formatTimePickerValue(nextTime, showSeconds);
      if (resolvedDate === minDate && minTimeOnStartDate && time < minTimeOnStartDate) time = minTimeOnStartDate;
      if (resolvedDate === maxDate && maxTimeOnEndDate && time > maxTimeOnEndDate) time = maxTimeOnEndDate;
      const formatted = resolvedDate + "T" + time;
      if (!isControlled) setUncontrolledValue(formatted);
      onChange?.(formatted);
    };

    const handleClear = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (disabled) return;
      triggerToneHaptic("selection");
      if (!isControlled) setUncontrolledValue("");
      onChange?.("");
    };

    const displayLabel = currentDate
      ? `${currentDate} ${formatTimePickerDisplay(currentTime, showSeconds, use12Hour, isZh)}`
      : (placeholder ?? (isZh ? "选择日期与时间" : "Select date & time"));
    const sheetTitle = mobileTitle ?? (isZh ? "选择日期与时间" : "Select date & time");
    const showClear = Boolean(clearable && currentDate && !disabled);
    const resolvedLabelledBy = ariaLabelledbyProp ?? field?.labelId;

    const pickerPanelId = React.useId();
    const triggerButton = (
      <button
        role="combobox"
        aria-controls={open ? pickerPanelId : undefined}
        data-state={open ? "open" : "closed"}
        ref={forwardedRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-invalid={hasError ? true : ariaInvalidProp}
        aria-describedby={describedBy}
        aria-labelledby={resolvedLabelledBy}
        aria-required={required || ariaRequiredProp || undefined}
        onClick={
          useSheet
            ? () => {
                if (!disabled) setOpen((v) => !v);
              }
            : undefined
        }
        className={toneCn(
          "tone-input-focus flex h-full min-w-0 flex-1 items-center justify-between gap-2 rounded-[inherit] pl-3.5 pr-3 text-left font-normal outline-none select-none",
          disabled ? "cursor-not-allowed" : "cursor-pointer"
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <CalendarIcon
            size={14}
            strokeWidth={TONE_ICON_STROKE}
            absoluteStrokeWidth
            className="shrink-0 text-[var(--tone-ink-muted)]"
          />
          <span
            className={toneCn(
              "tone-tabular truncate",
              size === "sm"
                ? "text-[length:var(--tone-text-sm)]"
                : size === "lg"
                  ? "text-[length:var(--tone-text-base)]"
                  : "text-[length:var(--tone-text-caption)]",
              currentDate ? "text-[var(--tone-ink)]" : "text-[var(--tone-ink-faint)]"
            )}
          >
            {displayLabel}
          </span>
        </span>
        <ChevronDown
          size={13}
          strokeWidth={TONE_ICON_STROKE}
          absoluteStrokeWidth
          className={toneCn(
            "shrink-0 text-[var(--tone-ink-muted)] transition-transform duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)]",
            open && "rotate-180"
          )}
        />
      </button>
    );

    const clearButton = (
      <AnimatePresence initial={false}>
        {showClear && (
          <motion.div
            key="clear-datetime"
            initial={
              motionMode === "normal"
                ? { opacity: 0, scale: 0.85 }
                : motionMode === "reduced"
                  ? { opacity: 0 }
                  : false
            }
            animate={{ opacity: 1, scale: 1 }}
            exit={motionMode === "normal" ? { opacity: 0, scale: 0.85 } : { opacity: 0 }}
            transition={resolveToneTransition(TONE_EXIT_TRANSITION, motionMode)}
            className="tone-field-trigger-trailing pr-2 pl-0.5"
          >
            <button
              type="button"
              aria-label={isZh ? "清除日期时间" : "Clear date and time"}
              onClick={handleClear}
              className="tone-focus inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-faint)] transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
            >
              <X size={11} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    );

    const desktopContent = (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="w-[min(262px,calc(100vw-40px))] shrink-0">
          <ToneCalendar
            embedded
            value={currentDate}
            onChange={(iso) => emitValue(iso, currentTime)}
            minDate={minDate}
            maxDate={maxDate}
            isDateDisabled={isDateDisabled}
            weekStartsOn={weekStartsOn}
            showTodayButton={false}
            locale={locale}
          />
        </div>
        <div className="w-px self-stretch bg-[var(--tone-border-subtle)] max-sm:hidden" />
        <div
          className={toneCn(
            "min-w-0",
            showSeconds || use12Hour ? "w-full sm:w-[214px]" : "w-full sm:w-[186px]"
          )}
        >
          <TimePickerPanelBody
            parts={currentTime}
            showSeconds={showSeconds}
            minuteStep={minuteStep}
            secondStep={secondStep}
            use12Hour={use12Hour}
            presets={presets}
            showNowButton={showNowButton}
            touch={false}
            isZh={isZh}
            minTime={currentDate === minDate ? minTimeOnStartDate : undefined}
            maxTime={currentDate === maxDate ? maxTimeOnEndDate : undefined}
            onUpdate={(nextTime) => emitValue(currentDate, nextTime)}
            onConfirm={() => setOpen(false)}
          />
        </div>
      </div>
    );

    const handleMobileTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const next: "date" | "time" =
          e.key === "Home"
            ? "date"
            : e.key === "End"
              ? "time"
              : mobileTab === "date"
                ? "time"
                : "date";
        triggerToneHaptic("selection");
        setMobileTab(next);
        mobileTabRefs.current[next]?.focus();
      }
    };

    const mobileContent = (
      <div className="space-y-3">
        <LayoutGroup id={mobileTabPillId}>
          <div
            role="tablist"
            aria-label={isZh ? "切换日期或时间" : "Switch date or time"}
            data-tone-glass-host=""
            className="relative isolate grid grid-cols-2 gap-1 bg-transparent py-0.5"
          >
            <button
              ref={(el) => {
                mobileTabRefs.current.date = el;
              }}
              id={dateTabId}
              type="button"
              role="tab"
              tabIndex={mobileTab === "date" ? 0 : -1}
              aria-selected={mobileTab === "date"}
              aria-controls={datePanelId}
              onKeyDown={handleMobileTabKeyDown}
              onClick={() => {
                triggerToneHaptic("selection");
                setMobileTab("date");
              }}
              className={toneCn(
                "tone-focus tone-tabular relative flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--tone-radius-pill)] text-[length:var(--tone-text-sm)] transition-colors duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)]",
                mobileTab === "date"
                  ? "font-semibold text-[var(--tone-ink)]"
                  : "font-medium text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
              )}
            >
              {mobileTab === "date" && (
                <motion.span
                  layoutId="tone-dt-mobile-tab-pill"
                  aria-hidden="true"
                  transition={resolveToneTransition(TONE_SPRING_SNAPPY, motionMode)}
                  className="tone-glass-pill-active pointer-events-none absolute inset-0 rounded-[var(--tone-radius-pill)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <CalendarIcon size={13} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
                <span>{currentDate || (isZh ? "日期" : "Date")}</span>
              </span>
            </button>
            <button
              ref={(el) => {
                mobileTabRefs.current.time = el;
              }}
              id={timeTabId}
              type="button"
              role="tab"
              tabIndex={mobileTab === "time" ? 0 : -1}
              aria-selected={mobileTab === "time"}
              aria-controls={timePanelId}
              onKeyDown={handleMobileTabKeyDown}
              onClick={() => {
                triggerToneHaptic("selection");
                setMobileTab("time");
              }}
              className={toneCn(
                "tone-focus tone-tabular relative flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--tone-radius-pill)] text-[length:var(--tone-text-sm)] transition-colors duration-[var(--tone-dur-micro)] ease-[var(--tone-ease-out)]",
                mobileTab === "time"
                  ? "font-semibold text-[var(--tone-ink)]"
                  : "font-medium text-[var(--tone-ink-secondary)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
              )}
            >
              {mobileTab === "time" && (
                <motion.span
                  layoutId="tone-dt-mobile-tab-pill"
                  aria-hidden="true"
                  transition={resolveToneTransition(TONE_SPRING_SNAPPY, motionMode)}
                  className="tone-glass-pill-active pointer-events-none absolute inset-0 rounded-[var(--tone-radius-pill)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Clock size={13} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
                <span>{formatTimePickerDisplay(currentTime, showSeconds, use12Hour, isZh)}</span>
              </span>
            </button>
          </div>
        </LayoutGroup>

        <ToneTransitionPanel activeKey={mobileTab} direction={mobileTab === "time" ? 1 : -1}>
          {mobileTab === "date" ? (
            <div id={datePanelId} role="tabpanel" aria-labelledby={dateTabId}>
              <ToneCalendar
                embedded
                touch
                value={currentDate}
                onChange={(iso) => {
                  emitValue(iso, currentTime);
                  setMobileTab("time");
                }}
                minDate={minDate}
                maxDate={maxDate}
                isDateDisabled={isDateDisabled}
                weekStartsOn={weekStartsOn}
                locale={locale}
                className="mx-auto max-w-[320px]"
              />
            </div>
          ) : (
            <div id={timePanelId} role="tabpanel" aria-labelledby={timeTabId}>
              <TimePickerPanelBody
                parts={currentTime}
                showSeconds={showSeconds}
                minuteStep={minuteStep}
                secondStep={secondStep}
                use12Hour={use12Hour}
                presets={presets}
                showNowButton={false}
                touch
                isZh={isZh}
                minTime={currentDate === minDate ? minTimeOnStartDate : undefined}
                maxTime={currentDate === maxDate ? maxTimeOnEndDate : undefined}
                onUpdate={(nextTime) => emitValue(currentDate, nextTime)}
              />
            </div>
          )}
        </ToneTransitionPanel>
      </div>
    );

    return (
      <div className="min-w-0">
        {name && (
          <input
            type="hidden"
            name={name}
            value={activeValue}
            disabled={disabled}
            required={required}
          />
        )}
        <div
          data-invalid={hasError ? "true" : undefined}
          data-disabled={disabled ? "true" : undefined}
          data-state={open ? "open" : undefined}
          className={toneCn(
            "tone-field-trigger tone-field-surface rounded-[var(--tone-radius-md)]",
            size === "sm"
              ? "h-[var(--tone-control-h-sm)] min-h-[var(--tone-control-h-sm)]"
              : size === "lg"
                ? "h-[var(--tone-control-h-lg)] min-h-[var(--tone-control-h-lg)]"
                : "h-[var(--tone-control-h-md)]",
            className
          )}
        >
          {useSheet ? (
            <>
              {triggerButton}
              <ToneSheet
                open={disabled ? false : open}
                onClose={() => setOpen(false)}
                side="bottom"
                title={sheetTitle}
                locale={locale}
                footer={
                  <div className="flex w-full items-center justify-between gap-2 [&_button]:min-h-11">
                    {showNowButton ? (
                      <ToneButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const nowDate = getTodayDateIso();
                          const nowTime = getNowTimePickerParts(minuteStep, secondStep);
                          triggerToneHaptic("selection");
                          emitValue(nowDate, nowTime);
                        }}
                      >
                        {isZh ? "设为此刻" : "Set to now"}
                      </ToneButton>
                    ) : (
                      <span />
                    )}
                    <ToneButton variant="primary" size="sm" onClick={() => setOpen(false)}>
                      {isZh ? "完成" : "Done"}
                    </ToneButton>
                  </div>
                }
              >
                <div id={pickerPanelId}>{mobileContent}</div>
              </ToneSheet>
            </>
          ) : (
            <TonePopover
              open={disabled ? false : open}
              onOpenChange={(next) => {
                if (!disabled) setOpen(next);
              }}
              side="bottom"
              align="start"
              className="w-auto max-w-[calc(100vw-16px)] p-3"
              trigger={triggerButton}
            >
              <div id={pickerPanelId}>{desktopContent}</div>
            </TonePopover>
          )}
          {clearButton}
        </div>
        <ToneCollapse open={showInlineError} unmountOnExit>
          {renderedError && (
            <p
              id={inlineErrorId}
              role="alert"
              className="pt-1.5 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-danger-ink)]"
            >
              {renderedError}
            </p>
          )}
        </ToneCollapse>
      </div>
    );
  }
);

ToneDateTimePicker.displayName = "ToneDateTimePicker";

export const TimePicker = ToneTimePicker;
export type TimePreset = ToneTimePreset;
export type TimePickerProps = ToneTimePickerProps;

export const DateTimePicker = ToneDateTimePicker;
export type DateTimePickerProps = ToneDateTimePickerProps;
