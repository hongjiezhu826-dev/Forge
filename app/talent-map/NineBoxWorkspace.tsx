"use client";

import { GripVertical } from "lucide-react";
import { cellOf, columns, levels, nineBoxAxis, nineBoxCells, unassessedTarget } from "../../lib/talent/nineBox";
import { useNineBoxMove } from "./useNineBoxMove";
import { ReadableText } from "../components/ui/ReadableText";
import { CardButton } from "../components/ui/CardButton";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { NineBoxEmployee, NineBoxView } from "../../db/talentMap/nineBox";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Pagination } from "../components/ui/Pagination";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { StatusTag } from "../components/ui/StatusTag";
import { Tab, Tabs as SegmentedControl } from "../components/ui/Tabs";
import { OdometerNumber, SpotlightCard } from "../components/ui/motion/primitives";
import { Field, mapFetch, message } from "./client";
import { MapRecordDialog } from "./MapRecordDialog";
import "./nine-box.css";

const endpoint = "/api/talent-map/nine-box";
const structure = [
  { key:"core", label:"核心人才", description:"潜能发挥度高，工作表现中档或高档" },
  { key:"steady", label:"稳健中坚", description:"潜能发挥度中或低，工作表现中档或高档" },
  { key:"attention", label:"待提升/关注", description:"工作表现低档，含待评估人员" },
] as const;
const pageSize = 12;
const departmentKey = (employee:NineBoxEmployee) => JSON.stringify([employee.centerId,employee.departmentId]);
const organization = (employee:NineBoxEmployee) => [employee.centerName,employee.departmentName].filter(Boolean).join(" / ") || "未分配部门";
const centerLabel = (name:string) => name || "未分配中心";
const departmentLabel = (employee:NineBoxEmployee) => employee.departmentName || "未分配部门";
const normalize = (value:string) => value.normalize("NFKC").trim().toLowerCase();
const percentage = (count:number,total:number) => total ? count / total * 100 : 0;

function groupEmployees(employees:NineBoxEmployee[], keyFor:(employee:NineBoxEmployee)=>string) {
  const groups=new Map<string,NineBoxEmployee[]>();
  for (const employee of employees) {
    const group=keyFor(employee);
    const members=groups.get(group);
    if (members) members.push(employee);
    else groups.set(group,[employee]);
  }
  return groups;
}

function RatingField({label, field, initial, required=false}: {
  label:string; field:string; initial:number|null|undefined; required?:boolean;
}) {
  return <Field label={label}><ChoiceSelect aria-label={label} name={field} defaultValue={initial != null ? String(initial) : ""} required={required} placeholder="未评估"
    options={[{ value: "", label: "未评估" }, ...columns.map(level => ({ value: String(level), label: levels[level] }))]} /></Field>;
}

function AssessmentDialog({employee, canEdit, onClose, onSave}: {
  employee:NineBoxEmployee; canEdit:boolean; onClose:()=>void; onSave:()=>void;
}) {
  const formId = useId();
  const existing=employee.assessment;
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy) return;
    const data=new FormData(event.currentTarget);
    const performance=Number(data.get("performance")) || null;
    const potential=Number(data.get("potential")) || null;
    setBusy(true);
    setProblem("");
    try {
      await mapFetch(endpoint,{employeeId:employee.id,version:existing?.version ?? 0,
        performance,potential,evidence:data.get("evidence")});
      onSave();
    }catch(error){
      setProblem(message(error));
    }finally{
      setBusy(false);
    }
  }
  const currentCell = nineBoxCells.find(box => box.key === cellOf(existing));
  const starBadge = currentCell?.y === 3 ? currentCell.title : "";
  return <MapRecordDialog className="tm-nine-assessment-dialog" title={canEdit?"录入九宫格评估":"查看九宫格评估"} context={<>
    <strong>{employee.name}</strong><span>{employee.employeeNo || "未登记工号"} · {organization(employee)} · {employee.position || "未登记岗位"}</span>
  </>} closeDisabled={busy} onClose={onClose}
    secondary={canEdit && <Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button>}
    primary={canEdit && <Button form={formId} type="submit" variant="primary" loading={busy}>保存评估</Button>}>
    {starBadge && (
      <SpotlightCard tilt className="tm-nine-medal-card" data-medal={currentCell?.x === 3 ? "star" : "growth"}>
        <span className="forge-z-pop-2"><PersonAvatar name={employee.name} size="md" /></span>
        <div className="tm-nine-medal-copy forge-z-pop-1">
          <div>
            <strong>{employee.name}</strong>
            <StatusTag status={currentCell?.x === 3 ? "warning" : "success"}>{starBadge}</StatusTag>
          </div>
          <small>{organization(employee)} · {employee.position || "未登记岗位"}</small>
        </div>
      </SpotlightCard>
    )}
    {canEdit ? <form id={formId} className="tm-nine-form" onSubmit={submit}>
      <div className="tm-nine-filters">
        <RatingField label={nineBoxAxis.horizontal} field="performance" initial={existing?.performance}/>
        <RatingField label={nineBoxAxis.vertical} field="potential" initial={existing?.potential}/>
      </div>
      <Field label="评价依据"><textarea rows={4} maxLength={2000} name="evidence" defaultValue={existing?.evidence ?? ""}/></Field>
      {problem && <p className="tm-error" role="alert">{problem}</p>}
    </form> : existing ? <dl className="tm-nine-evidence">
      <dt>{nineBoxAxis.horizontal}</dt><dd>{existing.performance ? levels[existing.performance] : "未评估"}</dd>
      <dt>{nineBoxAxis.vertical}</dt><dd>{existing.potential ? levels[existing.potential] : "未评估"}</dd>
      <dt className="tm-nine-evidence-label">评价依据</dt><dd className="tm-nine-evidence-text"><ReadableText text={existing.evidence || "未填写"} /></dd>
    </dl> : <p>这位员工还没有九宫格评估。</p>}
    {existing && <p className="tm-nine-meta">最后录入　{existing.recordedBy} · {existing.recordedAt.slice(0,10)}</p>}
  </MapRecordDialog>;
}

export function NineBoxWorkspace({revision=0}: {revision?:number}) {
  const id=useId();
  const rosterHeading=useRef<HTMLHeadingElement>(null);
  const rosterList=useRef<HTMLDivElement>(null);
  const [state,setState]=useState<{data?:NineBoxView;error?:string}>({});
  const [reload,setReload]=useState(0);
  const [department,setDepartment]=useState("");
  const [position,setPosition]=useState("");
  const [search,setSearch]=useState("");
  const [nbDisplayMode,setNbDisplayMode]=useState<"auto"|"dept"|"people">("auto");
  const [cell,setCell]=useState("");
  const [page,setPage]=useState(1);
  const [editing,setEditing]=useState<NineBoxEmployee|null>(null);
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    void mapFetch<NineBoxView>(endpoint,undefined,controller.signal)
      .then(data=>{if(!controller.signal.aborted)setState({data});})
      .catch(error=>{if(!controller.signal.aborted)setState({error:message(error)});});
    return ()=>controller.abort();
  },[revision,reload]);
  const employees=state.data?.employees ?? [];
  const canEdit=state.data?.canEdit ?? false;
  const centers=new Map<string,{value:string;tone:number}>();
  const departments=new Map<string,string>();
  for (const employee of employees) {
    if (!centers.has(employee.centerName)) {
      centers.set(employee.centerName,{
        value:JSON.stringify([employee.centerId || employee.centerName,null]),
        tone:centers.size % 6,
      });
    }
    departments.set(departmentKey(employee),organization(employee));
  }
  const centersByValue=new Map([...centers].map(([name,center])=>[center.value,name]));
  function inScope(employee:NineBoxEmployee,value:string) {
    if (!value) return true;
    const name=centersByValue.get(value);
    return name===undefined ? departmentKey(employee)===value : employee.centerName===name;
  }
  function centerOfScope(value:string,members:NineBoxEmployee[]) {
    const first=members[0];
    return value && first && members.every(employee=>employee.centerName===first.centerName) ? first.centerName : undefined;
  }

  const inDepartment=employees.filter(employee=>inScope(employee,department));
  const selectedCenter=centerOfScope(department,inDepartment);
  const mode=nbDisplayMode==="auto" ? (selectedCenter===undefined ? "dept" : "people") : nbDisplayMode;
  const positions=[...new Set(inDepartment.map(employee=>employee.position).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"zh-CN"));
  const term=normalize(search);
  const matching=employees.filter(employee=>(!position || position===employee.position) &&
    (!term || normalize([employee.name,employee.employeeNo,employee.position].join(" ")).includes(term)));
  const centerCounts=new Map<string,number>();
  for (const employee of matching) {
    centerCounts.set(employee.centerName,(centerCounts.get(employee.centerName) ?? 0)+1);
  }
  const filtered=matching.filter(employee=>inScope(employee,department));
  const { horizontal, vertical } = nineBoxAxis;
  const membersByCell=groupEmployees(filtered,employee=>cellOf(employee.assessment));
  const structureCounts={core:0,steady:0,attention:0};
  for (const { assessment } of filtered) {
    const x=assessment?.performance, y=assessment?.potential;
    if (!x || !y) structureCounts.attention++;
    else structureCounts[x===1 ? "attention" : y===3 ? "core" : "steady"]++;
  }
  const { grid, ...move } = useNineBoxMove(canEdit,(employeeId,assessment)=>{
    setNotice("");
    setState(previous=>previous.data ? { data: {
      ...previous.data,
      employees: previous.data.employees.map(person=>person.id===employeeId ? {...person,assessment} : person),
    }} : previous);
  });
  const visible=cell ? membersByCell.get(cell) ?? [] : filtered;
  const pages=Math.max(1,Math.ceil(visible.length/pageSize));
  const currentPage=Math.min(page,pages);
  const roster=groupEmployees(visible.slice((currentPage-1)*pageSize,currentPage*pageSize),
    employee=>JSON.stringify([employee.centerName,employee.departmentName]));
  useEffect(() => {
    if (rosterList.current) rosterList.current.scrollTop = 0;
  }, [cell, currentPage, department, position, search]);

  function selectCell(value:string) {
    move.clear();
    setNotice("");
    setCell(value);
    setPage(1);
  }
  function edit(person:NineBoxEmployee) {
    if (move.saving) return;
    move.clear();
    setEditing(person);
  }
  function chooseCell(value:string) {
    selectCell(cell===value?"":value);
  }
  function changeDepartment(value:string,nextCell="") {
    const nextScope=employees.filter(employee=>inScope(employee,value));
    if (centerOfScope(value,nextScope)!==selectedCenter) setNbDisplayMode("auto");
    setDepartment(value);
    if (position && !nextScope.some(employee=>employee.position===position)) setPosition("");
    selectCell(nextCell);
  }

  return <section className="tm-nine-box" aria-label="九宫格盘点">
    <header className="tc-analysis-heading">
      <h2>全员九宫格盘点</h2>
      {state.data && <SegmentedControl label="格内展示方式" className="tm-nine-mode" value={mode} contentTransition={false}
        onValueChange={value=>setNbDisplayMode(value==="dept"?"dept":"people")}>
        <Tab value="dept" controls={`${id}-matrix`}>按部门聚合</Tab>
        <Tab value="people" controls={`${id}-matrix`}>成员胶囊</Tab>
      </SegmentedControl>}
    </header>
    {notice && <p role="status">{notice}</p>}
    {state.error ? <p role="alert" className="tm-error">{state.error} <Button size="small" onClick={()=>{setState({});setReload(n=>n+1);}}>重新加载</Button></p>
    : !state.data ? <p role="status">正在读取员工名单…</p>
    : <>
      <section className="tm-nine-surface" aria-label="筛选与分布">
        <div className="tm-nine-centers" role="group" aria-label="中心范围">
          <Button size="small" className="tm-nine-center" aria-pressed={selectedCenter===undefined} onClick={()=>changeDepartment("")}>
            全公司 <span className="tm-nine-center-count">({matching.length})</span>
          </Button>
          {[...centers].filter(([name])=>name).map(([name,center])=><Button key={name} size="small"
            className="tm-nine-center" data-center-tone={center.tone} aria-pressed={selectedCenter===name} onClick={()=>changeDepartment(center.value)}>
            <span className="tm-nine-dot" aria-hidden="true"/><span className="tm-nine-chip-name" title={name}>{name}</span>{" "}
            <span className="tm-nine-center-count">({centerCounts.get(name) ?? 0})</span>
          </Button>)}
        </div>
        <div className="tm-nine-filters">
          <Field label="部门"><ChoiceSelect aria-label="部门" value={department} placeholder="全部部门"
            options={[
              { value: "", label: "全部部门" },
              ...[...centers].map(([name, center]) => ({ value: center.value, label: `${centerLabel(name)}（全部部门）` })),
              ...[...departments].map(([key, name]) => ({ value: key, label: name })),
            ]}
            onValueChange={next => changeDepartment(next)} /></Field>
          <Field label="岗位"><ChoiceSelect aria-label="岗位" value={position} placeholder="全部岗位"
            options={[{ value: "", label: "全部岗位" }, ...positions.map(name => ({ value: name, label: name }))]}
            onValueChange={next => { setPosition(next); selectCell(""); }} /></Field>
          <Field label="搜索员工"><input type="search" value={search} placeholder="姓名或工号" onChange={event=>{setSearch(event.target.value);selectCell("");}}/></Field>
        </div>
        <div className="tm-nine-structure-bar" aria-hidden="true">
          {structure.map(({key})=><span key={key} data-structure={key} style={{flexGrow:structureCounts[key]}}/>)}
        </div>
        <dl className="tm-nine-structure" aria-label="人才结构">
          {structure.map(({key,label,description})=><div key={key} data-structure={key}>
            <dt title={description}><span className="tm-nine-dot" aria-hidden="true"/>{label}</dt>
            <dd><strong><OdometerNumber value={structureCounts[key]} /> 人</strong> · <OdometerNumber value={percentage(structureCounts[key],filtered.length)} decimals={1} suffix="%" /></dd>
          </div>)}
        </dl>
      </section>
      <div className="tm-nine-layout">
        <div className="tm-nine-surface tm-nine-board" id={`${id}-matrix`} ref={grid} role="tabpanel" aria-label="九宫格热力矩阵">
          <div className="tm-nine-axes" role="group" aria-label={`${horizontal}和${vertical}九宫格`}>
            <div className="tm-nine-y-axis" aria-hidden="true">
              <span className="tm-nine-axis-title"><span>↑</span><span className="tm-nine-axis-label">{vertical}</span></span>
              <span>高</span><span>中</span><span>低</span>
            </div>
            <div className="tm-nine-matrix" data-picking={move.picked ? true : undefined}>
              {move.cells.map(box=>{
                const {tone,title,subtitle,key:value}=box;
                const members=membersByCell.get(value) ?? [];
                const groups=mode==="dept" ? [...groupEmployees(members,selectedCenter===undefined
                  ? employee=>employee.centerName : departmentKey)].sort((a,b)=>b[1].length-a[1].length) : [];
                const slotCount=mode==="dept" ? groups.length : members.length;
                const slotsShown=slotCount>4 ? 3 : slotCount;

                return <div className="tm-nine-cell" key={value} data-tone={tone} {...move.dropZone(box)}>
                  <div className="tm-nine-cell-header">
                    <div className="tm-nine-cell-copy"><strong>{title}</strong><span>{subtitle}</span></div>
                    <CardButton className="tm-nine-cell-select" aria-controls={`${id}-roster`} aria-pressed={cell===value}
                      aria-label={`${box.label}，${members.length} 人`} onClick={()=>move.choose(box,()=>chooseCell(value))}>
                      <strong>{members.length}人</strong><span className="tm-nine-cell-percent"> · {percentage(members.length,filtered.length).toFixed(1)}%</span>
                    </CardButton>
                  </div>
                  {members.length ? <div className="tm-nine-slots" data-slots={slotCount}>
                    {mode==="dept" ? groups.slice(0,slotsShown).map(([group,people])=>{
                      const member=people[0];
                      const center=centers.get(member.centerName)!;
                      const label=selectedCenter===undefined ? centerLabel(member.centerName) : departmentLabel(member);
                      const scope=selectedCenter===undefined ? center.value : group;
                      return <Button key={group} className="tm-nine-chip tm-nine-dept" size="small" data-center-tone={center.tone}
                        aria-controls={`${id}-roster`} onClick={()=>{changeDepartment(scope,value);rosterHeading.current?.focus();}}>
                        <span className="tm-nine-dot" aria-hidden="true"/><span className="tm-nine-chip-name" title={label}>{label}</span><strong>{people.length}</strong>
                      </Button>;
                    }) : members.slice(0,slotsShown).map(member=><Button key={member.id} className="tm-nine-chip tm-nine-member" size="small" title={member.name+" · "+departmentLabel(member)} {...move.source(member)}
                      aria-label={`${canEdit?"评估":"查看"} ${member.name} · ${departmentLabel(member)}`} onClick={()=>edit(member)}>
                      <PersonAvatar name={member.name} size="xs"/><strong className="tm-nine-chip-name" title={member.name}>{member.name}</strong>
                      <span className="tm-nine-member-department" title={departmentLabel(member)}>{departmentLabel(member)}</span>
                    </Button>)}
                    {slotCount>4 && <Button className="tm-nine-chip tm-nine-overflow" size="small" aria-controls={`${id}-roster`}
                      onClick={()=>{selectCell(value);rosterHeading.current?.focus();}}>
                      {`+${slotCount - slotsShown} ${mode==="dept"?"部门":"人"} · 全部 →`}
                    </Button>}
                  </div> : <p className="tm-nine-empty">当前范围暂无成员</p>}
                </div>;
              })}
            </div>
            <div className="tm-nine-x-axis" aria-hidden="true">
              <span>{horizontal}低</span><span>{horizontal}中 →</span><span>{horizontal}高</span>
            </div>
          </div>
          <div className="tm-nine-dialog-actions">
            <Button size="small" variant="quiet" className="tm-nine-unassessed" aria-controls={`${id}-roster`}
              aria-pressed={cell==="unassessed"} {...move.dropZone(unassessedTarget)}
              onClick={()=>move.choose(unassessedTarget,()=>chooseCell("unassessed"))}>待评估 {membersByCell.get("unassessed")?.length ?? 0} 人</Button>
            {cell && <Button size="small" variant="secondary" onClick={()=>selectCell("")}>显示全部员工</Button>}
            {canEdit && <div className="tm-nine-feedback">
              {move.error ? <span className="tm-error" role="alert">{move.error}</span> :
                <span role="status">{move.picked ? "请为"+move.picked.name+"选择目标格" : move.status || "拖动员工到目标格，松开即保存"}</span>}
              {move.picked && <Button size="small" variant="quiet" onClick={move.cancel}>取消移动</Button>}
              {move.error && <Button size="small" onClick={()=>{move.clear();setReload(n=>n+1);}}>刷新名单</Button>}
            </div>}

          </div>
        </div>
        <section className="tm-nine-surface tm-nine-roster" id={`${id}-roster`} aria-label="员工名单">
          <h3 ref={rosterHeading} tabIndex={-1}>员工名单 <span>{visible.length} 人</span></h3>
          <div className="tm-nine-roster-list" ref={rosterList} role="region" aria-label="本页员工" tabIndex={visible.length ? 0 : undefined}>
            {visible.length ? [...roster].map(([key,members])=>{
              const employee=members[0];
              const name=centerLabel(employee.centerName);
              return <div className="tm-nine-roster-group" key={key} data-center-tone={centers.get(employee.centerName)!.tone}>
                <h4><span className="tm-nine-dot" aria-hidden="true"/>{name} · {departmentLabel(employee)}</h4>
                <ul className="tm-nine-people">{members.map(person=>{
                  const assessment=person.assessment;
                  const x=assessment?.performance, y=assessment?.potential;
                  const details=`${person.employeeNo || "未登记工号"} · ${person.position || "未登记岗位"}`;
                  return <li key={person.id}>
                    <div className="tm-nine-identity" {...move.source(person)}>
                      <PersonAvatar name={person.name} size="sm"/>
                      <div><strong title={person.name}>{person.name}</strong><span title={details}>{details}</span></div>
                    </div>
                    <StatusTag className="tm-nine-person-rating" status={x && y && x===3?"success":x && y && x===1?"warning":"neutral"}>
                      {x && y ? horizontal+levels[x]+" · "+vertical+levels[y]
                        : x ? horizontal+levels[x]+" · "+vertical+"未评估"
                        : y ? horizontal+"未评估 · "+vertical+levels[y]
                        : "待评估"}
                    </StatusTag>
                    {canEdit && <Button variant="quiet" iconOnly className="tm-nine-grip" aria-label={"移动 "+person.name} aria-pressed={move.picked?.id===person.id}
                      disabled={move.saving} {...move.source(person, true)} onClick={()=>move.pick(person)}>
                      <GripVertical size={16} aria-hidden="true"/>
                    </Button>}
                    {(canEdit || assessment) && <Button size="small" variant="secondary" aria-label={`${canEdit?"评估":"查看"} ${person.name}`}
                      onClick={()=>edit(person)}>{canEdit?"录入评估":"查看依据"}</Button>}
                  </li>;
                })}</ul>
              </div>;
            }) : <p>{employees.length?"当前筛选范围内没有员工。":"当前权限范围内暂无员工。"}</p>}
          </div>
          {pages>1 && <footer className="tm-nine-roster-footer">
            <Pagination label="员工名单分页" page={currentPage} pageCount={pages} total={visible.length} onPageChange={setPage}/>
          </footer>}
        </section>
      </div>
    </>}
    {editing && <AssessmentDialog key={editing.id} employee={editing} canEdit={canEdit} onClose={()=>setEditing(null)}
      onSave={()=>{setEditing(null);setNotice("评估已保存。");setReload(n=>n+1);}}/>}
  </section>;
}
