"use client";

import { ToneSpinner } from "../../../vendor/tone/ui/spinner";
import type { ButtonHTMLAttributes } from "react";

export type CardButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  actionId?: string;
  loading?: boolean;
  status?: "idle" | "success" | "error";
};

export function CardButton({
  actionId,
  children,
  className,
  disabled = false,
  loading = false,
  status = "idle",
  type = "button",
  ...props
}: CardButtonProps) {
  return (
    <button
      {...props}
      aria-busy={loading || undefined}
      className={["ui-card-button", className].filter(Boolean).join(" ")}
      data-action-id={actionId}
      data-interactive="true"
      data-loading={String(loading)}
      data-status={status}
      disabled={disabled || loading}
      type={type}
    >
      {loading && <ToneSpinner aria-hidden="true" role="presentation" />}
      <span className="ui-card-button__content">{children}</span>
    </button>
  );
}
