"use client";

import { type ReactNode, useId } from "react";
import { ToneCheckbox } from "../../../vendor/tone/ui/checkbox";
import { ToneSwitch, type ToneSwitchProps } from "../../../vendor/tone/ui/switch";

export { ToneRadioGroup as RadioGroup } from "../../../vendor/tone/ui/radio-group";

type SelectionProps = Omit<ToneSwitchProps, "label" | "description"> & {
  helper?: ReactNode;
  label: ReactNode;
};

function SelectionControl({
  kind, label, helper, className, id,
  "aria-describedby": ariaDescribedBy,
  "aria-labelledby": ariaLabelledBy,
  ...props
}: SelectionProps & { kind: "checkbox" | "switch" }) {
  const autoId = useId();
  const controlId = id ?? autoId;
  const helperId = helper ? controlId + "-helper" : undefined;
  const labelId = controlId + "-label";
  const Control = kind === "checkbox" ? ToneCheckbox : ToneSwitch;
  return (
    <label
      className={["ui-selection", "ui-selection--" + kind, "tone-control-row", className].filter(Boolean).join(" ")}
      htmlFor={controlId}
      data-multiline={helper ? "true" : undefined}
      data-disabled={props.disabled ? "true" : undefined}
    >
      <span className="tone-control-row-leading inline-flex shrink-0">
        <Control
          {...props}
          id={controlId}
          aria-describedby={[ariaDescribedBy, helperId].filter(Boolean).join(" ") || undefined}
          aria-labelledby={[ariaLabelledBy, labelId].filter(Boolean).join(" ")}
        />
      </span>
      <span className="tone-control-row-body ui-selection__copy">
        <span className="ui-selection__label" id={labelId}>{label}</span>
        {helper && <span className="ui-selection__helper" id={helperId}>{helper}</span>}
      </span>
    </label>
  );
}

export function Checkbox(props: SelectionProps) {
  return <SelectionControl {...props} kind="checkbox" />;
}

export function Switch(props: SelectionProps) {
  return <SelectionControl {...props} kind="switch" />;
}
