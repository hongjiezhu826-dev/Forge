"use client";

import { type AriaAttributes, type Ref } from "react";
import { ToneSelect } from "../../../vendor/tone/ui/select";
import { ToneCombobox } from "../../../vendor/tone/ui/combobox";
import "./choice-select.css";

export type ChoiceOption = { value: string; label: string; detail?: string; group?: string; disabled?: boolean };
export type ChoiceSelectProps = Pick<AriaAttributes, "aria-label" | "aria-labelledby" | "aria-describedby" | "aria-invalid"> & {
  className?: string;
  compact?: boolean;
  defaultValue?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  options: ChoiceOption[];
  placeholder?: string;
  required?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  title?: string;
  triggerRef?: Ref<HTMLButtonElement>;
  value?: string;
  onValueChange?: (value: string) => void;
};

export function choiceItem({ value, label, detail, group, disabled }: ChoiceOption) {
  return { value, label, description: detail, group, disabled };
}

export function ChoiceSelect({
  className,
  compact,
  disabled,
  options,
  placeholder = "请选择",
  searchable,
  searchPlaceholder = "搜索选项",
  triggerRef,
  onValueChange,
  ...props
}: ChoiceSelectProps) {
  const shared = {
    ...props,
    placeholder,
    ref: triggerRef,
    options: options.map(choiceItem),
    className: ["ui-choice", className].filter(Boolean).join(" "),
    size: compact ? "sm" as const : "md" as const,
    disabled: disabled || !options.length,
    mobileTitle: props["aria-label"] ?? placeholder,
  };
  return searchable ? (
    <ToneCombobox
      {...shared}
      label={props["aria-label"]}
      searchPlaceholder={searchPlaceholder}
      emptyLabel="没有匹配的选项"
      onChange={value => onValueChange?.(value as string)}
      matchWidth
    />
  ) : <ToneSelect {...shared} onValueChange={onValueChange} />;
}
