import { ToneBadge } from "../../../vendor/tone/ui/badge";
import type { HTMLAttributes } from "react";

export type StatusTagProps = HTMLAttributes<HTMLSpanElement> & {
  status?: "neutral" | "draft" | "info" | "success" | "warning" | "danger";
};

export function StatusTag({ children, className, status = "neutral", ...props }: StatusTagProps) {
  return (
    <ToneBadge
      {...props}
      tone={status === "danger" ? "destructive" : status === "draft" ? "neutral" : status}
      className={["ui-status-tag", className].filter(Boolean).join(" ")}
      data-status={status}
    >
      {children}
    </ToneBadge>
  );
}
