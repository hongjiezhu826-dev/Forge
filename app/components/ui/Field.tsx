"use client";

import {
  Children,
  cloneElement,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  type ReactElement,
  type ReactNode,
  useId,
} from "react";
import { ToneField, ToneFieldLabel } from "../../../vendor/tone/ui/field";
import { ToneInput } from "../../../vendor/tone/ui/input";
import { ToneTextarea } from "../../../vendor/tone/ui/textarea";

type FieldControlProps = {
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "false" | "true";
  "aria-labelledby"?: string;
  className?: string;
  id?: string;
  required?: boolean;
};

export type FieldProps = {
  children: ReactElement<FieldControlProps>;
  className?: string;
  error?: ReactNode;
  helper?: ReactNode;
  label: ReactNode;
  required?: boolean;
};

function joinTokens(...values: Array<string | undefined>) {
  return values.filter(Boolean).join(" ");
}

function renderControl(control: ReactElement<FieldControlProps>) {
  if (control.type === "textarea") {
    return <ToneTextarea key={control.key} {...(control.props as TextareaHTMLAttributes<HTMLTextAreaElement>)} />;
  }
  if (control.type === "input") {
    const { type, size, ...props } = control.props as InputHTMLAttributes<HTMLInputElement>;
    if (!type || ["text", "tel", "url", "email", "password", "search", "number"].includes(type)) {
      return <ToneInput key={control.key} {...props} type={type} htmlSize={size} />;
    }
  }
  return control;
}

export function Field({
  children,
  className,
  error,
  helper,
  label,
  required = false,
}: FieldProps) {
  const reactId = useId();
  // Resolve React 19 server slots before inspecting or cloning the control.
  const controls = Children.toArray(children);
  const child = Children.only(controls.length === 1 ? controls[0] : controls) as ReactElement<FieldControlProps>;
  const controlId = child.props.id ?? `ui-field-${reactId}`;
  const helperId = helper ? `${controlId}-helper` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const labelId = `${controlId}-label`;
  const describedBy = joinTokens(child.props["aria-describedby"], helperId, errorId) || undefined;
  const control = cloneElement(child, {
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : child.props["aria-invalid"],
    "aria-labelledby": child.props["aria-labelledby"] ?? labelId,
    className: joinTokens("ui-field__control", child.props.className),
    id: controlId,
    required: child.props.required ?? required,
  });

  return (
    <ToneField className={joinTokens("ui-field", className)} controlId={controlId} invalid={Boolean(error)}>
      <ToneFieldLabel className="ui-field__label" htmlFor={controlId} required={control.props.required}>
        <span id={labelId}>{label}</span>
      </ToneFieldLabel>
      {renderControl(control)}
      {helper && <div className="ui-field__helper" id={helperId}>{helper}</div>}
      {error && <div className="ui-field__error" id={errorId} role="alert">{error}</div>}
    </ToneField>
  );
}
