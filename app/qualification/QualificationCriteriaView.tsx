"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { Button, IconButton } from "../components/ui/Button";
import { useSiteMotion } from "../components/ui/Motion";
import { groupQualificationCriteria } from "./standardCriteria";
import type { QualificationStandard } from "./types";

export function QualificationCriteriaView({ level }: { level: QualificationStandard["levels"][number] }) {
  const { reducedMotion } = useSiteMotion();
  const grouped = groupQualificationCriteria(level);
  const groups = grouped.capabilities.map(group => ({ ...group, key: group.elements[0].id }));
  const count = groups.reduce((total, group) => total + group.elements.length, 0);
  const [activeGroup, setActiveGroup] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const criteriaId = useId();
  const visibleGroups = activeGroup ? groups.filter(group => group.key === activeGroup) : groups;
  const allExpanded = groups.every(group => !collapsed.includes(group.key));
  const contributions = [
    { title: "案例经验要求", items: grouped.contributions.caseExperience },
    { title: "组织回馈要求", items: grouped.contributions.organizationFeedback },
  ];

  function selectGroup(key: string) {
    setActiveGroup(key);
    setCollapsed(current => current.filter(item => item !== key));
  }

  function toggleGroup(key: string) {
    setCollapsed(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]);
  }

  return <section className="q-criteria-view">
    {grouped.differences.length > 0 && <section className="q-criteria-block">
      <h4>关键差异</h4>
      <div className="q-criteria-view-differences">
        {grouped.differences.map(item => <article key={item.id}>
          <small className="q-criteria-code">{item.code || "未编码"}</small>
          <h5>{item.dimension}</h5>
          <ReadableText text={item.description} />
        </article>)}
      </div>
    </section>}

    <section className="q-criteria-block" aria-labelledby={criteriaId + "-capabilities"}>
      <header className="q-criteria-block-head">
        <h4 id={criteriaId + "-capabilities"}>关键能力</h4>
        {groups.length > 0 && <Button variant="secondary" size="small" onClick={() => setCollapsed(allExpanded ? groups.map(group => group.key) : [])}>
          {allExpanded ? "收起全部" : "展开全部"}
        </Button>}
      </header>
      {groups.length ? <>
        <div className="q-criteria-filters" role="group" aria-label="按一级能力筛选">
          <Button size="small" variant="quiet" aria-pressed={!activeGroup} onClick={() => selectGroup("")}>全部 ({count})</Button>
          {groups.map(group => <Button key={group.key} size="small" variant="quiet" aria-pressed={activeGroup === group.key}
            onClick={() => selectGroup(group.key)}>{group.dimension || "待补充"} ({group.elements.length})</Button>)}
        </div>
        <div className="q-criteria-groups">
          {visibleGroups.map(group => {
            const expanded = !collapsed.includes(group.key);
            const groupName = group.dimension || "待补充";
            const itemsId = criteriaId + "-" + group.key;
            return <article key={group.key} className="q-criteria-group" data-expanded={expanded ? "true" : "false"}>
              <header>
                <h5>{groupName}</h5>
                {group.groupCode && <span className="q-criteria-code">{group.groupCode}</span>}
                <span className="q-criteria-count">{group.elements.length} 项</span>
                <IconButton size="small" label={(expanded ? "收起" : "展开") + groupName} aria-expanded={expanded}
                  aria-controls={itemsId} onClick={() => toggleGroup(group.key)}>
                  <ChevronDown size={16} className="q-criteria-group-chevron" aria-hidden="true" />
                </IconButton>
              </header>
              <m.ul
                id={itemsId}
                hidden={!expanded}
                role="list"
                className="q-criteria-elements"
                initial={false}
                animate={
                  reducedMotion
                    ? undefined
                    : expanded
                      ? { opacity: 1, y: 0 }
                      : { opacity: 0, y: -4 }
                }
                transition={FORGE_SPRINGS.vivid}
              >
                {group.elements.map(item => <li key={item.id}>
                  <div><strong>{item.name || "待补充"}</strong>{item.code && <span className="q-criteria-code">{item.code}</span>}</div>
                  <ReadableText text={item.description} />
                </li>)}
              </m.ul>
            </article>;
          })}
        </div>
      </> : <p className="q-criteria-empty">暂无关键能力要素。</p>}
    </section>

    {contributions.some(({ items }) => items.length > 0) && <section className="q-criteria-block">
      <h4>关键贡献</h4>
      <div className="q-criteria-view-contributions">
        {contributions.map(({ title, items }) => <article key={title}>
          <h5>{title}</h5>
          {items.length ? <ul role="list">
            {items.map(item => <li key={item.id}>
              <small className="q-criteria-code">{item.code || "未编码"}</small>
              <ReadableText text={item.description} />
            </li>)}
          </ul> : <p className="q-criteria-empty">本等级暂无{title}。</p>}
        </article>)}
      </div>
    </section>}

    {grouped.legacy.length > 0 && <section className="q-criteria-block q-criteria-legacy">
      <h4>历史条目</h4>
      <ul>{grouped.legacy.map(item => <li key={item.id}><strong>{item.dimension}</strong><ReadableText text={item.description} /></li>)}</ul>
    </section>}
  </section>;
}
