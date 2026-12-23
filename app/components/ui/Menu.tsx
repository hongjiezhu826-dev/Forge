"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ToneButton } from "../../../vendor/tone/ui/button";
import { ToneDropdownAction, ToneDropdownMenu } from "../../../vendor/tone/ui/dropdown-menu";

let closeActive: (() => void) | null = null;

type MenuAlignment = "start" | "end";

type MenuContextValue = {
  mobile: boolean;
  select: (onSelect: () => void) => void;
};

const MenuContext = createContext<MenuContextValue | null>(null);

export type MenuProps = {
  actionId?: string;
  align?: MenuAlignment;
  children: ReactNode;
  className?: string;
  label: string;
  mobileTitle?: string;
  disabled?: boolean;
  triggerContent?: ReactNode;
  side?: "top" | "bottom";
  portal?: boolean;
  surfaceClassName?: string;
};

export type MenuItemProps = {
  actionId?: string;
  children: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
  tone?: "default" | "danger";
};

export function Menu({
  actionId,
  align = "end",
  children,
  className,
  label,
  mobileTitle = label,
  disabled,
  triggerContent,
  side = "bottom",
  portal = false,
  surfaceClassName,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [motion, setMotion] = useState<"none" | "transition">("none");
  const trigger = useRef<HTMLButtonElement>(null);
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  const surfaceId = useId();

  const close = useCallback(() => setOpen(false), []);
  useEffect(() => () => {
    if (closeActive === close) closeActive = null;
  }, [close]);

  useEffect(() => {
    if (!open || !portal || !surface) return;
    const dismissOnMove = (event: Event) => {
      if (event.target instanceof Node && surface.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("scroll", dismissOnMove, true);
    window.addEventListener("resize", dismissOnMove);
    return () => {
      document.removeEventListener("scroll", dismissOnMove, true);
      window.removeEventListener("resize", dismissOnMove);
    };
  }, [open, portal, surface]);

  const select = useCallback((onSelect: () => void) => {
    // A following dialog must capture the original button, not a disappearing menu item.
    flushSync(() => setOpen(false));
    trigger.current?.focus({ preventScroll: true });
    onSelect();
  }, []);

  return (
    <ToneDropdownMenu
      className={["ui-menu ui-popover-anchor", className].filter(Boolean).join(" ")}
      trigger={
        <ToneButton
          aria-label={label}
          disabled={disabled}
          aria-controls={surfaceId}
          className="ui-menu-trigger"
          data-action-id={actionId}
          onPointerDown={() => setMotion("transition")}
          onKeyDown={() => setMotion("none")}
          ref={trigger}
          variant="secondary"
        >
          {triggerContent ?? label}
        </ToneButton>
      }
      mobileTitle={mobileTitle}
      align={align}
      side={side}
      open={open}
      onOpenChange={(next, reason) => {
        if (next) {
          if (closeActive !== close) closeActive?.();
          closeActive = close;
        } else if (closeActive === close) closeActive = null;
        setOpen(next);
        if (reason === "escape-key") trigger.current?.focus({ preventScroll: true });
      }}
      popupId={surfaceId}
      popupRef={setSurface}
      onPopupFocus={event => {
        if (event.target !== event.currentTarget) return;
        const first = event.currentTarget.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
        (first ?? trigger.current)?.focus({ preventScroll: true });
      }}
      popupClassName={["ui-menu-surface", surfaceClassName].filter(Boolean).join(" ")}
      motion={motion}
      renderActions={mobile => <MenuContext.Provider value={{ select, mobile }}>{children}</MenuContext.Provider>}
    />
  );
}

export function MenuItem({ actionId, children, disabled = false, onSelect, tone = "default" }: MenuItemProps) {
  const context = useContext(MenuContext);
  if (!context) throw new Error("MenuItem must be rendered inside Menu");
  return (
    <ToneDropdownAction
      actionId={actionId}
      mobile={context.mobile}
      className="ui-menu-item"
      item={{ disabled, label: children, destructive: tone === "danger", onSelect: () => context.select(onSelect) }}
    />
  );
}
