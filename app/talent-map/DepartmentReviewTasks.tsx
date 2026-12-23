"use client";

import { ArrowRight, CalendarPlus, ClipboardCheck } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import type { Grade, ReviewTask, ReviewTaskSummary } from "../../db/talentMap/internalTypes";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { selectMapItem } from "./atlasLocation";
import { mapFetch, message, useCommandKey } from "./client";
import { MapRecordDialog } from "./MapRecordDialog";
import "./department-review.css";

const endpoint = "/api/talent-map/internal";

function ScoringDialog({ periodId, onScored }: { periodId: string; onScored: () => void }) {
  const formId = useId();
  const request = useCommandKey();
  const [task, setTask] = useState<ReviewTask>();
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, refresh] = useState(0);
  const [employeeId, setEmployeeId] = useState("");
  const pending = task?.employees.filter(e => !e.grade) ?? [];
  const employee = pending.find(e => e.id === employeeId) ?? pending[0];
  const close = () => selectMapItem("reviewPeriod", "");

  useEffect(() => {
    const controller = new AbortController();
    mapFetch<ReviewTask>(endpoint + "?" + new URLSearchParams({ reviewTask: periodId }), undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) { setTask(data); setProblem(""); } })
      .catch(cause => { if (!controller.signal.aborted) { setTask(undefined); setProblem(message(cause)); } });
    return () => controller.abort();
  }, [periodId, revision]);

  async function score(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task || !employee || saving) return;
    const fields = new FormData(event.currentTarget);
    const grade: Grade = [Number(fields.get("performance")), Number(fields.get("potential"))];
    setSaving(true);
    setNotice("");
    setProblem("");
    try {
      const result = await mapFetch<{ version: number }>(endpoint, request({
        op: "scoreReview", periodId, version: task.version, employeeId: employee.id,
        performance: grade[0], potential: grade[1],
        performanceEvidence: fields.get("performanceEvidence"), potentialEvidence: fields.get("potentialEvidence"),
      }));
      setTask({ ...task, version: result.version, pending: task.pending - 1,
        employees: task.employees.map(person => person.id === employee.id ? { ...person, grade } : person) });
      setNotice("已保存" + employee.name + "的评分。");
      onScored();
    } catch (cause) {
      setProblem(message(cause));
    } finally {
      setSaving(false);
    }
  }

  return <MapRecordDialog title="部门盘点评分" icon={<ClipboardCheck size={19} />}
    context={task && <><strong>{task.centerName} / {task.departmentName}</strong><span>{task.start} 至 {task.end}</span></>}
    className="tm-record-dialog--internal tm-review-scoring-dialog" closeDisabled={saving} onClose={close}
    secondary={<Button variant="secondary" onClick={close} disabled={saving}>{employee ? "关闭" : "返回"}</Button>}
    primary={employee && <Button form={formId} variant="primary" type="submit" loading={saving}>保存评分</Button>}>
    <div className="tm-review-scoring">
      {!task && !problem && <p role="status">正在读取评分名单…</p>}
      {problem && <p role="alert">{problem} <Button size="small" variant="quiet" onClick={() => refresh(n => n + 1)}>刷新名单</Button></p>}
      {notice && <p role="status">{notice}</p>}
      {task && <>
        <p>已评 {task.employees.length - pending.length} 人 · 待评 {pending.length} 人
          {task.selectedCount > task.employees.length && " · " + (task.selectedCount - task.employees.length) + " 人当前不在评分范围"}</p>
        {employee ? <form id={formId} aria-label="员工盘点评分" onSubmit={score}>
          <label>参评员工<ChoiceSelect
            aria-label="参评员工"
            value={employee.id}
            disabled={saving}
            placeholder="选择参评员工"
            options={pending.map(person => ({ value: person.id, label: [person.name, person.employeeNo, person.position].filter(Boolean).join(" · ") }))}
            onValueChange={setEmployeeId}
          /></label>
          <fieldset key={employee.id} disabled={saving}>
            {[["工作表现", "performance"], ["潜能发挥度", "potential"]].map(([label, field]) => <div key={field}>
              <label>{label}档位<ChoiceSelect
                aria-label={`${label}档位`}
                name={field}
                defaultValue=""
                required
                placeholder="选择档位"
                options={["低", "中", "高"].map((level, index) => ({ value: String(index + 1), label: level }))}
              /></label>
              <label>{label}依据（选填）<textarea name={field + "Evidence"} maxLength={2000} rows={2} /></label>
            </div>)}
          </fieldset>
        </form> : <p role="status">{task.employees.length ? "本期可参评员工已完成评分。" : "本期员工当前均不在评分范围。"}</p>}
      </>}
    </div>
  </MapRecordDialog>;
}

export function DepartmentReviewTasks({ periodId = "", refreshKey = 0, onNew }: {
  periodId?: string; refreshKey?: number; onNew?: () => void;
}) {
  const [tasks, setTasks] = useState<ReviewTaskSummary[]>([]);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    mapFetch<ReviewTaskSummary[]>(endpoint + "?reviewTasks=1", undefined, controller.signal)
      .then(rows => { if (!controller.signal.aborted) { setTasks(rows); setError(""); } })
      .catch(cause => { if (!controller.signal.aborted) { setTasks([]); setError(message(cause)); } });
    return () => controller.abort();
  }, [refreshKey, revision]);

  return <>
    {(onNew || tasks.length > 0 || error) && <section aria-label="部门盘点">
      <header className="tc-action-header"><h3>{onNew ? "部门盘点" : "部门盘点评分待办"}</h3>
        {onNew && <Button size="small" variant="primary" icon={<CalendarPlus size={14} />} onClick={onNew}>新建人才盘点</Button>}
      </header>
      {error && <p role="alert">{error} <Button variant="quiet" size="small" onClick={() => refresh(n => n + 1)}>重新加载</Button></p>}
      {tasks.length > 0 && <div className="tc-action-list">
        {tasks.map(task => <article className="tc-action-row" key={task.id}>
          <i className="tc-action-mark" aria-hidden="true" />
          <div><strong>{task.centerName} / {task.departmentName}</strong></div>
          <span className="tc-action-state" data-open="true">待评 {task.pending} 人</span>
          <time dateTime={task.end}>截止 {task.end}</time>
          <Button className="tc-text-action" variant="quiet" size="small" onClick={() => selectMapItem("reviewPeriod", task.id)}>
            开始评分 <ArrowRight aria-hidden="true" size={14} />
          </Button>
        </article>)}
      </div>}
    </section>}
    {periodId && <ScoringDialog key={periodId} periodId={periodId} onScored={() => refresh(n => n + 1)} />}
  </>;
}
