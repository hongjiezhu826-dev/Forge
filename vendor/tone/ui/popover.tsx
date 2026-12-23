"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import { X } from "lucide-react";
import * as React from "react";
import { toneCn } from "../cn";
import { TONE_ICON_STROKE } from "../icons";
import { resolveBaseUiButtonTrigger, useModalStack, useToneBasePortal } from "../portal";
import { ToneGlassSurfaceProvider, useToneLocale } from "../runtime";
import { ToneButton } from "./button";

export function TonePopoverHeader({
  className = "",
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={toneCn(
        "mb-2 flex items-center justify-between gap-2 border-b border-[var(--tone-border-subtle)] pb-2 text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink)]",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function TonePopoverBody({
  className = "",
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={toneCn("min-w-0", className)} {...rest}>
      {children}
    </div>
  );
}

export function TonePopoverFooter({
  className = "",
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={toneCn(
        "mt-2.5 flex items-center justify-end gap-2 border-t border-[var(--tone-border-subtle)] pt-2",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function TonePopover({
  trigger,
  children,
  title,
  ariaLabel,
  initialFocus,
  anchorRef,
  showClose = false,
  open: controlledOpen,
  onOpenChange,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  alignOffset = 0,
  locale: localeProp,
  className = "",
  wrapperClassName = "",
}: {
  trigger: React.ReactNode;
  children: React.ReactNode;
  title?: React.ReactNode;
  ariaLabel?: string;
  initialFocus?: React.RefObject<HTMLElement | null>;
  anchorRef?: React.RefObject<HTMLElement | null>;
  showClose?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  alignOffset?: number;
  locale?: "zh" | "en";
  className?: string;
  wrapperClassName?: string;
}) {
  const { probeRef: portalProbeRef, container: portalContainer, inlineVars: portalInlineVars, className: portalClassName, attrs: portalAttrs } = useToneBasePortal();
  const isZh = useToneLocale(localeProp) === "zh";
  const triggerSpec = resolveBaseUiButtonTrigger(trigger);
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const resolvedOpen = isControlled ? controlledOpen : uncontrolledOpen;
  const { zIndex } = useModalStack(resolvedOpen, undefined, "floating");

  return (
    <span className={toneCn("contents", wrapperClassName)}>
      <span ref={portalProbeRef} style={{ display: "none" }} aria-hidden="true" />
      <BasePopover.Root
        open={isControlled ? controlledOpen : undefined}
        onOpenChange={(next) => {
          if (!isControlled) setUncontrolledOpen(next);
          onOpenChange?.(next);
        }}
      >
        <BasePopover.Trigger render={triggerSpec.render} nativeButton={triggerSpec.nativeButton}>
          {triggerSpec.children}
        </BasePopover.Trigger>
        <BasePopover.Portal container={portalContainer}>
          <div
            data-tone-portal-layer="true"
            {...portalAttrs}
            className={portalClassName || undefined}
            style={{
              display: "contents",
              ...(portalInlineVars as React.CSSProperties),
            }}
          >
            <BasePopover.Positioner
              anchor={anchorRef}
              side={side}
              align={align}
              sideOffset={sideOffset}
              alignOffset={alignOffset}
              collisionPadding={8}
              style={{ zIndex }}
            >
              <BasePopover.Popup
                initialFocus={initialFocus}
                aria-label={title ? undefined : (ariaLabel ?? (isZh ? "浮窗内容" : "Popover"))}
                data-tone-floating-popup="true"
                data-tone-glass-host=""
                data-tone-glass-surface="true"
                style={
                  {
                    fontFamily: "var(--tone-font-sans)",
                    "--tone-parent-radius": "16px",
                    "--tone-parent-pad": "6px",
                    "--tone-radius-concentric": "10px",
                  } as React.CSSProperties
                }
                className={toneCn(
                  "tone-glass-floating tone-popup-motion relative min-w-[220px] overflow-visible rounded-[var(--tone-radius-lg)] border p-4 text-[var(--tone-ink)] outline-none focus-visible:shadow-[var(--tone-shadow-focus)]",
                  className
                )}
              >
                <div className="relative z-10">
                  <ToneGlassSurfaceProvider tier="floating">
                    {(title || showClose) && (
                      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--tone-border-subtle)] pb-2">
                        {title ? (
                          <BasePopover.Title className="truncate text-[length:var(--tone-text-caption)] font-semibold text-[var(--tone-ink)]">
                            {title}
                          </BasePopover.Title>
                        ) : (
                          <span />
                        )}
                        {showClose && (
                          <BasePopover.Close
                            aria-label={isZh ? "关闭浮窗" : "Close popover"}
                            render={
                              <ToneButton
                                variant="ghost"
                                size="icon-sm"
                                className="tone-overlay-close tone-touch-target"
                              />
                            }
                          >
                            <X size={14} strokeWidth={TONE_ICON_STROKE} absoluteStrokeWidth />
                          </BasePopover.Close>
                        )}
                      </div>
                    )}
                    {children}
                  </ToneGlassSurfaceProvider>
                </div>
              </BasePopover.Popup>
            </BasePopover.Positioner>
          </div>
        </BasePopover.Portal>
      </BasePopover.Root>
    </span>
  );
}

export const Popover = TonePopover;
export const PopoverHeader = TonePopoverHeader;
export const PopoverBody = TonePopoverBody;
export const PopoverFooter = TonePopoverFooter;
