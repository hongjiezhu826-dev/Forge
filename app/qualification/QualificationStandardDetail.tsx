"use client";

import { useRef, useState, type ReactNode } from "react";
import { Columns3, Ellipsis, Target, Users } from "lucide-react";

import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink } from "../components/ui/Button";
import { Popover } from "../components/ui/Popover";
import { GooeyLevelTabs } from "../components/ui/motion/primitives";

import { QualificationCriteriaView } from "./QualificationCriteriaView";
import { QualificationLevelComparison } from "./QualificationLevelComparison";
import { useNarrowQualificationLayout } from "./QualificationDirectoryPanel";
import { QualificationCenterMark, QualificationLevelPill, QualificationOrganizationPath, QualificationStandardStatus, qualificationCenterStyle } from "./QualificationStandardLabels";
import type { QualificationStandard } from "./types";

export type QualificationHandoffAccess = {
  canSetKeyRole?: boolean;
  canCreateRecruitmentPosition?: boolean;
};

export function QualificationHandoffActions({ standard, canSetKeyRole, canCreateRecruitmentPosition }: QualificationHandoffAccess & {
  standard: QualificationStandard;
}) {
  if (standard.status !== "published") return null;
  const id = encodeURIComponent(standard.id);
  return <>
    {canSetKeyRole && <ButtonLink variant="secondary" icon={<Target size={16}/>} href={`/talent-map?panel=setup&standardId=${id}`}>设为关键岗位</ButtonLink>}
    {canCreateRecruitmentPosition && <ButtonLink variant="secondary" icon={<Users size={16}/>} href={`/recruitment?view=jobs&action=create&standardId=${id}`}>以此标准招人</ButtonLink>}
  </>;
}

export function QualificationStandardDetail({ actions, dangerAction, primaryAction, location, standard }: {
  actions?: ReactNode;
  dangerAction?: ReactNode;
  primaryAction?: ReactNode;
  location: { center: string; department: string };
  standard: QualificationStandard;
}) {
  const narrow=useNarrowQualificationLayout();
  const [toolsFor,setToolsFor]=useState("");
  const tools=useRef<HTMLDivElement>(null);
  const center = qualificationCenterStyle(location.center);
  const family = standard.jobFamily.trim().replace(/\s*[／|/]\s*/gu, " / ");
  const showFamily = family && ![location.center, location.department, `${location.center} / ${location.department}`].includes(family);
  const destructive = dangerAction && <div className="q-standard-destructive">{dangerAction}</div>;
  return <>
    <header className="q-standard-content-heading" data-org-tone={center.tone}>
      <div className="q-standard-record-identity">
        <div className="q-standard-record-title">
          <QualificationCenterMark icon={center.icon} />
          <div><h3 data-qualification-standard-heading tabIndex={-1}>{standard.position}</h3>
            <p><QualificationOrganizationPath {...location} /></p></div>
        </div>
        <div className="q-standard-version"><QualificationStandardStatus status={standard.status} /><span>{standard.version}</span>
          <span>{showFamily && `${standard.jobFamily} · `}{standard.levels.length} 个资格等级 · {standard.levels.reduce((sum, level) => sum + level.requirements.length, 0)} 项独立要求</span>
        </div>
      </div>
      {(actions || dangerAction || primaryAction) && <ActionBar className="q-heading-actions" surface="inline" label="岗位标准操作"
        primary={<>{primaryAction}{!narrow && destructive}</>} secondary={narrow && (actions || dangerAction) ? <Popover className="q-standard-tools" surfaceClassName="q-standard-tools-popup" label="标准操作" open={toolsFor===standard.id} onOpenChange={open=>{
          setToolsFor(open?standard.id:"");
          if(open)window.requestAnimationFrame(()=>tools.current?.querySelector<HTMLElement>("button:not(:disabled),a[href]")?.focus());
        }} triggerContent={<><Ellipsis aria-hidden="true" size={17}/>标准操作</>}>
          <div ref={tools} onClick={event=>{if((event.target as Element).closest("button,a"))setToolsFor("");}}><ActionBar surface="inline" secondary={actions} primary={destructive}/></div>
        </Popover> : actions} />}
    </header>
    <StandardLevels key={`${standard.id}:${standard.version}`} standard={standard} />
  </>;
}

function StandardLevels({ standard }: { standard: QualificationStandard }) {
  const [activeLevel, setActiveLevel] = useState(standard.levels[0]?.level ?? "");
  const [comparing, setComparing] = useState(false);
  const [comparisonLevels, setComparisonLevels] = useState(() => standard.levels.map((level) => level.level));
  const selected = standard.levels.find((level) => level.level === activeLevel) ?? standard.levels[0];
  if (!selected) return <p className="q-criteria-empty">此标准尚未配置资格等级。</p>;
  return <>
    <div className="q-standard-level-controls" data-level={selected.level.trim()}>
      <GooeyLevelTabs
        className="q-standard-level-gooey"
        label="资格等级"
        value={selected.level}
        onValueChange={setActiveLevel}
        items={standard.levels.map((level) => ({
          value: level.level,
          content: <QualificationLevelPill level={level.level} />,
        }))}
      />
      {standard.levels.length > 1 && <Button variant={comparing?"secondary":"quiet"} icon={<Columns3 size={16}/>} aria-pressed={comparing} onClick={() => setComparing(!comparing)}>{comparing ? "收起等级对比" : "对比等级"}</Button>}
    </div>
    {comparing && <fieldset className="q-standard-compare-options"><legend>选择对比等级</legend>{standard.levels.map(({ level }) => <label key={level}><input checked={comparisonLevels.includes(level)} onChange={(event) => setComparisonLevels((current) => event.target.checked ? [...current, level] : current.filter((item) => item !== level))} type="checkbox" /><QualificationLevelPill level={level} /></label>)}</fieldset>}
    {comparing ? <QualificationLevelComparison levels={standard.levels.filter(level=>comparisonLevels.includes(level.level))}/> : <div key={selected.level} className="q-standard-levels"><QualificationCriteriaView level={selected}/></div>}
  </>;
}
