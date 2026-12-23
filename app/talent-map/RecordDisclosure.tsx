"use client";

import { useState, type KeyboardEvent } from "react";
import { Disclosure, type DisclosureProps } from "../components/ui/Disclosure";

type RecordDisclosureProps = Pick<DisclosureProps,
  "children" | "className" | "defaultExpanded" | "expanded" | "focusOnMount" | "label" | "onExpandedChange"
>;

export function RecordDisclosure({
  defaultExpanded = false,
  expanded,
  onExpandedChange,
  ...props
}: RecordDisclosureProps) {
  const [local, setLocal] = useState({ defaultExpanded, expanded: defaultExpanded });
  if (local.defaultExpanded !== defaultExpanded) {
    setLocal({ defaultExpanded, expanded: defaultExpanded });
  }
  const isExpanded = expanded ?? local.expanded;

  function change(next: boolean) {
    if (expanded === undefined) setLocal({ defaultExpanded, expanded: next });
    onExpandedChange?.(next);
  }

  function dismiss(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" || event.defaultPrevented || !isExpanded || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    change(false);
    event.currentTarget.querySelector<HTMLButtonElement>(".ui-disclosure__trigger")?.focus();
  }

  return <div className="tm-record-disclosure" onKeyDown={dismiss}>
    <Disclosure {...props} expanded={isExpanded} onExpandedChange={change} />
  </div>;
}
