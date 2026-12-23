"use client";

import { ToneButton, type ToneButtonSize, type ToneButtonVariant } from "../../../vendor/tone/ui/button";
import { ToneTooltip } from "../../../vendor/tone/ui/tooltip";
import Link from "./MotionLink";
import { forwardRef } from "react";
import type {
  ButtonHTMLAttributes,
  ComponentPropsWithoutRef,
  MouseEvent,
  ReactNode,
} from "react";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
export type ButtonSize = "small" | "medium" | "large";
export type ButtonStatus = "idle" | "success" | "error";

type ButtonVisualProps = {
  actionId?: string;
  icon?: ReactNode;
  loading?: boolean;
  size?: ButtonSize;
  status?: ButtonStatus;
  variant?: ButtonVariant;
  pressMotion?: boolean;
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonVisualProps & { iconOnly?: boolean };

function controlClassName(kind: string, className?: string) {
  return [kind, className].filter(Boolean).join(" ");
}

const variants = { primary: "primary", secondary: "secondary", quiet: "ghost", danger: "destructive" } satisfies Record<ButtonVariant, ToneButtonVariant>;
const sizes = { small: "sm", medium: "md", large: "lg" } satisfies Record<ButtonSize, ToneButtonSize>;
const iconSizes = { small: "icon-sm", medium: "icon", large: "icon-lg" } satisfies Record<ButtonSize, ToneButtonSize>;

function ButtonContent({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return <>
    {icon && <span aria-hidden="true" className="ui-button__icon">{icon}</span>}
    <span className="ui-button__label">{children}</span>
  </>;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  actionId,
  children,
  className,
  disabled = false,
  icon,
  iconOnly = false,
  loading = false,
  size = "medium",
  status = "idle",
  type = "button",
  variant = "secondary",
  pressMotion = false,
  ...props
}: ButtonProps, ref) {
  return (
    <ToneButton
      {...props}
      variant={variants[variant]}
      size={iconOnly ? iconSizes[size] : sizes[size]}
      loading={loading}
      className={controlClassName("ui-button", className)}
      data-action-id={actionId}
      data-loading={String(loading)}
      data-size={size}
      data-status={status}
      data-variant={variant}
      data-press-motion={pressMotion ? "true" : undefined}
      disabled={disabled}
      ref={ref}
      type={type}
    >
      <ButtonContent icon={icon}>{children}</ButtonContent>
    </ToneButton>
  );
});

export type ButtonLinkProps = Omit<ComponentPropsWithoutRef<typeof Link>, "className"> &
  ButtonVisualProps & {
    className?: string;
    disabled?: boolean;
  };

export function ButtonLink({
  actionId,
  children,
  className,
  disabled = false,
  icon,
  loading = false,
  onClick,
  size = "medium",
  status = "idle",
  tabIndex,
  style,
  variant = "secondary",
  pressMotion = false,
  ...props
}: ButtonLinkProps) {
  const unavailable = disabled || loading;
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (unavailable) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <ToneButton
      className={controlClassName("ui-button", className)}
      disabled={disabled}
      loading={loading}
      variant={variants[variant]}
      size={sizes[size]}
      style={style}
      render={(host) => (
        <Link
          {...host}
          {...props}
          data-action-id={actionId}
          data-loading={String(loading)}
          data-size={size}
          data-status={status}
          data-variant={variant}
          data-press-motion={pressMotion ? "true" : undefined}
          onClick={handleClick}
          tabIndex={unavailable ? -1 : tabIndex}
        />
      )}
    >
      <ButtonContent icon={icon}>{children}</ButtonContent>
    </ToneButton>
  );
}

export type IconButtonProps = Omit<ButtonProps, "aria-label" | "children"> & {
  children: ReactNode;
  label: string;
  tone?: "default" | "danger";
  tooltip?: string | false;
};

export function IconButton({
  children,
  className,
  label,
  title,
  tone = "default",
  tooltip = title ?? label,
  variant = "quiet",
  ...props
}: IconButtonProps) {
  return (
    <ToneTooltip content={tooltip} disabled={!tooltip || props.disabled || props.loading}>
      <Button
        {...props}
        aria-label={label}
        iconOnly
        className={controlClassName("ui-icon-button", className)}
        data-tone={tone}
        title={tooltip ? undefined : title}
        variant={variant}
      >
        <span aria-hidden="true" className="ui-icon-button__glyph">{children}</span>
      </Button>
    </ToneTooltip>
  );
}
