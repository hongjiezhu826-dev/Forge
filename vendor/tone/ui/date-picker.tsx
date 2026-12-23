"use client";

import { AlertCircle, Calendar as CalendarIcon, ChevronDown, X } from "lucide-react";
import { AnimatePresence, m as motion } from "motion/react";
import * as React from "react";
import { toneCn } from "../cn";
import type { ToneLocale } from "../format";
import { TONE_ICON_STROKE } from "../icons";
import { resolveToneTransition, TONE_DURATIONS, TONE_EXIT_TRANSITION } from "../motion-tokens";
import { useToneIsMobile, useToneLocale, useToneMotionMode } from "../runtime";
import { ToneCalendar } from "./calendar";
import { useToneFieldContext, useToneFormError } from "./field";
import { TonePopover } from "./popover";
import { ToneCollapse } from "./presence";
import { ToneSheet } from "./sheet";

/**
 * Accessible date picker composing `ToneCalendar` inside `TonePopover` (desktop) or `ToneSheet` (mobile).
 */
export interface ToneDatePickerProps {
  value?: string; // YYYY-MM-DD
  defaultValue?: string;
  onChange?: (isoDate: string) => void;
  placeholder?: string;
  size?: "sm" | "md" | "lg";
  clearable?: boolean;
  minDate?: string;
  maxDate?: string;
  isDateDisabled?: (isoDate: string) => boolean;
  weekStartsOn?: 0 | 1;
  locale?: ToneLocale;
  mobileSheet?: boolean;
  mobileTitle?: string;
  forceMobileSheet?: boolean;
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
  popoverClassName?: string;
}

export const ToneDatePicker = React.forwardRef<HTMLButtonElement, ToneDatePickerProps>(
  function ToneDatePicker(
    {
      value: controlledValue,
      defaultValue = "",
      onChange,
      placeholder,
      size = "md",
      clearable = false,
      minDate,
      maxDate,
      isDateDisabled,
      weekStartsOn,
      locale: localeProp,
      mobileSheet = true,
      mobileTitle,
      forceMobileSheet = false,
      id: idProp,
      name,
      disabled: disabledProp,
      required: requiredProp,
      error,
      "aria-invalid": ariaInvalidProp,
      "aria-describedby": ariaDescribedbyProp,
      "aria-labelledby": ariaLabelledbyProp,
      "aria-required": ariaRequiredProp,
      className = "",
      popoverClassName = "",
    },
    forwardedRef
  ) {
    const locale = useToneLocale(localeProp);
    const isZh = locale === "zh";
    const fieldCtx = useToneFieldContext();
    const resolvedName = name ?? fieldCtx?.name;
    const formError = useToneFormError(resolvedName);
    const effectiveId = idProp ?? fieldCtx?.controlId;
    const effectiveDisabled = Boolean(disabledProp ?? fieldCtx?.disabled);
    const effectiveRequired = Boolean(requiredProp ?? fieldCtx?.required);
    const inheritedError = fieldCtx ? null : formError;
    const errorId = React.useId();
    const motionMode = useToneMotionMode();
    const isMobile = useToneIsMobile();
    const useSheet = forceMobileSheet || (isMobile && mobileSheet);
    const sheetTitle = mobileTitle ?? placeholder ?? (isZh ? "选择日期" : "Select date");
    const isAriaInvalid = ariaInvalidProp === true || ariaInvalidProp === "true";
    const hasError =
      Boolean(error) || isAriaInvalid || Boolean(fieldCtx?.invalid) || Boolean(inheritedError);
    const errorMessage =
      typeof error === "string" && error.length > 0
        ? error
        : error === false
          ? null
          : inheritedError;
    const showInlineError = Boolean(errorMessage && !fieldCtx?.errorMessage);
    const [lastError, setLastError] = React.useState(errorMessage);
    if (showInlineError && errorMessage !== lastError) setLastError(errorMessage);
    const renderedError = showInlineError ? errorMessage : lastError;
    const describedBy =
      [
        ariaDescribedbyProp,
        fieldCtx?.descriptionId,
        fieldCtx?.errorId,
        errorMessage ? errorId : undefined,
      ]
        .filter(Boolean)
        .join(" ") || undefined;

    const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
    const isControlled = controlledValue !== undefined;
    const activeValue = isControlled ? controlledValue : uncontrolledValue;

    const [open, setOpen] = React.useState(false);
    const closeTimerRef = React.useRef<number | null>(null);

    React.useEffect(() => {
      return () => {
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      };
    }, []);

    const handleSelect = (iso: string) => {
      if (!isControlled) setUncontrolledValue(iso);
      onChange?.(iso);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
      if (motionMode !== "normal") {
        setOpen(false);
      } else {
        closeTimerRef.current = window.setTimeout(
          () => setOpen(false),
          Math.round(TONE_DURATIONS.instant * 1000)
        );
      }
    };

    const handleClear = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (effectiveDisabled) return;
      if (!isControlled) setUncontrolledValue("");
      onChange?.("");
    };

    const displayLabel = activeValue || placeholder || (isZh ? "选择日期" : "Select date");
    const showClear = Boolean(clearable && activeValue && !effectiveDisabled);
    const resolvedLabelledBy = ariaLabelledbyProp ?? fieldCtx?.labelId;

    const pickerPanelId = React.useId();
    const triggerButton = (
      <button
        role="combobox"
        aria-controls={open ? pickerPanelId : undefined}
        data-state={open ? "open" : "closed"}
        ref={forwardedRef}
        id={effectiveId}
        type="button"
        disabled={effectiveDisabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-invalid={hasError ? true : ariaInvalidProp}
        aria-describedby={describedBy}
        aria-labelledby={resolvedLabelledBy}
        aria-required={effectiveRequired || ariaRequiredProp || undefined}
        onClick={
          useSheet
            ? () => {
                if (!effectiveDisabled) setOpen((v) => !v);
              }
            : undefined
        }
        className={toneCn(
          "tone-input-focus flex h-full min-w-0 flex-1 items-center justify-between gap-2 rounded-[inherit] pl-3.5 pr-3 text-left font-normal outline-none select-none",
          effectiveDisabled ? "cursor-not-allowed" : "cursor-pointer"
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
              activeValue ? "text-[var(--tone-ink)]" : "text-[var(--tone-ink-faint)]"
            )}
          >
            {displayLabel}
          </span>
        </span>
        <ChevronDown
          size={13}
          strokeWidth={TONE_ICON_STROKE}
          absoluteStrokeWidth
          className={`shrink-0 text-[var(--tone-ink-muted)] transition-transform duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)] ${open ? "rotate-180" : ""}`}
        />
      </button>
    );

    const clearButton = (
      <AnimatePresence initial={false}>
        {showClear && (
          <motion.div
            key="clear-date"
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
              aria-label={isZh ? "清除日期" : "Clear date"}
              onClick={handleClear}
              className="tone-focus inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--tone-radius-sm)] text-[var(--tone-ink-faint)] transition-colors duration-[var(--tone-dur-instant)] ease-[var(--tone-ease-out)] hover:bg-[var(--tone-bg-hover)] hover:text-[var(--tone-ink)]"
            >
              <X size={12} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    );

    const calendarBody = (
      <ToneCalendar
        embedded
        touch={useSheet}
        value={activeValue}
        onChange={handleSelect}
        minDate={minDate}
        maxDate={maxDate}
        isDateDisabled={isDateDisabled}
        weekStartsOn={weekStartsOn}
        locale={locale}
        className={useSheet ? "mx-auto max-w-[320px]" : ""}
      />
    );

    return (
      <div className="w-full min-w-0">
        {resolvedName && (
          <input
            type="hidden"
            name={resolvedName}
            value={activeValue}
            disabled={effectiveDisabled}
            required={effectiveRequired}
          />
        )}
        <div
          data-invalid={hasError ? "true" : undefined}
          data-disabled={effectiveDisabled ? "true" : undefined}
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
                open={effectiveDisabled ? false : open}
                onClose={() => setOpen(false)}
                side="bottom"
                title={sheetTitle}
                locale={locale}
              >
                <div id={pickerPanelId}>{calendarBody}</div>
              </ToneSheet>
            </>
          ) : (
            <TonePopover
              open={effectiveDisabled ? false : open}
              onOpenChange={(next) => {
                if (!effectiveDisabled) setOpen(next);
              }}
              ariaLabel={sheetTitle}
              side="bottom"
              align="start"
              className={toneCn("w-[min(288px,calc(100vw-16px))] p-3", popoverClassName)}
              trigger={triggerButton}
            >
              <div id={pickerPanelId}>{calendarBody}</div>
            </TonePopover>
          )}
          {clearButton}
        </div>
        <ToneCollapse open={showInlineError} unmountOnExit>
          {renderedError && (
            <p
              id={errorId}
              role="alert"
              className="flex items-center gap-1.5 pt-1 text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-danger-ink)]"
            >
              <AlertCircle size={12} strokeWidth={1.5} absoluteStrokeWidth className="shrink-0" />
              <span>{renderedError}</span>
            </p>
          )}
        </ToneCollapse>
      </div>
    );
  }
);

export const DatePicker = ToneDatePicker;
export type DatePickerProps = ToneDatePickerProps;
