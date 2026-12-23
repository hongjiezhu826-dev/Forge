"use client";

import type { ReactNode } from "react";
import { Tab, Tabs } from "../Tabs";

export type GooeyLevelTabItem = {
  value: string;
  content: ReactNode;
};

export function GooeyLevelTabs({
  label,
  value,
  items,
  onValueChange,
  className,
}: {
  label: string;
  value: string;
  items: GooeyLevelTabItem[];
  onValueChange: (next: string) => void;
  className?: string;
}) {
  return (
    <div className={["forge-gooey-tabs", className].filter(Boolean).join(" ")}>
      <Tabs className="forge-gooey-tabs__list" label={label} value={value} onValueChange={onValueChange}>
        {items.map((item) => (
          <Tab key={item.value} value={item.value}>
            {item.content}
          </Tab>
        ))}
      </Tabs>
    </div>
  );
}
