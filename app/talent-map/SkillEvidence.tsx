"use client";

import { ReadableText } from "../components/ui/ReadableText";
import { useMemo, useState } from "react";
import { Network, Search } from "lucide-react";
import type { Entry, Evidence, InternalView } from "../../db/talentMap/internalTypes";
import { Pagination } from "../components/ui/Pagination";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { MapGraph } from "./MapGraph";
import { Layers3 } from "lucide-react";
import { openRecord, selectMapItem, updateMapLocation, useMapLocation } from "./atlasLocation";
import { SplitPaneWorkspace } from "../components/ui/SplitPaneWorkspace";
import { MapRecordDialog } from "./MapRecordDialog";
import { AnalysisEmpty } from "./AnalysisReview";

type Skill = { key: string; name: string; entries: Entry[] };
const pageSize = 6;
const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();

function recordedSkills(entries: Entry[]) {
  const skills = new Map<string, Skill>();
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const raw of (entry.assessment?.skills ?? "").split(/[,，、;；\n]+/u)) {
      const name = raw.trim();
      const key = normalize(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const skill = skills.get(key) ?? { key, name, entries: [] };
      skill.entries.push(entry);
      skills.set(key, skill);
    }
  }
  return [...skills.values()].sort((a, b) => b.entries.length - a.entries.length || a.name.localeCompare(b.name, "zh-CN"));
}

function evidenceOf(entry: Entry) {
  const assessment = entry.assessment;
  const result: { label: string; evidence: Evidence }[] = [];
  if (assessment) {
    for (const [axis, label] of [["performance", "工作表现实例"], ["potential", "潜力实例"]] as const) {
      const evidence = assessment[axis];
      if (evidence && (evidence.text || evidence.source || evidence.date)) result.push({ label, evidence });
    }
  }
  return result;
}

function SkillRecords({ skill, roleId, periodId }: { skill: Skill; roleId: string; periodId: string }) {
  return <section className="tm-skill-records" aria-label="技能关联记录">
    <h3>{skill.name}</h3><p>{skill.entries.length} 人在本期登记了该技能</p>
    {skill.entries.map(entry => {
      const { employee } = entry;
      const items = evidenceOf(entry);
      const params = new URLSearchParams({ tab: "internal", view: "internal", roleId, periodId, employeeId: employee.id });
      return <article key={employee.id}>
        <header><strong>{employee.name}</strong><span>{employee.position}</span></header>
        {items.length ? <dl>{items.map(({ label, evidence }) => <div key={label}>
          <dt>{label}</dt><dd><ReadableText text={evidence.text || "实例待补"} /><small>
            <span>{evidence.source || "来源待补"}</span>{evidence.date && <time dateTime={evidence.date}>{evidence.date}</time>}
          </small></dd></div>)}</dl> : <p>本次盘点尚未填写实例或来源。</p>}
        <a href={"/talent-map?" + params} aria-label={"查看" + employee.name + "的盘点记录"} onClick={event=>{
          if(event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
          event.preventDefault();openRecord("internal",roleId,{periodId,employeeId:employee.id});
        }}>查看盘点记录</a>
      </article>;
    })}
  </section>;
}

export function SkillEvidence({ view, roleId }: { view: InternalView; roleId: string }) {
  const [search, setSearch] = useState("");
  const [withEvidence, setWithEvidence] = useState(false);
  const query = useMapLocation();
  const detail = query.get("skill") || "";
  const selected = query.get("selectedSkill") || detail;
  const [page, setPage] = useState(1);
  const skills = useMemo(() => recordedSkills(view.entries), [view.entries]);
  const term = normalize(search);
  const visible = skills.flatMap(skill => {
    const entries = skill.entries.filter(entry => {
      const evidence = evidenceOf(entry);
      if (withEvidence && !evidence.some(e => e.evidence.text && e.evidence.source && e.evidence.date)) return false;
      return !term || normalize(skill.name).includes(term) ||
        [entry.employee.name, entry.employee.position, ...evidence.flatMap(e => [e.evidence.source, e.evidence.text])].some(s => normalize(s).includes(term));
    });
    return entries.length ? [{ ...skill, entries }] : [];
  });
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const pageNumber = Math.min(page, pageCount);
  const shown = visible.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);
  const active = shown.find(s => s.key === selected) ?? shown[0];
  const record = visible.find(s => s.key === detail);
  const evidence = active?.entries.flatMap(e=>evidenceOf(e).map(item=>item.evidence)) || [];
  const sources = [...new Set(evidence.map(item=>item.source).filter(Boolean))];
  const latest = evidence.map(item=>item.date).filter(Boolean).sort().at(-1);
  return <div className="tm-skill-view">
    {skills.length>0 && <details className="tc-skill-filters"><summary>筛选技能与证据</summary><div className="tm-map-toolbar">
      <div className="tm-filter-group">
        <label className="tm-choice">查找技能或证据<input type="search" value={search} placeholder="技能、姓名或来源"
          onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
        <label className="tm-choice">证据范围<ChoiceSelect compact aria-label="证据范围" value={withEvidence ? "complete" : "all"}
          options={[{ value: "all", label: "全部记录" }, { value: "complete", label: "有实例、来源及日期" }]}
          onValueChange={next => { setWithEvidence(next === "complete"); setPage(1); }} /></label>
      </div>
    </div></details>}
    {shown.length ? <>
      <SplitPaneWorkspace className="tc-skill-composition" sidebar={
        <MapGraph title={view.frozenTitle} label="岗位技能"
          nodes={shown.map(s=>({id:s.key,title:s.name,metric:String(s.entries.length),detail:"人登记",label:s.name+"，"+s.entries.length+" 人",
            icon:<Layers3 size={16}/>,tone:"info"}))}
          selected={active?.key} onSelect={key=>updateMapLocation({selectedSkill:key},true)}/>}
        detail={active && <aside className="tc-skill-side" aria-label="所选技能证据"><span className="tc-badge-accent">已选技能</span>
          <h3>{active.name}</h3><p><strong>{active.entries.length}</strong> 人登记</p>
          <dl><div><dt>证据来源</dt><dd>{sources.join("、") || "尚未填写来源"}</dd></div>
            <div><dt>关联记录</dt><dd>{evidence.length} 条员工盘点实例</dd></div>
            <div><dt>最近证据日期</dt><dd>{latest || "尚未填写日期"}</dd></div></dl>
          <Button variant="primary" size="small" onClick={()=>selectMapItem("skill",active.key)}>查看关联记录</Button></aside>}/>
        {record && <MapRecordDialog title={record.name+" · 技能证据"} onClose={()=>selectMapItem("skill","")}>
          <SkillRecords skill={record} roleId={roleId} periodId={view.periodId}/></MapRecordDialog>}
      {pageCount > 1 && <Pagination label="技能分页" page={pageNumber} pageCount={pageCount} total={visible.length} onPageChange={setPage} />}
    </> : <AnalysisEmpty icon={skills.length?Search:Network} title={skills.length?"没有符合筛选条件的技能。":"本期尚未登记技能。"}
      action={skills.length?{label:"清除筛选",run:()=>{setSearch("");setWithEvidence(false);setPage(1);}}:
        {label:"查看本期盘点",run:()=>openRecord("internal",roleId,{periodId:view.periodId})}}/>}
  </div>;
}
