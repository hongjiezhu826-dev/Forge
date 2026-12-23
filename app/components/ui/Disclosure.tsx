"use client";

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useSiteMotion } from "./Motion";

export type DisclosureProps = {
  actionId?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  defaultExpanded?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  focusOnMount?: boolean;
  label: ReactNode;
  marker?: ReactNode;
  motion?: "smooth";
  onExpandedChange?: (expanded: boolean) => void;
  regionId?: string;
};

export function Disclosure({
  actionId,
  actions,
  children,
  className,
  defaultExpanded = false,
  disabled = false,
  expanded,
  focusOnMount = false,
  label,
  // An arrow, never a plus/X: cross marks read as "delete" on these panels.
  marker = <ChevronDown aria-hidden="true" size={16} strokeWidth={1.8} />,
  motion = "smooth",
  onExpandedChange,
  regionId,
}: DisclosureProps) {
  const generatedId = useId();
  const siteMotion = useSiteMotion();
  const [inputMotion, setInputMotion] = useState<"none" | "transition">("none");
  const smooth = motion === "smooth" && siteMotion.enabled;
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const isControlled = expanded !== undefined;
  const isExpanded = expanded ?? internalExpanded;
  const contentId = regionId ?? `disclosure-region-${generatedId}`;
  const triggerId = `disclosure-trigger-${generatedId}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const focusHandled = useRef(false);

  useEffect(() => {
    if (focusHandled.current) return;
    focusHandled.current = true;
    const trigger = triggerRef.current;
    if (!focusOnMount || !isExpanded || !trigger || trigger.disabled || trigger.closest('[hidden], [inert]')) return;
    trigger.focus({ preventScroll: true });
    trigger.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [focusOnMount, isExpanded]);

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    setInputMotion(event.detail > 0 && !siteMotion.reducedMotion ? "transition" : "none");
    const next = !isExpanded;
    if (!isControlled) setInternalExpanded(next);
    onExpandedChange?.(next);
  };

  const trigger = (
    <button
        ref={triggerRef}
        aria-controls={contentId}
        aria-expanded={isExpanded}
        className="ui-disclosure__trigger"
        data-action-id={actionId}
        disabled={disabled}
        id={triggerId}
        onClick={toggle}
        type="button"
      >
        <span>{label}</span>
        <span aria-hidden="true" className="ui-disclosure__mark">{marker}</span>
      </button>
  );

  return (
    <section className={["ui-disclosure", className].filter(Boolean).join(" ")} data-expanded={String(isExpanded)} data-site-motion={smooth ? "smooth" : undefined} data-motion={smooth ? inputMotion : undefined}>
      {actions ? <div className="ui-disclosure__heading">{trigger}<div className="ui-disclosure__actions">{actions}</div></div> : trigger}

      <div
        aria-labelledby={triggerId}
        className="ui-disclosure__region"
        hidden={!isExpanded}
        id={contentId}
        role="region"
      >
        {children}
      </div>
    </section>
  );
}
