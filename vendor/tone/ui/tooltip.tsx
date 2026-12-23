"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import * as React from "react";
import { useModalStack, useToneBasePortal } from "../portal";
import { ToneGlassSurfaceProvider } from "../runtime";
import { ToneKbd } from "./kbd";

export function ToneTooltipProvider({
  delay = 280,
  closeDelay = 80,
  timeout = 400,
  children,
}: {
  delay?: number;
  closeDelay?: number;
  timeout?: number;
  children: React.ReactNode;
}) {
  return (
    <BaseTooltip.Provider delay={delay} closeDelay={closeDelay} timeout={timeout}>
      {children}
    </BaseTooltip.Provider>
  );
}

export function ToneTooltip({
  content,
  shortcut,
  side = "top",
  align = "center",
  delay,
  closeDelay,
  disabled = false,
  children,
}: {
  content: React.ReactNode;
  shortcut?: string;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  delay?: number;
  closeDelay?: number;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const triggerRef = React.useRef<HTMLElement>(null);
  const attachTrigger = React.useCallback((node: HTMLElement | null) => { triggerRef.current = node; }, []);
  const { container, attrs, inlineVars, className } = useToneBasePortal(triggerRef);
  const triggerEl = React.isValidElement<{ "aria-describedby"?: string }>(children) ? children : null;
  const tooltipId = React.useId();
  const [open, setOpen] = React.useState(false);
  const isSuppressed = disabled || content === null || content === undefined || content === "";
  const effectiveOpen = isSuppressed ? false : open;
  const description = [triggerEl?.props["aria-describedby"], effectiveOpen && tooltipId].filter(Boolean).join(" ") || undefined;
  const { zIndex: stackZ } = useModalStack(effectiveOpen, () => setOpen(false), "floating");

  return (
    <BaseTooltip.Root
      disabled={isSuppressed}
      open={effectiveOpen}
      onOpenChange={(next) => setOpen(isSuppressed ? false : next)}
    >
      {triggerEl ? (
        <BaseTooltip.Trigger ref={attachTrigger} aria-describedby={description} delay={delay} closeDelay={closeDelay} render={triggerEl} />
      ) : (
        <BaseTooltip.Trigger
          ref={attachTrigger}
          aria-describedby={description}
          delay={delay}
          closeDelay={closeDelay}
          render={<span className="inline-flex" />}
        >
          {children}
        </BaseTooltip.Trigger>
      )}
      {!isSuppressed && (
        <BaseTooltip.Portal container={container}>
          <div
            data-tone-portal-layer="true"
            {...attrs}
            className={className || undefined}
            style={{
              display: "contents",
              ...(inlineVars as React.CSSProperties),
            }}
          >
            <BaseTooltip.Positioner
              side={side}
              align={align}
              sideOffset={6}
              collisionPadding={8}
              style={{ zIndex: Math.max(stackZ, 80) }}
            >
              <BaseTooltip.Popup
                id={tooltipId}
                role="tooltip"
                data-tone-floating-popup="true"
                data-tone-glass-host=""
                data-tone-glass-surface="true"
                style={{ fontFamily: "var(--tone-font-sans)" }}
                className="tone-glass-floating tone-popup-motion inline-flex w-max max-w-[min(280px,calc(100vw-24px))] items-center gap-1.5 rounded-[var(--tone-radius-md)] border px-2.5 py-1 text-[length:var(--tone-text-sm)] leading-snug font-medium text-[var(--tone-ink)] outline-none focus-visible:shadow-[var(--tone-shadow-focus)]"
              >
                <ToneGlassSurfaceProvider tier="floating">
                  <span className="min-w-0 break-words">{content}</span>
                  {shortcut && <ToneKbd className="shrink-0">{shortcut}</ToneKbd>}
                </ToneGlassSurfaceProvider>
              </BaseTooltip.Popup>
            </BaseTooltip.Positioner>
          </div>
        </BaseTooltip.Portal>
      )}
    </BaseTooltip.Root>
  );
}

export const TooltipProvider = ToneTooltipProvider;
export const Tooltip = ToneTooltip;
