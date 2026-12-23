import { AlertTriangle, Check, Info, OctagonAlert } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";

export type InlineNoticeTone = "neutral" | "info" | "success" | "warning" | "error";

export type InlineNoticeProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  icon?: ReactNode;
  title?: ReactNode;
  tone?: InlineNoticeTone;
};

const icons = {
  neutral: Info,
  info: Info,
  success: Check,
  warning: AlertTriangle,
  error: OctagonAlert,
} as const;

export function InlineNotice({
  children,
  className,
  icon,
  title,
  tone = "neutral",
  ...props
}: InlineNoticeProps) {
  const Icon = icons[tone];
  return (
    <div
      {...props}
      className={["ui-inline-notice", className].filter(Boolean).join(" ")}
      data-tone={tone}
      role={tone === "error" ? "alert" : "status"}
    >
      <span aria-hidden="true" className="ui-inline-notice__icon">{icon ?? <Icon size={18} strokeWidth={1.8} />}</span>
      <div className="ui-inline-notice__copy">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}
