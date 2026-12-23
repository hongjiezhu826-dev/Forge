"use client";

import { useId, useState, type ReactNode } from "react";
import { Tab, Tabs } from "../components/ui/Tabs";

type ExecutionTab = "plan" | "deliverables" | "stakeholders";
const sections: Array<{ value: ExecutionTab; label: string }> = [
  { value: "plan", label: "排期与分发" },
  { value: "deliverables", label: "交付与验收" },
  { value: "stakeholders", label: "干系人地图" },
];

export function ProjectExecutionTabs({ initialValue = "plan", showPlan, planning, deliverables, stakeholders }: {
  initialValue?: ExecutionTab;
  showPlan?: boolean;
  planning: ReactNode;
  deliverables: ReactNode;
  stakeholders: (active: boolean) => ReactNode;
}) {
  const id = useId();
  const [active, setActive] = useState<ExecutionTab>(initialValue);
  const [visited, setVisited] = useState<Set<ExecutionTab>>(() => new Set([initialValue]));
  function select(value: string) {
    if (!sections.some(section => section.value === value)) return;
    const next = value as ExecutionTab;
    setActive(next);
    setVisited(current => current.has(next) ? current : new Set([...current, next]));
  }
  if (showPlan && active !== "plan") select("plan");
  return <div className="project-execution" data-motion-scope="project-execution">
    <Tabs className="project-execution-tabs ui-tabs--underline" label="项目执行模块" value={active} onValueChange={select}>
      {sections.map(section => <Tab key={section.value} value={section.value} id={`${id}-${section.value}-tab`} controls={`${id}-${section.value}-panel`}>{section.label}</Tab>)}
    </Tabs>
    {sections.map(section => <div key={section.value} className="project-execution-panel" data-motion-region="tab" role="tabpanel"
      id={`${id}-${section.value}-panel`} aria-labelledby={`${id}-${section.value}-tab`} hidden={active !== section.value} tabIndex={0}>
      {visited.has(section.value) && (section.value === "plan" ? planning : section.value === "deliverables" ? deliverables : stakeholders(active === "stakeholders"))}
    </div>)}
  </div>;
}
