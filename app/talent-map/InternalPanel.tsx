"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { CardButton } from "../components/ui/CardButton";
import { closeMapRecord } from "./atlasLocation";
import type { SuccessionTask } from "./SuccessionBench";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CalendarPlus, ChevronDown, ChevronRight, ClipboardList, RotateCw, Search, UsersRound } from "lucide-react";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import type { Entry, Grade, InternalView, PersonalAction } from "../../db/talentMap/internalTypes";
import { mapFetch as getData, useCommandKey as useRequestId, useInitialRecordFocus } from "./client";
import { AssessmentForm, Axis, Field, formValues, SuccessionForms, type Values } from "./internalForms";
import { SkillEvidence } from "./SkillEvidence";
import { AnalysisEmpty, AnalysisReviewHeader } from "./AnalysisReview";
import { openRecord, selectMapItem, updateMapLocation, useMapLocation } from "./atlasLocation";
import { MapRecordDialog } from "./MapRecordDialog";
import { NewDepartmentReviewPeriod } from "./NewDepartmentReviewPeriod";
import { ReviewImport } from "./ReviewImport";
import { RecordDisclosure } from "./RecordDisclosure";
import "./internal.css";
import "./internal-record.css";
const endpoint = "/api/talent-map/internal";
const message = (error: unknown) => error instanceof Error ? error.message : "暂时无法完成操作。";
function AbilityHistory({entry}: {entry:Entry}) {
  const items=entry.abilityHistory || [];
  return items.length ? <section className="tc-ability-history" aria-label="能力与潜力盘点依据"><h5>能力与潜力盘点依据</h5>
    <ol>{items.toReversed().map((item,index)=><li key={index}><strong>能力 {item.grade[0]} 档 · 潜力 {item.grade[1]} 档</strong>
      <p>{item.source}</p><small>{item.by} · {item.at.slice(0,10)}</small></li>)}</ol></section> : null;
}
function Detail({
  entry,
  v,
  drop,
  headingRef,
  purpose,
  save
}: {
  entry: Entry;
  v: InternalView;
  drop: Grade | null;
  headingRef?: (element: HTMLHeadingElement | null) => void;
  purpose?: SuccessionTask;
  save: (op: string, d: Values) => void;
}) {
  const a = entry.assessment,
    n = entry.employee;
  if (purpose === "nomination" || purpose === "development" || purpose === "willingness") {
    return <SuccessionForms entry={entry} v={v} save={save} only={purpose}/>;
  }
  return <section className="tm-internal-detail"><h4 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{n.name} · {n.employeeNo || "无工号"}</h4>
 <AbilityHistory entry={entry}/>
 <p>{a?.grade ? "初评 " + a.initial?.join(" / ") + "　当前 " + a.grade.join(" / ") : v.assignedReview
   ? "待部门经理评分" : "待评 · 补证人 " + (a?.owner || "待定") + " · " + (a?.due || "")}　{a?.skills}</p>
 {a?.material && <p>工作表现材料　{a.material.period} · 原始等级 {a.material.raw} · 对应 {a.material.band} 档 · {a.material.source} · {a.material.date}</p>}
 {a && (["performance", "potential"] as const).map((axis, i) => a[axis].text && <div key={axis}><strong>{i ? "潜力" : "工作表现"}实例</strong><ReadableText text={a[axis].text} /><small>{[a[axis].source, a[axis].date].filter(Boolean).join(" · ")}</small></div>)}
 {!v.assignedReview && (!v.published || v.canManage) && !a?.grade && <AssessmentForm entry={entry} v={v} save={save} expanded={purpose === "evidence"} />}
 {a?.grade && v.canManage && <form key={drop?.join() || "grade"} onSubmit={e => save(v.published ? "correct" : "calibrate", formValues(e))}>
 <strong>{v.published ? "追加发布后更正" : "校准位置"}</strong>
 <Axis name="performance" label="工作表现档" values={v.performanceBands} value={drop?.[0] ?? a.grade[0]} /><Axis name="potential" label="潜力档" values={v.potentialBands} value={drop?.[1] ?? a.grade[1]} />
 <Field name="reason" label="调整理由" /><Button type="submit" variant="primary">{v.published ? "追加更正版本" : "确认校准"}</Button></form>}
 {a && a.history.length > 0 && <RecordDisclosure label={`查看初评与调整记录（${a.history.length}）`}><ol>{a.history.map((r, i) => <li key={i}>{r.at.slice(0, 10)} · {r.by} · {r.before?.join("/") ?? "初评"} → {r.after.join("/")} · {r.reason}</li>)}</ol></RecordDisclosure>}
 {purpose !== "evidence" && <SuccessionForms entry={entry} v={v} save={save} />}</section>;
}
type InternalPanelProps = {
  roleId: string;
  roleTitle?: string;
  organization?: string;
  mode?: "record" | "grid" | "skills";
  employeeOnly?: boolean;
  task?: SuccessionTask;
  refreshKey?: number;
  onPeriodChange?: (periodId: string) => void;
  onPeriodReady?: (control: HTMLElement) => void;
  onChooseRole?: () => void;
  initialPeriodId?: string;
  initialRange?: string;
  initialEmployeeId?: string;
  onChange: () => void;
  onTaskSaved?: (op:string) => void;
};
export function InternalPanel(props: InternalPanelProps) {
  const { roleId, initialPeriodId, initialEmployeeId, initialRange } = props;
  return <InternalPeriod key={JSON.stringify([roleId, props.mode, props.task, initialPeriodId, initialEmployeeId, initialRange])} {...props} />;
}
function InternalPeriod({
  roleId,
  roleTitle,
  organization,
  mode = "record",
  employeeOnly = false,
  task,
  refreshKey = 0,
  onPeriodChange,
  onPeriodReady,
  onChooseRole,
  initialPeriodId = "",
  initialRange = "",
  initialEmployeeId = "",
  onChange, onTaskSaved
}: InternalPanelProps) {
  const [period, setPeriod] = useState(initialPeriodId),
    [serial, reload] = useState(0),
    [data, setData] = useState<InternalView | null>(null),
    [problem, setProblem] = useState(""),
    [notice, setNotice] = useState(""),
    [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState(initialEmployeeId),
    [drop, setDrop] = useState<Grade | null>(null),
    [job, setJob] = useState(""),
    [skill, setSkill] = useState(""),
    [since, setSince] = useState("");
  const [personSearch, setPersonSearch] = useState("");
  const [creating,setCreating]=useState(false);
  const [matrixOpen,setMatrixOpen]=useState(false);
  const createLocation = useRef("");
  const createdPeriodFocus=useRef("");
  const refreshingSkills=useRef(false);
  const [rosterLimit,setRosterLimit]=useState(10);
  const [recordCell, setCell] = useState<Grade | null>(null);
  const location = useMapLocation();
  const gridEmployee = location.get("gridEmployee") || "";
  const gridCell = location.get("gridCell") || "";
  const cell:Grade|null = mode === "grid" ? /^[1-3],[1-3]$/.test(gridCell) ? [Number(gridCell[0]),Number(gridCell[2])] : null : recordCell;
  const request = useRequestId();
  const focusRecord = useInitialRecordFocus();
  useEffect(() => {
    const controller = new AbortController();
    getData<InternalView>(endpoint + "?" + new URLSearchParams({
      roleId,
      periodId: period, period: initialRange
    }), undefined, controller.signal).then(r => {
      if (!controller.signal.aborted) {
        setData(r);
        if (refreshingSkills.current) {refreshingSkills.current=false;setNotice("已从本期员工盘点记录重新提取技能。");}
      }
    }).catch(e => {
      if (!controller.signal.aborted) {
        setData(null);
        setProblem(message(e));
      }
    });
    return () => controller.abort();
  }, [roleId, period, initialRange, serial, refreshKey]);
  async function save(op: string, d: Values) {
    if (!data || saving) return false;
    setSaving(true);
    setProblem("");
    try {
      const r = await getData<{
        periodId: string;
      }>(endpoint, request({
        op,
        roleId,
        periodId: data.periodId,
        version: data.version,
        ...d
      }));
      if (task) { onChange(); closeMapRecord(); onTaskSaved?.(op); return true; }
      if (op==="import" || op==="importAbility") {
        setNotice(op==="importAbility" ? "已保存本期能力与潜力盘点，可在员工记录中查看依据。" : "本期员工的工作表现材料已保存。");
        if (mode==="grid") updateMapLocation({gridAxis:op==="importAbility"?"ability":"performance",gridCell:"",gridEmployee:""},true);
      }
      setData(null);
      setPeriod(r.periodId);
      setDrop(null);
      reload(x => x + 1);
      onChange();
      return true;
    } catch (e) {
      setProblem(message(e));
      return false;
    } finally {
      setSaving(false);
    }
  }
  const entries = data?.entries ?? [];
  const attached = data?.periods.some(period => period.id === data.periodId && period.attached);
  const scoresPending = data?.assignedReview && entries.some(entry => !entry.assessment?.grade);
  function openLaunch() {
    setProblem("");
    createLocation.current = window.location.search;
    setCreating(true);
  }
  function onDispatched(periodId: string) {
    setCreating(false);
    setNotice("部门盘点评分待办已发送。");
    setSelected("");
    setPersonSearch("");
    setRosterLimit(10);
    setData(null);
    setPeriod(periodId);
    setDrop(null);
    if (mode === "record") createdPeriodFocus.current = periodId;
    else if (window.location.search === createLocation.current) onPeriodChange?.(periodId);
    onChange();
  }
  const launch = creating && data?.canManage && <NewDepartmentReviewPeriod roleId={roleId}
    onClose={() => setCreating(false)} onCreated={onDispatched} />;
  const axis=location.get("gridAxis");
  const abilityGrid=mode==="grid" && (axis==="ability" || axis!=="performance" && (entries.some(e=>e.abilityHistory?.length) || !entries.some(e=>e.assessment?.grade)));
  const horizontal=abilityGrid ? "能力" : "工作表现";
  const entryGrade=(entry:Entry)=>abilityGrid ? entry.abilityHistory?.at(-1)?.grade : entry.assessment?.grade;
  const done = entries.filter(e => entryGrade(e)).length;
  const show = entries.filter(e => (!job || e.employee.position === job) && (!skill || e.assessment?.skills.includes(skill)) && (!since || (abilityGrid
    ? e.abilityHistory?.some(item=>item.at.slice(0,10)>=since)
    : [e.assessment?.potential.date, e.assessment?.performance.date].some(d => d && d >= since))));
  const person = show.find(e => e.employee.id === (mode === "grid" ? gridEmployee : selected));
  const cellMembers = cell ? show.filter(e=>entryGrade(e)?.join(",")===cell.join(",")) : [];
  function choose(id: string, grade: Grade | null = null) {
    setSelected(id);
    setDrop(grade);
    if (mode==="grid" && (id || gridEmployee)) selectMapItem("gridEmployee",id);
  }
  const matrix = data && (
mode==="grid" || show.some(entry=>entryGrade(entry)) ? <section className="atlas-matrix"><h4>{horizontal}与潜力</h4>
 <div className="atlas-matrix-axes"><p>横轴 · {horizontal}　{abilityGrid?"低 / 中 / 高":data.performanceBands.join(" / ")}</p><p>纵轴 · 潜力　{abilityGrid?"低 / 中 / 高":data.potentialBands.join(" / ")}</p></div>
 <div className="tm-internal-grid" aria-label={horizontal+"和潜力九宫格"}>{[3, 2, 1].flatMap(y => [1, 2, 3].map(x => {
    const members = show.filter(e => {const grade=entryGrade(e);return grade?.[0] === x && grade[1] === y;});
    const active = cell?.[0] === x && cell[1] === y;
    return <div key={x + "-" + y} data-active={active || undefined} data-performance={x} data-potential={y} onDragOver={e => e.preventDefault()} onDrop={e => {
            e.preventDefault();
            const id = e.dataTransfer.getData("text/plain");
            if (!abilityGrid && data.canManage && !data.published && show.some(v => v.employee.id === id && v.assessment?.grade)) choose(id, [x, y]);
          }}><CardButton type="button" className="tm-cell-heading" aria-pressed={active} aria-label={`${horizontal} ${x} · 潜力 ${y}，${members.length} 人`}
            onClick={() => { if(mode==="grid") selectMapItem("gridCell",x+","+y); else {setCell([x,y]);choose(members[0]?.employee.id ?? "");} }}>
            <strong>{x} × {y}</strong><span data-populated={members.length>0 || undefined}>{members.length} 人</span></CardButton>
 {members.map(e => <CardButton key={e.employee.id} className="tc-grid-person" aria-label={e.employee.name+" · "+e.employee.employeeNo} aria-pressed={(mode==="grid" ? gridEmployee : selected) === e.employee.id} draggable={!abilityGrid && data.canManage && !data.published} onDragStart={ev => ev.dataTransfer.setData("text/plain", e.employee.id)} onClick={() => { setCell([x, y]); choose(e.employee.id); }}><i aria-hidden="true">{Array.from(e.employee.name)[0]}</i>{e.employee.name}</CardButton>)}</div>;
          }))}</div>
 {mode!=="grid" && cell && !cellMembers.length && <p role="status">当前筛选下，工作表现 {cell[0]} 档、潜力 {cell[1]} 档暂无人员。</p>}</section> :
 <p role="status">{done?"当前筛选下没有已评人员。":"本期暂无已评人员。"}</p>
  );
  const detail = data && person && <Detail key={person.employee.id + data.version} entry={person} v={data} drop={drop}
    headingRef={person.employee.id===initialEmployeeId && (!initialPeriodId || initialPeriodId===data.periodId) ? focusRecord : undefined}
    save={(op,d)=>save(op,{...d,employeeId:person.employee.id})}/>;
  if (data && initialEmployeeId && selected === initialEmployeeId && !entries.some(entry => entry.employee.id === initialEmployeeId)) {
    return <section className="tm-internal" aria-label="内部盘点"><h3>内部盘点与继任</h3><p role="status">本期可见名单中没有这名员工。</p></section>;
  }
  if (task && data && data.periodId) {
    const roster = data.entries.filter(entry => {
      if (task === "nomination") return !data.published && !entry.nomination;
      if (task === "development") return Boolean(entry.nomination);
      if (task === "willingness") return data.canManage && entry.nomination &&
        (!entry.nomination.confirmedOn || !["yes","no"].includes(entry.nomination.willingness));
      return true;
    });
    const target = roster.find(row => row.employee.id === selected) ?? (roster.length === 1 ? roster[0] : null);
    const matching = roster.filter(({employee}) => [employee.name, employee.employeeNo, employee.position]
      .some(value => value.toLocaleLowerCase().includes(personSearch.trim().toLocaleLowerCase())));
    return <section className="tm-task-workspace" aria-label="继任办理表单">
      {problem && <p role="alert">{problem}</p>}
      {target ? <>
        <header><div><strong>{target.employee.name}</strong><small>{[target.employee.position, target.employee.employeeNo].filter(Boolean).join(" · ")}</small></div>
          {roster.length > 1 && <Button size="small" variant="quiet" type="button" onClick={() => { setSelected(""); setPersonSearch(""); }}>更换人选</Button>}</header>
        <fieldset disabled={saving}><Detail key={target.employee.id} entry={target} v={data} purpose={task} drop={null}
          save={(op,values) => save(op,{...values, employeeId:target.employee.id})}/></fieldset>
      </> : roster.length ? <>
        <h3>选择人选</h3>
        {roster.length > 5 && <label>查找员工<input type="search" value={personSearch} onChange={e=>setPersonSearch(e.target.value)} placeholder="姓名、工号或岗位"/></label>}
        <ul>{matching.map(({employee})=><li key={employee.id}><CardButton type="button" onClick={()=>setSelected(employee.id)}>
          <strong>{employee.name}</strong><span>{[employee.position, employee.employeeNo].filter(Boolean).join(" · ")}</span></CardButton></li>)}</ul>
        {!matching.length && <p role="status">没有匹配的员工。</p>}
      </> : <p role="status">{task === "nomination" ? "当前名单没有尚待提名的员工。" : task === "development" ? "先登记继任人选，再安排发展行动。" : task === "willingness" ? "当前范围内没有需要核实意愿的人选。" : "本期没有可查看的参评员工。"}</p>}
    </section>;
  }
  if(employeeOnly && data && detail) return <div className="tm-internal"><fieldset className="tm-internal-content" disabled={saving}>
    {problem && <p role="alert">{problem}</p>}{detail}</fieldset></div>;
  if (mode==="record" && data) {
    const newPeriod=data.canManage && <Button variant={data.periods.length ? "secondary" : "primary"} size={data.periods.length ? "small" : "medium"}
      icon={<CalendarPlus size={15}/>} onClick={openLaunch}>新建部门盘点周期</Button>;
    const current=data.periods.find(p=>p.id===data.periodId);
    const term=personSearch.trim().toLocaleLowerCase();
    const roster=show.filter(({employee})=>[employee.name,employee.employeeNo,employee.position].some(value=>value.toLocaleLowerCase().includes(term)));
    const visibleRoster=roster.slice(0,rosterLimit);
    if(person && roster.includes(person) && !visibleRoster.includes(person)) visibleRoster.push(person);
    return <section className="tm-internal tm-review-record" aria-label="内部盘点">
      {notice && <p role="status">{notice}</p>}
      {problem && !creating && <p role="alert">{problem} <Button size="small" onClick={()=>{setProblem("");reload(n=>n+1);}}>刷新资料</Button></p>}
      <fieldset className="tm-internal-content" disabled={saving}>
        {data.periods.length ? <header className="tm-review-toolbar">
          {data.periods.length===1 && current ? <div className="tm-review-current-period"><span>部门盘点周期</span><strong>{current.label}</strong></div> :
            <label>部门盘点周期<ChoiceSelect compact aria-label="部门盘点周期" value={data.periodId} placeholder="选择周期"
              options={data.periods.map(p=>({value:p.id,label:p.label,detail:p.attached?undefined:"本岗位尚未加入"}))}
              onValueChange={next=>{
                setData(null);setPeriod(next);onPeriodChange?.(next);choose("");setPersonSearch("");setRosterLimit(10);
              }}/></label>}
          {newPeriod}
        </header> : <div className="tm-review-start"><h3>本部门尚无盘点周期</h3>
          {newPeriod}</div>}
        {!!data.periods.length && !data.periodId && <p className="tm-review-select-hint" role="status">请选择一个部门盘点周期。</p>}
        {data.periodId && !attached && <section className="tm-review-attach"><h3>本岗位尚未加入所选周期</h3>
          {data.canManage && <form onSubmit={event=>save("attach",formValues(event))}>
            <Field name="nextLevel" label="本岗位约定的下一层职责"/><Button type="submit">将本岗位加入当期盘点</Button>
          </form>}</section>}
        {attached && <>
          <div className="tm-review-cycle-summary"><strong>{data.published ? "已发布" : scoresPending ? "待部门经理评分" : "校准中"}</strong>
            <span>参评 {entries.length} 人 · 已评 {done} 人 · 待评 {entries.length-done} 人</span>
            {data.published && <span>{data.publishedBy} · {data.publishedAt.slice(0,10)}</span>}
            {data.nextLevel && <div className="tm-review-responsibilities"><strong>下一层职责</strong><ReadableText text={data.nextLevel} /></div>}
          </div>
          <section className="tm-review-roster" aria-label="参评员工">
            <h3 tabIndex={-1} ref={heading=>{
              if(heading && createdPeriodFocus.current===data.periodId && !heading.closest("[inert]")){
                createdPeriodFocus.current="";heading.focus({preventScroll:true});
              }
            }}>参评员工</h3>
            {entries.length>6 && <label className="tm-roster-search">查找参评员工<input type="search" value={personSearch} placeholder="姓名、工号或岗位"
              onChange={event=>{setPersonSearch(event.target.value);setRosterLimit(10);}}/></label>}
            {!!entries.length && <RecordDisclosure className="tm-review-filter" label="筛选参评员工">
              <div className="tm-internal-filters">
                {new Set(entries.map(e=>e.employee.position).filter(Boolean)).size>1 && <label>员工岗位<ChoiceSelect compact aria-label="员工岗位" value={job} placeholder="全部岗位"
                  options={[{value:"",label:"全部岗位"},...[...new Set(entries.map(e=>e.employee.position).filter(Boolean))].map(p=>({value:p,label:p}))]}
                  onValueChange={setJob}/></label>}
                <label>技能<input value={skill} onChange={e=>setSkill(e.target.value)}/></label>
                <label>证据日期自<DateInput type="date" value={since} onValueChange={setSince}/></label>
              </div>
            </RecordDisclosure>}
            <ul>{visibleRoster.map(row=>{
              const employee=row.employee, name=employee.name+" · "+(employee.employeeNo || "无工号");
              return <li key={employee.id}><CardButton type="button" className="tm-review-person" aria-label={name} aria-expanded={person?.employee.id===employee.id}
                onClick={()=>choose(person?.employee.id===employee.id ? "" : employee.id)}>
                <span><strong>{name}</strong>{employee.position && <small>{employee.position}</small>}</span>
                <span className="tm-review-person-state">{row.assessment?.grade ? "已评" : "待评"}</span><ChevronDown size={15} aria-hidden="true"/>
              </CardButton>{person?.employee.id===employee.id && detail}</li>;
            })}</ul>
            {!roster.length && <p role="status">{entries.length?"没有符合筛选条件的员工。":"本期暂无可查看的参评员工。"}</p>}
            {roster.length>visibleRoster.length && <Button size="small" variant="quiet" onClick={()=>setRosterLimit(n=>n+10)}>显示更多员工</Button>}
          </section>
          <div className="tm-review-tools">
            <RecordDisclosure label="本期岗位快照">
              <p>{[data.frozenDepartment,data.frozenTitle].filter(Boolean).join(" / ")}</p>
              {data.standard && <><strong>本期岗位要求</strong><ReadableText text={data.standard} /></>}
            </RecordDisclosure>
            {done>0 && <RecordDisclosure expanded={matrixOpen} onExpandedChange={setMatrixOpen} label="查看工作表现与潜力九宫格">
              {matrixOpen && matrix}
            </RecordDisclosure>}
            {data.canManage && !data.published && <ReviewImport key={data.periodId} view={data} roleId={roleId} save={save} saveError={problem}/>}
          </div>
          {!data.published && !scoresPending && (data.canSign || data.canManage) && <div className="tm-internal-footer">
            {data.canSign && <Button onClick={()=>save("confirm",{})}>确认本岗位校准结果</Button>}
            {data.canManage && <Button onClick={()=>save("publish",{})}>发布本岗位盘点快照</Button>}
          </div>}
        </>}
      </fieldset>
      {launch}
    </section>;
  }
  const retry=()=>{setProblem("");reload(n=>n+1);};
  if (!data) return <section className="tm-internal tm-analysis-loading" aria-label="内部盘点">
    {problem ? <><p role="alert">{problem}</p><Button variant="secondary" size="small" onClick={retry}>刷新资料</Button>
      {mode!=="record" && (initialPeriodId || initialRange) && onPeriodChange &&
        <Button size="small" variant="quiet" onClick={()=>onPeriodChange("")}>返回可用周期</Button>}</> :
      <p role="status">正在读取盘点资料…</p>}
  </section>;
  const manage=()=>openRecord("internal",roleId,{periodId:data.periodId || undefined});
  const clearFilters=()=>{setJob("");setSkill("");setSince("");setCell(null);};
  const positions=[...new Set(entries.map(entry=>entry.employee.position).filter(Boolean))];
  const pending=show.filter(entry=>!entryGrade(entry));
  const editTools=!data.published && !scoresPending && (data.canManage || data.canSign);
  return <section className="tm-internal tm-analysis-review" aria-label="内部盘点">
    {notice && <p role="status" className="tc-import-notice">{notice}</p>}
    {problem && !creating && <p role="alert">{problem} <Button size="small" variant="quiet" onClick={retry}>刷新资料</Button></p>}
    <fieldset disabled={saving} className="tm-internal-content">
      <AnalysisReviewHeader view={data} title={roleTitle} organization={organization} onChooseRole={onChooseRole}
        action={attached && (mode==="skills" ? <Button size="small" icon={<RotateCw size={14}/>} onClick={()=>{refreshingSkills.current=true;setNotice("");retry();}}>重新提取</Button> :
          data.canManage && !data.published ? <ReviewImport view={data} roleId={roleId} save={save} saveError={problem}/> : undefined)}
        onPeriodReady={onPeriodReady} onManage={manage} onCreate={openLaunch} onPeriod={id=>{
          onPeriodChange?.(id);setData(null);setPeriod(id);setSelected("");setDrop(null);setCell(null);
        }}/>
      {attached && (mode==="skills" ? <SkillEvidence key={data.periodId} view={data} roleId={roleId}/> : <>
        <label className="tc-grid-axis">盘点口径<ChoiceSelect compact aria-label="盘点口径" value={abilityGrid?"ability":"performance"}
          options={[{value:"ability",label:"能力 × 潜力"},{value:"performance",label:"工作表现 × 潜力"}]}
          onValueChange={next=>updateMapLocation({gridAxis:next,gridCell:"",gridEmployee:""})}/></label>
        <dl className="tm-analysis-counts" aria-label="本期参评情况">
          <div><dt>参评员工</dt><dd>{entries.length}<small>人</small></dd></div>
          <div data-count="evaluated"><dt>已评</dt><dd>{done}<small>人</small></dd></div>
          <div data-count="pending"><dt>待评</dt><dd>{entries.length-done}<small>人</small></dd></div>
        </dl>
        {!entries.length ? <AnalysisEmpty icon={UsersRound} title="本期暂无可见的参评员工"
          action={data.canManage ? {label:"查看本期安排",run:manage} : onChooseRole?{label:"选择其他岗位",run:onChooseRole}:undefined}/> :
          <>
            <div className="tm-internal-filters tm-analysis-employee-filters" role="group" aria-label="筛选参评员工">
              {positions.length>1 && <label><span>员工岗位</span><ChoiceSelect compact aria-label="员工岗位" value={job} placeholder="全部岗位"
                options={[{value:"",label:"全部岗位"},...positions.map(position=>({value:position,label:position}))]}
                onValueChange={setJob}/></label>}
              <label><span>技能</span><input value={skill} placeholder="技能关键词" onChange={e=>setSkill(e.target.value)}/></label>
              <label><span>证据日期自</span><DateInput type="date" value={since} onValueChange={setSince}/></label>
              {(job || skill || since) && <Button size="small" variant="quiet" onClick={clearFilters}>清除员工筛选</Button>}
            </div>
            {!show.length ? <AnalysisEmpty icon={Search} title="没有符合筛选条件的员工" description="可调整员工岗位、技能关键词或证据日期。"/> :
              <>
                {matrix}
                {!show.some(entry=>entryGrade(entry)) &&
                  <div className="tm-analysis-awaiting"><strong>{done?"当前筛选下没有已评人员。":"本期暂无已评人员。"}</strong></div>}
                {pending.length>0 && <section className="tm-analysis-pending" aria-label="待评名单">
                  <h4>待评名单 <span>{pending.length} 人</span></h4><ul>{pending.map(({employee,assessment})=><li key={employee.id}>
                    <CardButton type="button" onClick={()=>choose(employee.id)}><span><strong>{employee.name}</strong><small>{[employee.position,employee.employeeNo].filter(Boolean).join(" · ")}</small></span>
                      <span>{[assessment?.owner,assessment?.due].filter(Boolean).join(" · ")} <ChevronRight aria-hidden="true" size={14}/></span>
                    </CardButton></li>)}</ul>
                </section>}
              </>}
          </>}
        {editTools && <div className="tm-analysis-management">
          <div className="tm-internal-footer">
            {data.canSign && <Button size="small" variant="secondary" onClick={()=>save("confirm",{})}>确认本岗位校准结果</Button>}
            {data.canManage && <Button size="small" variant="secondary" onClick={()=>save("publish",{})}>发布本岗位盘点快照</Button>}
          </div>
        </div>}
        {cell && !gridEmployee && <MapRecordDialog title={`${horizontal} ${cell[0]} · 潜力 ${cell[1]} 档`} context={<span>{data.frozenTitle} · {data.periods.find(p=>p.id===data.periodId)?.label}</span>}
          onClose={()=>selectMapItem("gridCell","")}>
          {cellMembers.length ? <><p>共 {cellMembers.length} 人</p>
            <ul className="tc-cell-people">{cellMembers.map(({employee})=><li key={employee.id}><CardButton type="button" aria-label={employee.name+" · "+employee.employeeNo} onClick={()=>choose(employee.id)}>
              <span><strong>{employee.name}</strong><small>{[employee.position,employee.employeeNo].filter(Boolean).join(" · ")}</small></span><ArrowRight size={14}/></CardButton></li>)}</ul></> :
            <div className="tc-empty"><UsersRound size={22}/><h4>该格暂无人员</h4></div>}
        </MapRecordDialog>}
        {detail && <MapRecordDialog title="员工盘点记录" onClose={()=>selectMapItem("gridEmployee","")}><div className="tm-internal">
          <fieldset disabled={saving} className="tm-internal-content">{problem && <p role="alert">{problem}</p>}{abilityGrid && person ? <>
            <h3>{person.employee.name} · {person.employee.employeeNo}</h3>
            {person.abilityHistory?.length ? <AbilityHistory entry={person}/> : <p>本期还没有该员工的能力盘点记录。</p>}
            <Button size="small" onClick={()=>openRecord("internal",roleId,{employeeId:person.employee.id,periodId:data.periodId})}>查看员工完整盘点记录</Button></> : detail}</fieldset>
        </div></MapRecordDialog>}
      </>)}
    </fieldset>
    {launch}
  </section>;
}
export function InternalPersonalActions({onChange,refreshKey=0,readOnly=false}: {onChange?:()=>void;refreshKey?:number;readOnly?:boolean} = {}) {
  const [items, setItems] = useState<PersonalAction[] | null>(null),
    [error, setError] = useState(""),
    [revision, refresh] = useState(0),
    [busy, setBusy] = useState(false);
  const request = useRequestId();
  const actionFormId = useId();
  const activeId=useMapLocation().get("actionId");
  const active=items?.find(item=>item.id===activeId);
  const canSubmit = active && !active.signedAt && !readOnly;
  const closeAction = () => selectMapItem("actionId","");
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  useEffect(() => {
    const abort = new AbortController();
    getData<PersonalAction[]>(endpoint + "?personal=1", undefined, abort.signal).then(rows => {
      if (!abort.signal.aborted) {setItems(rows);setError("");}
    }).catch(e => {
      if (!abort.signal.aborted) setError(message(e));
    });
    return () => abort.abort();
  }, [revision,refreshKey]);
  async function submit(item: PersonalAction, evidence: string) {
    setBusy(true);
    setError("");
    try {
      await getData(endpoint, request({
        op: "personalSubmit",
        roleId: item.roleId,
        periodId: item.periodId,
        actionId: item.id,
        version: item.version,
        evidence
      }));
      selectMapItem("actionId","");
      setDrafts(previous=>{const next={...previous};delete next[item.id];return next;});
      if (onChange) onChange(); else refresh(n => n + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return <section className="tc-my-actions" aria-label="个人发展行动"><header className="tc-action-header"><div><h3>我的发展行动</h3></div></header>{error && <p role="alert">{error} <Button size="small" variant="quiet" onClick={() => {
        setError("");
        refresh(n => n + 1);
      }}>刷新</Button></p>}
 {!items && !error && <p role="status">正在读取发展行动…</p>}
 {items?.length === 0 && !error && <div className="tc-empty"><ClipboardList size={23}/><h4>暂无已沟通的发展行动</h4></div>}
 <div className="tc-action-list">{items?.map(a => <article className="tc-action-row" key={a.id} data-done={Boolean(a.signedAt)}>
   <i className="tc-action-mark" aria-hidden="true"/><div><strong>{a.task}</strong><small>负责人 {a.assignee} · 验收经理 {a.reviewer}</small></div>
   <span className="tc-action-state" data-open={!a.signedAt}>{a.signedAt?"已验收":a.evidence?"待验收":"进行中"}</span><time dateTime={a.due}>{a.due}</time>
   <Button size="small" variant="quiet" type="button" aria-label={"查看行动 "+a.task} className="tc-text-action" onClick={()=>selectMapItem("actionId",a.id)}>查看<ArrowRight size={14}/></Button></article>)}</div>
 {activeId && items && !active && <p role="status">该行动不存在或不在当前账号的可见范围。</p>}
 {active && <MapRecordDialog title={active.task} onClose={closeAction} closeDisabled={busy}
   secondary={canSubmit && <Button variant="secondary" disabled={busy} onClick={closeAction}>取消</Button>}
   primary={canSubmit && <Button form={actionFormId} type="submit" variant="primary" loading={busy}>提交验收</Button>}><div className="tm-internal">
   <p>负责人 {active.assignee} · 验收经理 {active.reviewer} · 到期 {active.due}</p><div><strong>验收要求</strong><ReadableText text={active.acceptance} /></div>
   {error && <p role="alert">{error}</p>}
   {active.signedAt ? <div>已于 {active.signedAt.slice(0,10)} 验收<ReadableText text={active.evidence} /></div> : readOnly ? <ReadableText text={active.evidence || "暂无验收证据"} /> : <form id={actionFormId} onSubmit={e=>{e.preventDefault();void submit(active,drafts[active.id]??active.evidence);}}>
     <label>我的完成情况与验收证据<textarea required value={drafts[active.id]??active.evidence??""} onChange={e=>setDrafts({...drafts,[active.id]:e.target.value})}/></label>
   </form>}</div></MapRecordDialog>}</section>;
}
