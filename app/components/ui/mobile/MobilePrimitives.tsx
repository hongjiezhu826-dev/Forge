"use client";

import { LoaderCircle } from "lucide-react";
import { type ComponentPropsWithRef, type ReactNode, useId } from "react";

type NativeButtonProps = ComponentPropsWithRef<"button">;

export type MobileButtonProps = NativeButtonProps & {
  variant?: "brand" | "secondary" | "quiet" | "danger";
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
};

export function MobileButton({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  fullWidth = false,
  disabled,
  type = "button",
  className,
  children,
  ...props
}: MobileButtonProps) {
  return (
    <button
      {...props}
      aria-busy={loading || props["aria-busy"]}
      className={["m-control m-button", className].filter(Boolean).join(" ")}
      data-full-width={fullWidth || undefined}
      data-size={size}
      data-variant={variant}
      disabled={disabled || loading}
      type={type}
    >
      {(loading || icon) && (
        <span aria-hidden="true" className="m-button__icon">
          {loading ? <LoaderCircle className="m-button__spinner" size={18} /> : icon}
        </span>
      )}
      <span className="m-button__label">{children}</span>
    </button>
  );
}

export type MobileIconButtonProps = NativeButtonProps & {
  "aria-label": string;
  badgeCount?: number;
};

export function MobileIconButton({
  badgeCount = 0,
  children,
  className,
  type = "button",
  ...props
}: MobileIconButtonProps) {
  const badgeId = useId();
  const describedBy = [props["aria-describedby"], badgeCount > 0 ? badgeId : undefined].filter(Boolean).join(" ");

  return (
    <button
      {...props}
      aria-describedby={describedBy || undefined}
      className={["m-control m-icon-button", className].filter(Boolean).join(" ")}
      type={type}
    >
      <span aria-hidden="true" className="m-icon-button__glyph">{children}</span>
      {badgeCount > 0 && (
        <span className="m-control-badge" id={badgeId}>{badgeCount > 99 ? "99+" : badgeCount}</span>
      )}
    </button>
  );
}

export type MobileChipProps = NativeButtonProps & { active?: boolean };

export function MobileChip({ active = false, className, type = "button", ...props }: MobileChipProps) {
  return (
    <button
      {...props}
      aria-pressed={active}
      className={["m-control m-chip", className].filter(Boolean).join(" ")}
      type={type}
    />
  );
}

export function MobileRowButton({ className, type = "button", ...props }: NativeButtonProps) {
  return <button {...props} className={["m-control m-row-button", className].filter(Boolean).join(" ")} type={type} />;
}
