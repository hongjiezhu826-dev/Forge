"use client";

import { DateInput } from "../components/ui/DateInput";
import { CalendarDays } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { ReviewLaunch } from "../../db/talentMap/internalTypes";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { MapRecordDialog } from "./MapRecordDialog";

export type ReviewPeriodValues = { employeeIds: string[]; end: string; reviewerId: string };

function LaunchFields({ launch, start }: { launch: ReviewLaunch; start: string }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(8);
  const query = search.normalize("NFKC").trim().toLowerCase();
  const matches = launch.employees.filter(person => [person.name, person.employeeNo, person.position]
    .some(value => value.normalize("NFKC").toLowerCase().includes(query)));
  const [manager] = launch.reviewers;

  return <>
    <section aria-label="参评名单">
      <header><h3>参评名单</h3><span>已选 {selected.length} 人</span></header>
      {launch.employees.length > 0 && <label className="tm-roster-search">查找员工
        <input type="search" value={search} onChange={event => { setSearch(event.target.value); setLimit(8); }} placeholder="姓名、工号或岗位" />
      </label>}
      {matches.length > 0 ? <div className="tm-period-roster">{matches.slice(0, limit).map(person => <label key={person.id}>
        <input type="checkbox" checked={selected.includes(person.id)} onChange={event => {
          const checked = event.target.checked;
          setSelected(current => checked ? [...current, person.id] : current.filter(id => id !== person.id));
        }} />
        <span><strong>{person.name} · {person.employeeNo || "无工号"}</strong>{person.position && <small>{person.position}</small>}</span>
      </label>)}</div> : <p role="status">{launch.employees.length ? "没有匹配的员工。" : "本部门当前没有可参评的员工。"}</p>}
      {matches.length > limit && <Button size="small" variant="quiet" onClick={() => setLimit(count => count + 8)}>显示更多员工</Button>}
      {selected.map(id => <input key={id} type="hidden" name="employeeIds" value={id} />)}
    </section>
    <section className="tm-review-delivery" aria-label="评分安排">
      <label>评分截止日期<DateInput type="date" name="end" min={start} required /></label>
      {launch.reviewers.length === 1 ? <p>评分经理 {manager.name}（{manager.username}）
        <input type="hidden" name="reviewerId" value={manager.id} /></p> :
        launch.reviewers.length > 1 ? <label>评分经理<ChoiceSelect aria-label="评分经理" name="reviewerId" defaultValue="" required placeholder="选择接收待办的经理"
          options={launch.reviewers.map(reviewer => ({ value: reviewer.id, label: `${reviewer.name}（${reviewer.username}）` }))} /></label> : null}
    </section>
  </>;
}

export function ReviewPeriodForm({ departmentId, organization, launch, start, saving, error, scope, status, onClose, onSave }: {
  departmentId: string; organization: string; launch?: ReviewLaunch; start: string; saving: boolean; error: string;
  scope: ReactNode; status: string; onClose: () => void; onSave: (values: ReviewPeriodValues) => void;
}) {
  const formId = useId();
  const [validation, setValidation] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !launch?.reviewers.length) return;
    const fields = new FormData(event.currentTarget);
    const employeeIds = fields.getAll("employeeIds").map(String);
    if (!employeeIds.length || employeeIds.length > 500) {
      setValidation("请选择 1 至 500 名参评员工。");
      return;
    }
    setValidation("");
    onSave({ employeeIds, end: String(fields.get("end")), reviewerId: String(fields.get("reviewerId")) });
  }

  return <MapRecordDialog title="新建部门盘点周期" icon={<CalendarDays size={19} />} context={organization && <strong>{organization}</strong>}
    className="tm-record-dialog--internal tm-review-period-dialog" closeDisabled={saving} onClose={onClose}
    secondary={<Button variant="secondary" disabled={saving} onClick={onClose}>取消</Button>}
    primary={<Button form={formId} variant="primary" type="submit" loading={saving}
      disabled={!launch?.employees.length || !launch.reviewers.length}>发送评分待办</Button>}>
    <form id={formId} className="tm-review-period-form" aria-label="部门盘点周期设置" onSubmit={submit} onChange={() => setValidation("")}>
      <fieldset className="tm-period-inputs" disabled={saving}>
        {scope}
        {status && <p role="status">{status}</p>}
        {launch && !launch.reviewers.length && <p role="alert">本部门尚未授权评分经理</p>}
        {launch && <LaunchFields key={departmentId} launch={launch} start={start} />}
      </fieldset>
      {(validation || error) && <p role="alert">{validation || error}</p>}
    </form>
  </MapRecordDialog>;
}
