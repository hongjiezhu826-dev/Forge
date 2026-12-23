"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { useEffect, useState } from "react";
import { ArrowUpRight, Plus, Trash2 } from "lucide-react";
import {
  emptySuccessionRoster, successionGroups, successionGroupKeys,
  type SuccessionGroup, type SuccessionRoster as Roster, type SuccessionRosterView,
  type SuccessionPerson,
} from "../../lib/talent/successionRoster";
import { RoleStandardSummary } from "../qualification/RoleStandardSummary";
import { Button, IconButton } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { SpotlightCard } from "../components/ui/motion/primitives";
import { selectMapTab } from "./atlasLocation";
import { mapFetch, message, useCommandKey } from "./client";
import { DeleteRoleButton } from "./DeleteRoleButton";
import { MapRecordDialog } from "./MapRecordDialog";
import { riskLabels, roleRisk } from "./successionMetrics";
import type { AtlasRole } from "./RoleAtlas";

const endpoint = "/api/talent-map/succession";

function PersonList({ people, groupKey, onRemove, onOpenSkills, canViewCrossDepartment, busy }: {
  people: SuccessionPerson[];
  groupKey?: SuccessionGroup;
  busy?: boolean;
  onRemove?: (person: SuccessionPerson) => void;
  onOpenSkills?: (person: SuccessionPerson) => void;
  canViewCrossDepartment?: boolean;
}) {
  if (!people.length) return <p className="tc-succession-placeholder">暂无人员</p>;
  const ceramicHighlight = groupKey === "successors" || groupKey === "highPotential";
  return <ul className="tc-succession-people">
    {people.map(person => {
      const identity = <>
        <span className={ceramicHighlight ? "forge-z-pop-2" : undefined}><PersonAvatar name={person.name} size="sm" /></span>
        <span className={`tc-succession-person-copy${ceramicHighlight ? " forge-z-pop-1" : ""}`}><strong>{person.name}</strong>
          <small>{[person.employeeNo, person.department, person.position].filter(Boolean).join(" · ")}</small>
        </span>
      </>;
      const rowBody = <>
        {onOpenSkills && (canViewCrossDepartment || !person.isCrossDepartment) ? <Button variant="quiet" size="small" className="tc-succession-person-link"
          aria-label={`查看${person.name}的能力雷达图`} onClick={() => onOpenSkills(person)}>
          {identity}<ArrowUpRight aria-hidden="true" size={14} />
        </Button> : <div className="tc-succession-person">{identity}</div>}
        {onRemove && <IconButton label={"移除" + person.name} tooltip={false} disabled={busy}
          onClick={() => onRemove(person)}><Trash2 size={15}/></IconButton>}
      </>;
      return <li key={person.id}>
        {ceramicHighlight && !onRemove ? (
          <SpotlightCard tilt className="tc-ceramic-talent-card" data-group={groupKey}>
            {rowBody}
          </SpotlightCard>
        ) : rowBody}
      </li>;
    })}
  </ul>;
}

function RosterEditor({ current, title, onClose, onSave }: {
  current: SuccessionRosterView;
  title: string;
  onClose: () => void;
  onSave: () => void;
}) {
  const [draft, setDraft] = useState<Roster>(() => current.roster ?? emptySuccessionRoster());
  const [group, setGroup] = useState<SuccessionGroup>("incumbents");
  const [selected, setSelected] = useState("");
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [directory, setDirectory] = useState<SuccessionPerson[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useCommandKey();
  const available = directory.filter(person => !Object.values(draft).some(group => group.some(entry => entry.id === person.id)));
  const selectedPerson = available.find(person => person.id === selected);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ roleId: current.roleId, employee: search });
    mapFetch<SuccessionPerson[]>(endpoint + "?" + query, undefined, controller.signal)
      .then(people => { if (!controller.signal.aborted) { setDirectory(people); setLookupError(""); } })
      .catch(error => { if (!controller.signal.aborted) setLookupError(message(error)); });
    return () => controller.abort();
  }, [current.roleId, search]);

  async function save() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await mapFetch(endpoint, key({ roleId: current.roleId, version: current.version,
        roster: Object.fromEntries(successionGroupKeys.map(group => [group, draft[group].map(person => person.id)])),
      }));
      onSave();
    } catch (problem) {
      setError(message(problem));
      setBusy(false);
    }
  }

  return <MapRecordDialog title="录入继任梯队" context={<strong>{title}</strong>} onClose={onClose} closeDisabled={busy}
    secondary={<Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button>}
    primary={<Button variant="primary" loading={busy} onClick={() => void save()}>保存梯队</Button>}>
    <form className="tc-succession-search" onSubmit={event => { event.preventDefault(); setSelected(""); setSearch(term.trim()); }}>
      <label>搜索员工<input type="search" placeholder="姓名、工号或职位" value={term} maxLength={80}
        disabled={busy} onChange={event => setTerm(event.target.value)}/></label>
      <Button size="small" type="submit" disabled={busy}>搜索</Button>
    </form>
    {lookupError && <p role="alert">{lookupError}</p>}
    <div className="tc-succession-add">
      <label>员工<ChoiceSelect
        aria-label="员工"
        value={selected}
        disabled={busy}
        placeholder={available.length ? "请选择员工" : "暂无可添加的员工"}
        options={[
          { value: "", label: available.length ? "请选择员工" : "暂无可添加的员工" },
          ...available.map(person => ({
            value: person.id,
            label: [person.name, person.employeeNo, person.department].filter(Boolean).join(" · "),
          })),
        ]}
        onValueChange={setSelected}
      /></label>
      <label>登记分组<ChoiceSelect
        aria-label="登记分组"
        value={group}
        disabled={busy}
        options={successionGroupKeys.map(key => ({ value: key, label: successionGroups[key] }))}
        onValueChange={next => setGroup(next as SuccessionGroup)}
      /></label>
      <Button size="small" type="button" disabled={busy || !selectedPerson} icon={<Plus size={15}/>}
        onClick={() => {
          if (selectedPerson) setDraft(current => ({ ...current, [group]: [...current[group], selectedPerson] }));
          setSelected("");
        }}>添加</Button>
    </div>
    {successionGroupKeys.map(key => <section className="tc-succession-group" key={key} aria-label={successionGroups[key]}>
      <header><h3>{successionGroups[key]}</h3><span>{draft[key].length} 人</span></header>
      <PersonList busy={busy} people={draft[key]}
        onRemove={person => setDraft(current => ({ ...current, [key]: current[key].filter(entry => entry.id !== person.id) }))}/>
    </section>)}
    {error && <p role="alert">{error}</p>}
  </MapRecordDialog>;
}

export function SuccessionRoster({ role, canEdit, onChange, onRoleDeleted }: {
  role: AtlasRole; canEdit: boolean; onChange: () => void; onRoleDeleted: () => void;
}) {
  const [result, setResult] = useState<{ key: string; value?: SuccessionRosterView; error?: string }>();
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<SuccessionRosterView>();
  const key = role.id + ":" + role.version + ":" + revision;
  const current = result?.key === key ? result.value : undefined;
  const error = result?.key === key ? result.error : undefined;
  useEffect(() => {
    const controller = new AbortController();
    mapFetch<SuccessionRosterView>(endpoint + "?" + new URLSearchParams({ roleId: role.id }), undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult({ key, value }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ key, error: message(error) }); });
    return () => controller.abort();
  }, [role.id, key]);
  const risk = roleRisk(role);
  const roster = current?.roster ?? emptySuccessionRoster();
  return <section className="tc-bench" data-testid="talent-atlas" aria-label="岗位继任梯队">
    <header className="tc-bench-head">
      <div className="tc-bench-head__copy">
        <div className="tc-bench-head__title">
          <h2>{role.title}</h2>
          <span className="tc-risk" data-risk={risk}>{riskLabels[risk]}</span>
        </div>
        <p>{[role.centerName,role.departmentName].filter(Boolean).join(" / ")}{(role.ownerDisplayName || role.ownerUsername) && " · 负责人 " + (role.ownerDisplayName || role.ownerUsername)}</p>
      </div>
      <div className="tc-bench-head__actions">
        {canEdit && current && <Button variant="primary" size="small" onClick={() => setEditing(current)}>{current.roster ? "编辑梯队" : "录入梯队"}</Button>}
        {canEdit && <DeleteRoleButton roleId={role.id} roleTitle={role.title} version={role.version} onDeleted={onRoleDeleted}/>}
      </div>
    </header>
    <div className="tc-bench-body">
      <section className="tc-succession-panel" aria-label="继任梯队">
        <div className="tc-section-head"><div><h3>继任梯队</h3>
          {current?.recordedAt && <small>最近登记 {new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",dateStyle:"medium"}).format(new Date(current.recordedAt))}</small>}
        </div></div>
        {error ? <p role="alert">{error} <Button size="small" variant="quiet" type="button" onClick={() => setRevision(n => n+1)}>重新加载</Button></p>
          : !current ? <p role="status">正在读取继任梯队…</p>
            : <div className="tc-succession-groups">{successionGroupKeys.map(key =>
              <section className="tc-succession-group" key={key} aria-label={successionGroups[key]}>
                <header><h4>{successionGroups[key]}</h4><span>{roster[key].length} 人</span></header>
                <PersonList people={roster[key]} groupKey={key} canViewCrossDepartment={canEdit}
                  onOpenSkills={person=>selectMapTab("skills",{focus:role.id,skillEmployee:person.id})}/>
              </section>)}</div>}
      </section>
      {role.qualificationStandard && <RoleStandardSummary standard={role.qualificationStandard}/>}
      {role.standard && <details className="tc-role-standard"><summary>岗位要求</summary><ReadableText text={role.standard} /></details>}
    </div>
    {editing && <RosterEditor current={editing} title={role.title} onClose={() => setEditing(undefined)}
      onSave={() => { setEditing(undefined); setRevision(n => n+1); onChange(); }}/>}
  </section>;
}
