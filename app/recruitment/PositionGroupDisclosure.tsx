"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Disclosure } from "../components/ui/Disclosure";

export function PositionGroupDisclosure({
  children,
  defaultExpanded = true,
  label,
  level = "center",
}: {
  children: ReactNode;
  defaultExpanded?: boolean;
  label: ReactNode;
  level?: "center" | "department";
}) {
  return <Disclosure
    className={`ros-position-group-disclosure ros-position-group-disclosure--${level}`}
    defaultExpanded={defaultExpanded}
    marker={<ChevronRight aria-hidden="true" size={14} />}
    label={<span className="ros-position-group-disclosure__heading">{label}</span>}
  >{children}</Disclosure>;
}
