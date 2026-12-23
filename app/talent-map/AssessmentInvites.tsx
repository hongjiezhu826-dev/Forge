"use client";
import { DateInput } from "../components/ui/DateInput";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type { AssessmentRecipient } from "../../db/talentMap/assessmentInvites";
import { Button } from "../components/ui/Button";
import { ChoiceSelect, type ChoiceOption } from "../components/ui/ChoiceSelect";
import { Drawer, OverlayBody, OverlayFooter, OverlayHeader } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { mapFetch, message } from "./client";
import "./assessment-invites.css";

const endpoint = "/api/talent-map/internal";
const deliveryLabels = {
  unverified: "身份无法核实", ready: "可发送", unbound: "飞书未绑定或已停用", muted: "飞书通知已关闭", pending: "飞书排队中",
  sending: "飞书发送中", sent: "飞书已受理", skipped: "飞书未发送", failed: "飞书发送失败", unknown: "飞书结果待核",
  taskUnknown: "站内待办已建，飞书结果待核",
};

function organizationUnits(units: {parent: string; id: string; name: string}[], emptyLabel: string) {
  // 仅当同一上级下的名称唯一对应一个编号，才将未编号的档案归入该组织。
  const byName = new Map<string, Set<string>>();
  for (const {parent,id,name} of units) {
    if (!id || !name) continue;
    const key = JSON.stringify([parent,name]);
    if (!byName.has(key)) byName.set(key,new Set());
    byName.get(key)!.add(id);
  }
  return units.map(({parent,id,name}) => {
    const ids = byName.get(JSON.stringify([parent,name]));
    const resolved = id || (ids?.size === 1 ? [...ids][0] : "");
    const suffix = (ids && ids.size > 1) || (!name && id) ? `（${id || "未编号"}）` : "";
    return {value:JSON.stringify([parent,resolved,resolved ? "" : name]),label:(name || emptyLabel) + suffix};
  });
}

function roster(people: AssessmentRecipient[]) {
  const centers = organizationUnits(people.map(p => ({parent:"",id:p.centerId,name:p.centerName.trim()})), "未填中心");
  const departments = organizationUnits(people.map((p,i) => ({
    parent:centers[i].value,id:p.departmentId,name:p.department.trim(),
  })), "未填部门");
  return people.map((p,i) => ({...p,center:centers[i],unit:departments[i]}));
}

const canInvite = (p: AssessmentRecipient) => p.channel !== null && p.status !== "pending";
const taskOnly = (p: AssessmentRecipient) => p.channel === "task" && (p.delivery === "unbound" || p.delivery === "muted");
const verifyIdentity = "请核对员工档案和飞书通讯录";

function deliveryState(p: AssessmentRecipient) {
  if (!p.channel) return "unverified";
  // 通讯录明确拒收时邀请已取消。仍待完成的失败记录无法确定飞书是否已受理。
  if (p.status === "pending" && p.delivery === "failed") return p.channel === "task" ? "taskUnknown" : "unknown";
  return p.delivery;
}

function deliveryHint(p: AssessmentRecipient) {
  const state = deliveryState(p);
  const label = deliveryLabels[state];
  if (state === "unverified") return verifyIdentity;
  if (taskOnly(p)) return label + "，仅发待办";
  if (state === "ready") return p.channel === "directory" ? "飞书邀请" : "站内待办和飞书";
  if (state === "unknown" || state === "taskUnknown") return label + "，请核对回执";
  if (state === "failed" || state === "skipped")
    return label + (p.status === "pending" ? "，请核对回执和站内待办" : "，可重新邀请");
  return label;
}

function summarize(list: AssessmentRecipient[], selected: Set<string>) {
  const counts = new Map<keyof typeof deliveryLabels,number>();
  const reasons = new Map<string,number>();
  let missing = selected.size, tasks = 0, only = 0, warning = false;
  for (const person of list) {
    if (!selected.has(person.id)) continue;
    const state = deliveryState(person);
    if (["unverified","failed","skipped","unknown","taskUnknown"].includes(state)) warning = true;
    else if (person.status !== "pending") continue;
    missing--;
    if (person.channel === "task" && person.status === "pending") tasks++;
    if (taskOnly(person)) {
      only++;
      const reason = deliveryLabels[state];
      reasons.set(reason,(reasons.get(reason) ?? 0) + 1);
    } else counts.set(state,(counts.get(state) ?? 0) + 1);
  }
  const allTasks = tasks === selected.size;
  const details = [...counts].map(([state,n]) => allTasks && state === "sent"
    ? `飞书已发送 ${n} 人（已受理）` : `${deliveryLabels[state]} ${n} 人`);
  if (only) {
    const why = [...reasons].map(([label,n]) => `${label} ${n} 人`).join("、");
    details.push(`仅发待办 ${only} 人（${why}）`);
  }
  if (missing) details.push(`${missing} 人未确认邀请，请刷新后核对`);
  if (counts.has("unverified")) details.push(verifyIdentity);
  else if (warning) details.push("请核对名单中的投递情况");
  else if (!missing && (counts.has("pending") || counts.has("sending"))) details.push("请稍后刷新查看结果");
  return {title:`${allTasks ? "已发待办" : "已发起邀请"}（${selected.size}）`, text:details.join(" · "), warning:warning || missing > 0};
}

export function AssessmentInvites({onClose}: {onClose: () => void}) {
  const [people, setPeople] = useState<ReturnType<typeof roster>>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [center, setCenter] = useState("");
  const [department, setDepartment] = useState("");
  const [search, setSearch] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [request, setRequest] = useState<"load" | "send" | null>("load");
  const busy = request !== null;
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<ReturnType<typeof summarize>>();

  const [revision,setRevision] = useState(0);
  function choose(ids = new Set<string>()) {
    setSelected(ids);
    setError("");
    setReceipt(undefined);
  }
  function refresh() {
    choose();
    setRequest("load");
    setRevision(value => value + 1);
  }
  function updateList(list: AssessmentRecipient[]) {
    const rows = roster(list);
    setPeople(rows);
    if (!rows.length) setSearch("");
    setCenter(current => rows.some(p => p.center.value === current) ? current : "");
    setDepartment(current => rows.some(p => p.unit.value === current) ? current : "");
  }
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    mapFetch<AssessmentRecipient[]>(endpoint + "?assessmentRecipients=1", undefined, signal)
      .then(list => { if (!signal.aborted) updateList(list); })
      .catch(err => {
        if (!signal.aborted) {
          setPeople([]);
          setError(message(err));
        }
      })
      .finally(() => { if (!signal.aborted) setRequest(null); });
    return () => controller.abort();
  }, [revision]);

  const centers = new Map<string,ChoiceOption>();
  const departments = new Map<string,ChoiceOption>();
  const keyword = search.trim().toLowerCase();
  const visible = people.filter(person => {
    centers.set(person.center.value,person.center);
    if (center && person.center.value !== center) return false;
    const {value,label} = person.unit;
    departments.set(value,{value,label: center ? label : `${person.center.label} / ${label}`});
    return (!department || value === department) &&
      [person.name,person.employeeNo,person.centerName,person.department,person.position]
        .some(field => field.toLowerCase().includes(keyword));
  });
  const eligible = visible.filter(canInvite);
  const chosen = eligible.filter(p => selected.has(p.id));
  const all = chosen.length > 0 && chosen.length === eligible.length;
  const only = chosen.filter(taskOnly).length;
  const filtering = !!(center || department || search);
  const locked = busy || !people.length;
  async function send() {
    setRequest("send");
    setError("");
    try {
      const employeeIds = chosen.map(p => p.id);
      const list = await mapFetch<AssessmentRecipient[]>(endpoint, {op:"inviteAssessments", employeeIds, dueAt});
      const result = summarize(list,new Set(employeeIds));
      if (result.warning) setError(result.text);
      else setReceipt(result);
      updateList(list);
      setSelected(new Set());
    } catch (err) {
      setError(message(err));
    } finally {
      setRequest(null);
    }
  }

  return <Drawer open size="wide" ariaLabel="人才测评" className="tm-invites" onClose={onClose}>
    <OverlayHeader title="人才测评" onClose={onClose}/>
    <OverlayBody>
      <div className="tm-invite-fields">
        <Field label="中心"><ChoiceSelect value={center} disabled={locked}
          options={[{value:"",label:"全部中心"},...centers.values()]}
          onValueChange={value => {setCenter(value);setDepartment("");choose();}}/></Field>
        <Field label="部门"><ChoiceSelect value={department} disabled={locked}
          options={[{value:"",label:"全部部门"},...departments.values()]}
          onValueChange={value => {setDepartment(value);choose();}}/></Field>
        <Field label="员工"><input type="search" placeholder="姓名、工号、中心、部门或岗位" value={search} disabled={locked}
          onChange={event=>{setSearch(event.target.value);choose();}}/></Field>
        <Field label="截止日期（选填）"><DateInput type="date" value={dueAt} disabled={locked}
          onValueChange={dateValue => {setDueAt(dateValue);setError("");setReceipt(undefined);}}/></Field>
      </div>
      <div className="tm-invite-summary">
        <span aria-live="polite">{request === "load" ? "读取中…" : !people.length && error ? "未读取到名单" :
          `共 ${people.length} 人${filtering ? ` · 当前 ${visible.length} 人` : ""} · 可邀请 ${eligible.length} 人 · 已选 ${chosen.length} 人`}</span>
        <div>
          <Button size="small" variant="quiet" disabled={busy || !eligible.length}
            onClick={()=>choose(all ? new Set() : new Set(eligible.map(p=>p.id)))}>{all ? "取消全选" : "全选可邀请员工"}</Button>
          <Button size="small" variant="quiet" disabled={locked || !filtering}
            onClick={()=>{setCenter("");setDepartment("");setSearch("");choose();}}>清空筛选</Button>
          <Button size="small" variant="quiet" onClick={refresh} disabled={busy}>刷新</Button>
        </div>
      </div>
      {!busy && !visible.length && !error && <p>{filtering ? "未找到员工，请调整筛选条件。" : "暂无员工"}</p>}
      {visible.map(person => <label className="tm-invite-person" key={person.id}>
        <input type="checkbox" checked={selected.has(person.id)} disabled={busy || !canInvite(person)}
          onChange={event => {
            const next = new Set(selected);
            if (event.target.checked) next.add(person.id);
            else next.delete(person.id);
            choose(next);
          }}/>
        <span><strong>{person.name}</strong> · {person.employeeNo}
          <small>{person.center.label} / {person.unit.label}{person.position && " · " + person.position}</small></span>
        <span className="tm-invite-state">{person.channel === null ? deliveryLabels.unverified :
          person.status === "pending" ? "待完成" : person.status === "completed" ? "已完成" : "未邀请"}
          {person.status === "pending" && person.dueAt && <span> · 截止 {person.dueAt}</span>}
          <small>{deliveryHint(person)}</small></span>
      </label>)}
    </OverlayBody>
    <OverlayFooter secondary={<Button onClick={onClose}>关闭</Button>}
      primary={<Button variant="primary" className="tm-send" disabled={busy || !chosen.length} loading={request === "send"}
        status={receipt ? "success" : "idle"} icon={receipt && <Check size={16} />} onClick={()=>void send()}>
        {request === "send" ? "发送中…" : receipt ? receipt.title : chosen.length ? `发送邀请（${chosen.length}）` : "发送邀请"}
      </Button>}>
      {error && <span role="alert" className="tm-invite-receipt">{error}</span>}
      {receipt && <span role="status" className="tm-invite-receipt">{receipt.text}</span>}
      {!busy && !error && only > 0 && <span role="status">{only} 人仅发待办</span>}
    </OverlayFooter>
  </Drawer>;
}
