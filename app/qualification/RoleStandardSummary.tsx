"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  groupStandardSkills, orderSkillLevels, roleStandardLabel, type RoleStandard, type SkillLevelDetails,
} from "../../lib/qualificationRoleStandard";
import { Button } from "../components/ui/Button";
import { CardButton } from "../components/ui/CardButton";
import { Dialog, DialogPresence, OverlayHeader } from "../components/ui/Dialog";
import { StatusTag } from "../components/ui/StatusTag";
import { HoverTrackList } from "../components/ui/motion/primitives";
import "./role-standard-summary.css";

export function RoleStandardSummary({
  standard,
  collapsible = false,
  defaultExpanded = false,
}: {
  standard?: RoleStandard | null;
  collapsible?: boolean;
  defaultExpanded?: boolean;
}) {
  if (!standard) return null;
  return (
    <StandardHierarchy
      key={JSON.stringify([standard.id, standard.version, collapsible, defaultExpanded])}
      standard={standard}
      collapsible={collapsible}
      defaultExpanded={defaultExpanded}
    />
  );
}

function StandardHierarchy({
  standard,
  collapsible,
  defaultExpanded,
}: {
  standard: RoleStandard;
  collapsible: boolean;
  defaultExpanded: boolean;
}) {
  const headingId = useId();
  const contentId = useId();
  const [expanded, setExpanded] = useState(!collapsible || defaultExpanded);
  const [selection, setSelection] = useState<{ group: string; skill: string; levels: SkillLevelDetails[] } | null>(null);
  const groups = groupStandardSkills(standard);
  const skillCount = groups.reduce((total, group) => total + group.skills.length, 0);
  const close = () => setSelection(null);
  const groupsGrid = (
    <div className="role-standard-summary__groups">
      {groups.map(group => <section key={group.id} className="role-standard-summary__group">
        <h4>{group.name}</h4>
        <HoverTrackList itemSelector="li">
          <ul className="role-standard-summary__skills" role="list">
            {group.skills.map(skill => {
              const levels = orderSkillLevels(skill.levelDetails);
              return <li key={skill.id}>
                <Button className="role-standard-summary__skill" size="small" variant="quiet" aria-haspopup="dialog"
                  onClick={() => setSelection({ group: group.name, skill: skill.name, levels })}>
                  {skill.name}
                </Button>
                <div className="role-standard-summary__levels" role="group" aria-label="适用等级">
                  {levels.map(({ level }) => <StatusTag key={level}>{level || "通用"}</StatusTag>)}
                </div>
              </li>;
            })}
          </ul>
        </HoverTrackList>
      </section>)}
    </div>
  );
  return <section
    className={collapsible ? "role-standard-summary role-standard-summary--collapsible" : "role-standard-summary"}
    data-expanded={collapsible ? (expanded ? "true" : "false") : undefined}
    aria-label="岗位标准摘要"
  >
    {collapsible ? (
      <>
        <CardButton
          type="button"
          className="role-standard-summary__toggle"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => setExpanded(current => !current)}
        >
          <strong>{roleStandardLabel(standard)}</strong>
          <span className="role-standard-summary__toggle-meta">
            <span className="role-standard-summary__counts">{groups.length} 维度 · {skillCount} 项</span>
            <span className="role-standard-summary__toggle-label">{expanded ? "收起" : "展开"}</span>
            <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" className="role-standard-summary__chevron" />
          </span>
        </CardButton>
        {expanded && <div id={contentId} className="role-standard-summary__body">{groupsGrid}</div>}
      </>
    ) : (
      <>
        <header><strong>{roleStandardLabel(standard)}</strong></header>
        {groupsGrid}
      </>
    )}
    <DialogPresence>{selection && <Dialog open labelledBy={headingId} onClose={close} size="md" className="role-standard-detail-dialog">
      <OverlayHeader headingId={headingId} title={selection.skill}
        description={`${standard.title} · ${standard.version} / ${selection.group}`} onClose={close} />
      <div className="ui-overlay-body">
        {selection.levels.map(({ level, summary, items }) => <section className="role-standard-detail-dialog__level" key={level}>
          <h3>{level || "通用"}</h3>
          {summary && !items.some(item => item.description === summary) &&
            <div className="role-standard-detail-dialog__summary"><ReadableText text={summary} /></div>}
          <StandardClauseList items={items} skillName={selection.skill} />
        </section>)}
      </div>
    </Dialog>}</DialogPresence>
  </section>;
}

export function StandardClauseList({ items, skillName }: { items: SkillLevelDetails["items"]; skillName: string }) {
  return <ul className="role-standard-clauses" role="list">
    {items.map(({ name, code, description }, index) => <li key={index}>
      {(code || (name && name !== skillName)) && <div className="role-standard-clauses__title">
        {name && name !== skillName && <strong>{name}</strong>}
        {code && <span>{code}</span>}
      </div>}
      <ReadableText text={description} />
    </li>)}
  </ul>;
}
