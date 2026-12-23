"use client";

import { useEffect, useId, useRef, useState, type ComponentPropsWithRef } from "react";
import { ToneDatePicker } from "../../../vendor/tone/ui/date-picker";
import { ToneDateTimePicker } from "../../../vendor/tone/ui/time-picker";
import "./date-input.css";

type DateInputProps = Omit<ComponentPropsWithRef<"input">, "type" | "onChange"> & {
  type?: "date" | "datetime-local";
  onValueChange?: (value: string) => void;
};

/** Keep browser date editing and validation on the original form control.
 * The picker edits the same local calendar value without UTC conversion. */
export function DateInput({
  type = "date", value, defaultValue, onValueChange, disabled, readOnly,
  min, max, step, required, className, ...input
}: DateInputProps) {
  const root = useRef<HTMLDivElement>(null);
  const pickerId = useId();
  const [localValue, setLocalValue] = useState(String(defaultValue ?? ""));
  const current = value === undefined ? localValue : String(value);
  const controlled = value !== undefined;
  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form || controlled) return;
    const reset = () => setLocalValue(String(defaultValue ?? ""));
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [controlled, defaultValue]);

  function update(next: string) {
    if (!controlled) setLocalValue(next);
    onValueChange?.(next);
  }

  const [minDate, minTime] = String(min ?? "").split("T");
  const [maxDate, maxTime] = String(max ?? "").split("T");
  const common = {
    id: pickerId,
    disabled: disabled || readOnly,
    required,
    clearable: true,
    minDate: minDate || undefined,
    maxDate: maxDate || undefined,
    value: current,
    onChange: update,
    "aria-invalid": input["aria-invalid"],
    "aria-describedby": input["aria-describedby"],
  };
  return (
    <div className="ui-date-input" ref={root}>
      <input
        {...input}
        type={type}
        disabled={disabled}
        readOnly={readOnly}
        min={min}
        max={max}
        step={step}
        required={required}
        className={["ui-date-native", "tone-field-surface", className].filter(Boolean).join(" ")}
        value={current}
        onChange={event => update(event.currentTarget.value)}
      />
      {type === "date" ? (
        <ToneDatePicker {...common} />
      ) : (
        <ToneDateTimePicker
          {...common}
          minuteStep={Number(step) === 3600 ? 60 : 1}
          showSeconds={Number(step) === 1 || (step === "any" && current.length > 16)}
          minTimeOnStartDate={minTime}
          maxTimeOnEndDate={maxTime}
          showNowButton={!min && !max}
        />
      )}
    </div>
  );
}
