"use client";

import { ToneCombobox } from "../../../vendor/tone/ui/combobox";
import { choiceItem, type ChoiceOption } from "./ChoiceSelect";

export type ChoiceMultiSelectProps = {
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
  maxCount?: number;
  options: ChoiceOption[];
  placeholder?: string;
  values: string[];
  onValuesChange: (values: string[]) => void;
};

export function ChoiceMultiSelect({
  ariaLabel,
  className = "",
  compact = false,
  disabled = false,
  maxCount,
  options,
  placeholder = "请选择多项",
  values,
  onValuesChange,
}: ChoiceMultiSelectProps) {
  const full = maxCount !== undefined && values.length >= maxCount;
  const items = options.map(option => ({
    ...choiceItem(option),
    disabled: option.disabled || (full && !values.includes(option.value)),
  }));
  return (
    <ToneCombobox
      className={["ui-choice", "ui-choice-multi", className].filter(Boolean).join(" ")}
      multiple
      options={items}
      value={values}
      onChange={next => onValuesChange(next as string[])}
      disabled={disabled}
      placeholder={placeholder}
      label={ariaLabel}
      emptyLabel="没有匹配的选项"
      size={compact ? "sm" : "md"}
    />
  );
}
