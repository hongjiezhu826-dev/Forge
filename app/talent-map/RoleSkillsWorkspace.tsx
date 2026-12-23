"use client";

import { useEffect,useId,useState,type ReactNode } from "react";
import { Search } from "lucide-react";
import type { Overview } from "../../db/talentMap/overview";
import { legacyRoleSkill, nextSkillTarget, publishedSkillLevels, sameSkillStandard, skillLevels,
  type RoleSkillsView, type RoleStandardSkill, type SkillAssessmentPatch, type SkillLevel, type SkillRosterPerson,
  type SkillStandardReference, type SkillTargetPatch } from "../../lib/talent/roleSkills";
import { successionGroupKeys,successionGroups,type SuccessionGroup } from "../../lib/talent/successionRoster";
import { StandardClauseList } from "../qualification/RoleStandardSummary";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Dialog, DialogPresence, OverlayHeader } from "../components/ui/Dialog";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SplitPaneWorkspace } from "../components/ui/SplitPaneWorkspace";
import { StatusTag } from "../components/ui/StatusTag";
import { CeramicCardSkeleton, CrossDissolve, HoverTrackList } from "../components/ui/motion/primitives";
import { updateMapLocation } from "./atlasLocation";
import { DepartmentRoleGroups,groupRolesByDepartment } from "./AtlasOverview";
import { mapFetch,message,useCommandKey } from "./client";
import { DeleteRoleButton } from "./DeleteRoleButton";
import { SkillRadarChart, type RadarSeries } from "./SkillRadarChart";
import "./role-skills.css";

const endpoint="/api/talent-map/role-skills";
const rosterTones={incumbents:"success",successors:"info",highPotential:"warning"} as const;
type Role=Overview["roles"][number];
type RosterPerson=SkillRosterPerson & {group:SuccessionGroup};
type SkillChange = { assessment: SkillAssessmentPatch } | { target: SkillTargetPatch };

function visibleSkills(view: RoleSkillsView) {
  return view.standardSkills?.length ? view.standardSkills : view.requirements.map(legacyRoleSkill);
}

function SkillHeading({role,person,children}:{role:Role;person?:RosterPerson;children?:ReactNode}) {
  const identifier = person ? person.employeeNo : role.departmentName;
  return <header className="tm-skill-heading">
    <div className="tm-skill-identity">
      {person && <PersonAvatar name={person.name} size="md"/>}
      <div className="tm-skill-identity-copy">
        {person && <div className="tm-skill-identity-name">
          <strong>{person.name}</strong>
          <StatusTag status={rosterTones[person.group]}>{successionGroups[person.group]}</StatusTag>
        </div>}
        <h2>技能图谱 · {role.title}</h2>
        {identifier && <p>{identifier}</p>}
      </div>
    </div>
    {children && <div className="tm-skill-role-actions">{children}</div>}
  </header>;
}

function SkillsDirectory({roles,role,view,people,selectedEmployee,onSelectEmployee}:{
  roles:Role[]; role?:Role; view?:RoleSkillsView; people:RosterPerson[];
  selectedEmployee?:RosterPerson; onSelectEmployee:(id:string)=>void;
}) {
  const [search,setSearch]=useState("");
  const [department,setDepartment]=useState("");
  const term=search.trim().toLocaleLowerCase();
  const departments=groupRolesByDepartment(roles);
  const matchesRole=(item:Role)=>[item.title,item.departmentName].join(" ").toLocaleLowerCase().includes(term);
  const matchingPeople=people.filter(person=>[person.name,person.employeeNo,person.position].join(" ").toLocaleLowerCase().includes(term));
  const visible=roles.filter(item=>(!department || item.departmentId===department) &&
    (matchesRole(item) || (item.id===role?.id && matchingPeople.length>0)));
  return <aside className="tc-role-panel" aria-label="技能图谱名单">
    <header><div className="tc-role-title"><h3>技能图谱名单</h3><span>{roles.length}</span></div></header>
    <label className="tc-role-search"><Search size={16} aria-hidden="true"/>
      <input type="search" aria-label="搜索部门、岗位或员工" placeholder="搜索部门、岗位或员工" value={search}
        onChange={event=>setSearch(event.target.value)}/>
    </label>
    <ChoiceSelect
      compact
      className="tc-role-filter"
      aria-label="按部门筛选岗位"
      placeholder={`全部部门 (${departments.size})`}
      value={department}
      options={[{ value: "", label: `全部部门 (${departments.size})` }, ...Array.from(departments, ([id, { name }]) => ({ value: id, label: name }))]}
      onValueChange={setDepartment}
    />
    <DepartmentRoleGroups roles={visible} renderRole={item=>{
      const selected=item.id===role?.id;
      const levels = publishedSkillLevels(selected && view ? view.standard : item.qualificationStandard);
      const range = levels.length > 1 ? `${levels[0]}–${levels.at(-1)}` : levels[0];
      const summary=item.successionRoster;
      const total=summary
        ? successionGroupKeys.reduce((count,group)=>count+summary[group],0)
        : selected ? people.length : 0;
      const rosterPeople=matchesRole(item) ? people : matchingPeople;
      return <>
        <Button size="small" variant="quiet" className="tc-role-choice" aria-pressed={selected}
          onClick={()=>{if(!selected) updateMapLocation({roleId:"",focus:item.id,skillEmployee:""});}}>
          <strong>{item.title}</strong>
          <span className="tm-skill-role-meta">
            {range && <StatusTag title="已发布任职资格职级">{range}</StatusTag>}
            <StatusTag>{total} 人</StatusTag>
          </span>
        </Button>
        {selected && view && (people.length>0
          ? <HoverTrackList className="tm-skill-roster-list" itemSelector="button.tm-skill-person-row">{successionGroupKeys.map(group=>{
            const members=rosterPeople.filter(person=>person.group===group);
            return <section key={group} aria-label={successionGroups[group]}>
              <header><h4>{successionGroups[group]}</h4><span>{members.length} 人</span></header>
              {members.length>0 && <ul>{members.map(person=><li key={person.id}>
                <Button variant="quiet" className="tc-role-choice tm-skill-person-row" aria-pressed={selectedEmployee?.id===person.id}
                  onClick={()=>onSelectEmployee(person.id)}>
                  <PersonAvatar name={person.name} size="sm"/>
                  <span className="tm-skill-person-copy">
                    <span><strong>{person.name}</strong>
                      <StatusTag status={person.qualificationLevel ? "info" : "neutral"}>{person.qualificationLevel || "未认证"}</StatusTag>
                    </span>
                    <small title={[person.employeeNo,person.position].filter(Boolean).join(" · ")}>
                      {[person.employeeNo,person.position].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                </Button>
              </li>)}</ul>}
            </section>;
          })}</HoverTrackList>
          : <div className="tm-skill-roster-empty"><p>该岗位还未录入梯队人员。</p></div>)}
      </>;
    }}/>
    {!visible.length && <p className="tc-role-directory-note">{roles.length ? "没有符合筛选条件的岗位。" : "当前范围暂无关键岗位。"}</p>}
    <footer className="tc-role-directory-note">共 {roles.length} 个关键岗位{role && ` · 当前岗位 ${people.length} 名梯队成员`}</footer>
  </aside>;
}

export function RoleSkillsWorkspace({data,query,onChange,onRoleDeleted}:{
  data:Overview;query:URLSearchParams;onChange:()=>void;onRoleDeleted:(id:string)=>void;
}) {
  const roles=data.roles.filter(role=>role.internal);
  const requested=query.get("roleId") || query.get("focus");
  const role=requested ? roles.find(item=>item.id===requested) : roles[0];
  const roleId=role?.id;
  const version=role?.version;
  const [revision,setRevision]=useState(0);
  const [loaded,setLoaded]=useState<{roleId:string;view?:RoleSkillsView;error?:string}>();
  useEffect(()=>{
    if(!roleId) return;
    const abort=new AbortController();
    mapFetch<RoleSkillsView>(endpoint+"?"+new URLSearchParams({roleId}),undefined,abort.signal)
      .then(view=>{if(!abort.signal.aborted) setLoaded(previous =>
        previous?.roleId === roleId && previous.view && previous.view.version > view.version ? previous : {roleId,view});})
      .catch(err=>{
        if(!abort.signal.aborted) setLoaded(previous=>({
          roleId,view:previous?.roleId===roleId ? previous.view : undefined,error:message(err),
        }));
      });
    return ()=>abort.abort();
  },[roleId,version,revision]);
  const refresh=()=>setRevision(value=>value+1);
  const [panelBusy,setPanelBusy]=useState(false);
  const current=loaded?.roleId===roleId ? loaded : undefined;
  const view=current?.view;
  const roster=view?.roster;
  const people=roster ? successionGroupKeys.flatMap(group=>roster[group].map(person=>({...person,group}))) : [];
  const employeeId=query.get("skillEmployee");
  const selectedEmployee=people.find(person=>person.id===employeeId) ?? people[0];
  const selectEmployee=(id:string)=>updateMapLocation({skillEmployee:id});
  const deleteAction=(disabled=false)=>role && data.canConfigure && <DeleteRoleButton key={role.id}
    roleId={role.id} roleTitle={role.title} version={Math.max(role.version, view?.version ?? 0)} disabled={disabled} onDeleted={()=>onRoleDeleted(role.id)}/>;
  function gradeSaved(version: number, change: SkillChange, standard: SkillStandardReference) {
    setLoaded(previous => {
      if (previous?.roleId !== roleId || !previous?.view || previous.view.version > version) return previous;
      const currentView = previous.view;
      if ("target" in change) {
        if (!sameSkillStandard(standard, currentView.standard)) return previous;
        const { skillId, level } = change.target;
        const standardSkills = visibleSkills(currentView).map(skill =>
          skill.id === skillId ? { ...skill, targetLevel: level, hasManualTarget: level !== null } : skill);
        return { ...previous, view: { ...currentView, version, standardSkills } };
      }
      const { employeeId, skillId, level } = change.assessment;
      const reviews = currentView.reviews.filter(review => review.employeeId !== employeeId || review.skillId !== skillId);
      if (level) reviews.push({ employeeId, skillId, level, evidence: "" });
      return { ...previous, view: { ...currentView, version, reviews } };
    });
    onChange();
  }

  return <section className="tm-analysis-workspace tm-role-skills" aria-label="技能图谱">
    <SplitPaneWorkspace className="tm-skills-split" sidebar={
      <SkillsDirectory roles={roles} role={role} view={view} people={people}
        selectedEmployee={selectedEmployee} onSelectEmployee={selectEmployee}/>
    } detail={<>
      {current?.error && <p role="alert" className="tm-skill-read-error">{current.error} <Button size="small" onClick={refresh}>重试</Button></p>}
      <section className="tm-skill-card" aria-label="继任梯队技能对照">
        {role ? <SkillHeading role={role} person={view ? selectedEmployee : undefined}>{deleteAction(panelBusy)}</SkillHeading> : <h2>技能图谱</h2>}
        {role ? (
          <CrossDissolve
            key={role.id}
            loading={!view && !current?.error}
            skeleton={<CeramicCardSkeleton label="正在加载岗位技能…" />}
          >
            {view ? (
              <SkillRadarPanel
                key={role.id}
                role={role}
                view={view}
                person={selectedEmployee}
                onBusyChange={setPanelBusy}
                onSaved={gradeSaved}
              />
            ) : null}
          </CrossDissolve>
        ) : (
          <p>{requested ? "该岗位不在当前可见范围。" : "当前范围暂无可查看的岗位。"}</p>
        )}
      </section>
    </>}/>
  </section>;
}

function SkillRadarPanel({ role, view, person, onBusyChange, onSaved }: {
  role: Role;
  view: RoleSkillsView;
  person?: RosterPerson;
  onBusyChange: (busy: boolean) => void;
  onSaved: (version: number, change: SkillChange, standard: SkillStandardReference) => void;
}) {
  const [selection, setSelection] = useState<{ skillId: string; employeeId?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const command = useCommandKey();
  const automaticTarget = nextSkillTarget(publishedSkillLevels(view.standard), person?.qualificationLevel);
  const skills = visibleSkills(view).map(skill =>
    automaticTarget && !skill.hasManualTarget ? { ...skill, targetLevel: automaticTarget } : skill);
  const targets = skillLevels.filter(level => skills.some(skill => skill.targetLevel === level));
  const standardLabel = [view.standard?.title, view.standard?.version, targets.join(" / ")].filter(Boolean).join(" · ");
  const grades = new Map(view.reviews.filter(review => review.employeeId === person?.id).map(review => [review.skillId, review.level]));
  const selected = selection?.employeeId === person?.id ? selection?.skillId : undefined;
  const skill = skills.find(item => item.id === selected);
  const targetClearLabel = automaticTarget ? (skill?.hasManualTarget ? "恢复默认" : undefined) : "清除岗位要求";
  const canAssess = Boolean(view.editable && person);
  const close = () => setSelection(undefined);

  async function save(change: SkillChange) {
    if (busy) return;
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      const standardReference = view.standard && { id: view.standard.id, version: view.standard.version };
      const result = await mapFetch<{ id: string; version: number }>(endpoint, command({
        roleId: view.roleId, version: view.version, ...change, standardReference,
      }));
      onSaved(result.version, change, standardReference);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  async function editLevel(series: RadarSeries, skillId: string, level: SkillLevel | null) {
    if (series === "standard") return save({ target: { skillId, level } });
    if (person) await save({ assessment: { employeeId: person.id, skillId, level } });
  }

  return <>
    {view.standardNotice && <p className="tm-skill-notice">{view.standardNotice}</p>}
    {skills.length > 0 ? <figure className="tm-skill-visual">
      <SkillRadarChart key={JSON.stringify([view.standard?.id, view.standard?.version])}
        skills={skills.map(item => ({ ...item, currentLevel: grades.get(item.id) ?? null }))}
        selectedSkill={selected} editable={view.editable} canAssess={canAssess} busy={busy} onDrop={editLevel}
        onSelect={id => { setError(""); setSelection({ skillId: id, employeeId: person?.id }); }} />
      <figcaption>
        <div className="tm-skill-legend">
          {person && <span><i data-series="actual" aria-hidden="true"/>当前水平（{person.name}）</span>}
          <span><i data-series="standard" aria-hidden="true"/>岗位标准要求{standardLabel && `（${standardLabel}）`}</span>
        </div>
        {busy && !skill && <p role="status">正在保存…</p>}
        {error && !skill && <p className="tm-skill-save-error" role="alert">{error}</p>}
      </figcaption>
    </figure> : !view.standardNotice && <p className="tm-skill-notice">该岗位暂无可展示的技能要求。</p>}
    <DialogPresence>{skill && <SkillAssessmentDialog open onClose={close} skill={skill} roleName={role.title}
      personName={person?.name} currentLevel={grades.get(skill.id)} busy={busy} error={error}
      targetClearLabel={targetClearLabel}
      onTarget={view.editable ? level => void editLevel("standard", skill.id, level) : undefined}
      onAssess={canAssess ? level => void editLevel("actual", skill.id, level) : undefined}/>}</DialogPresence>
  </>;
}

function SkillGradeField({ label, level, empty, groupLabel, clearLabel, busy, onChange }: {
  label: string;
  level: SkillLevel | null;
  empty: string;
  groupLabel: string;
  clearLabel?: string;
  busy: boolean;
  onChange?: (level: SkillLevel | null) => void;
}) {
  return <div className="tm-skill-dialog__grade">
    <div className="tm-skill-dialog__status">
      <p>{label} <strong>{level ?? empty}</strong></p>
      {onChange && level && clearLabel && <Button variant="quiet" size="small" onClick={() => onChange(null)} disabled={busy}>{clearLabel}</Button>}
    </div>
    {onChange && <div className="tm-skill-dialog__levels" role="group" aria-label={groupLabel}>
      {skillLevels.map(option => <Button key={option} variant={option === level ? "primary" : "secondary"}
        aria-pressed={option === level} disabled={busy} onClick={() => onChange(option)}>{option}</Button>)}
    </div>}
  </div>;
}

function SkillAssessmentDialog({ open, onExitComplete, onClose, skill, roleName, personName, currentLevel, busy, error,
  targetClearLabel, onTarget, onAssess }: {
  open: boolean;
  onExitComplete?: () => void;
  onClose: () => void;
  skill: RoleStandardSkill;
  roleName: string;
  personName?: string;
  currentLevel?: SkillLevel;
  targetClearLabel?: string;
  busy: boolean;
  error: string;
  onTarget?: (level: SkillLevel | null) => void;
  onAssess?: (level: SkillLevel | null) => void;
}) {
  const headingId = useId();
  return <Dialog open={open} onExitComplete={onExitComplete} onClose={onClose} labelledBy={headingId}
    closeOnBackdrop={!busy} closeOnEscape={!busy} size="md" className="tm-skill-dialog">
    <OverlayHeader title={skill.name} headingId={headingId} description={[personName, roleName].filter(Boolean).join(" · ")}
      onClose={onClose} closeDisabled={busy} />
    <div className="ui-overlay-body tm-skill-dialog__body">
      <section className="tm-skill-dialog__assessment" aria-label="技能等级" aria-busy={busy}>
        <SkillGradeField label="岗位要求" level={skill.targetLevel} empty="待设置"
          groupLabel="设定岗位要求等级" clearLabel={targetClearLabel} busy={busy} onChange={onTarget}/>
        {personName && <SkillGradeField label="员工当前等级" level={currentLevel ?? null} empty="未评估"
          groupLabel="设定员工当前等级" clearLabel="清除定级" busy={busy} onChange={onAssess}/>}
        {busy && <p className="tm-skill-dialog__progress" role="status">正在保存…</p>}
        {error && <p className="tm-skill-dialog__error" role="alert">{error}</p>}
      </section>
      <section className="tm-skill-dialog__requirements" aria-label="详细技能要求">
        <h3>详细技能要求</h3>
        {skill.levelDetails.map(({ level, summary, items }) => <section key={level} className="tm-skill-dialog__level">
          <header>
            <strong>{level || "通用要求"}</strong>
            {level === skill.targetLevel && <StatusTag status="success">岗位要求</StatusTag>}
            {level === currentLevel && <StatusTag status="info">当前等级</StatusTag>}
          </header>
          {summary && !items.some(item => item.description === summary) && <p>{summary}</p>}
          <StandardClauseList items={items} skillName={skill.name} />
        </section>)}
        {!skill.levelDetails.length && <p>暂无该技能的详细要求。</p>}
      </section>
    </div>
  </Dialog>;
}
