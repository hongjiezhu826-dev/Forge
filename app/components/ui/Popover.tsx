"use client";

import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { TonePopover } from "../../../vendor/tone/ui/popover";

export type PopoverDismissReason = "escape" | "outside";

export function usePopoverLifecycle({
  initialFocusRef,
  onDismiss,
  open,
  surfaceRef,
  triggerRef,
}: {
  initialFocusRef?: RefObject<HTMLElement | null>;
  onDismiss: (reason: PopoverDismissReason) => void;
  open: boolean;
  surfaceRef: RefObject<HTMLElement | null>;
  triggerRef: RefObject<HTMLElement | null>;
}) {
  useLayoutEffect(() => {
    if (!open) return;
    const initial = initialFocusRef?.current;
    if (initial?.isConnected && surfaceRef.current?.contains(initial)) initial.focus();
  }, [initialFocusRef, open, surfaceRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (surfaceRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      onDismiss("outside");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onDismiss("escape");
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onDismiss, open, surfaceRef, triggerRef]);
}

export type PopoverProps = {
  actionId?: string;
  align?: "start" | "end";
  side?: "bottom" | "top";
  children: ReactNode;
  className?: string;
  surfaceClassName?: string;
  anchorRef?: RefObject<HTMLElement | null>;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  defaultOpen?: boolean;
  disabled?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  label: string;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  triggerContent: ReactNode;
};

export function Popover({
  actionId,
  align = "start",
  side = "bottom",
  children,
  className,
  surfaceClassName,
  anchorRef,
  triggerRef,
  defaultOpen = false,
  disabled = false,
  initialFocusRef,
  label,
  onOpenChange,
  open,
  triggerContent,
}: PopoverProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = open !== undefined;
  const isOpen = open ?? internalOpen;
  const setOpen = useCallback((next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  }, [isControlled, onOpenChange]);

  return (
    <div className={["ui-popover-anchor", className].filter(Boolean).join(" ")} data-state={isOpen ? "open" : "closed"}>
      <TonePopover
        trigger={
          <button ref={triggerRef} type="button" className="ui-popover-trigger" data-action-id={actionId} disabled={disabled}>
            {triggerContent}
          </button>
        }
        align={align}
        anchorRef={anchorRef}
        ariaLabel={label}
        className={["ui-popover-panel", surfaceClassName].filter(Boolean).join(" ")}
        initialFocus={initialFocusRef}
        onOpenChange={setOpen}
        open={isOpen}
        side={side}
        sideOffset={8}
      >
        {children}
      </TonePopover>
    </div>
  );
}
