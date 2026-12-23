"use client";

import { useId, useState, type FormEvent } from "react";
import type { EmployeeRecord } from "../../../db/employee/types";
import type { OrganizationDirectory } from "../../../db/organizationDirectory";
import type { EmployeeProbationTarget } from "../../../lib/probation/types";
import { Button, ButtonLink } from "../../components/ui/Button";
import { ChoiceSelect } from "../../components/ui/ChoiceSelect";
import { DialogPresence, FormDialog } from "../../components/ui/Dialog";
import { Field } from "../../components/ui/Field";

export function EmployeeIntakeHandoff({ employee, target, directory, onSave, busy }: {
  employee: EmployeeRecord;
  target?: EmployeeProbationTarget;
  directory: OrganizationDirectory;
  busy: boolean;
  onSave?: (patch: Partial<EmployeeRecord>) => Promise<void>;
}) {
  const [open,setOpen] = useState(false);
  const [message,setMessage] = useState("");
  const [departmentId,setDepartmentId] = useState(employee.departmentId);
  const formId = useId();
  const recruited = Boolean(employee.sourceCandidateId || employee.sourceApplicationId);
  const numberMissing = !employee.employeeNo || employee.employeeNo === ("REC-" + employee.sourceCandidateId).slice(0,80);
  const departmentMissing = !employee.centerId || !employee.departmentId;
  const positionMissing = !employee.position;
  const missing = recruited && !employee.rosterNumber && (numberMissing || departmentMissing || positionMissing);
  if (!target && !missing) return null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave || busy || employee.rosterNumber) return;
    const form = new FormData(event.currentTarget);
    const patch: Partial<EmployeeRecord> = {};
    const employeeNo = String(form.get("employeeNo") || "").trim();
    const position = String(form.get("position") || "").trim();
    if (numberMissing && employeeNo && employeeNo !== employee.employeeNo) patch.employeeNo = employeeNo;
    if (departmentMissing && departmentId) {
      const department = directory.departments.find(row => row.id === departmentId && row.status === "active");
      if (department) { patch.centerId = department.centerId; patch.departmentId = department.id; }
    }
    if (positionMissing && position) patch.position = position;
    if (!Object.keys(patch).length) { setMessage("请填写本次要补的资料。"); return; }
    try { await onSave(patch); setMessage(""); setOpen(false); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : "入职资料未保存。"); }
  }
  return <section className="employee-intake"><h3>入职与试用</h3>
    {missing && <p>待补资料　{[numberMissing && "正式工号",departmentMissing && "归属部门",positionMissing && "岗位"].filter(Boolean).join("、")}</p>}
    {((missing && onSave) || target) && <div className="employee-intake-actions">
      {missing && onSave && <Button disabled={busy} onClick={() => {
        setDepartmentId(employee.departmentId);
        setMessage("");
        setOpen(true);
      }} variant="secondary">补入职资料</Button>}
      {target && ("caseId" in target
        ? <ButtonLink href={"/probation/" + encodeURIComponent(target.caseId)}>查看试用档案</ButtonLink>
        : <ButtonLink href={"/probation?" + new URLSearchParams({ view:"hr",employeeId:employee.id })}>建立试用档案</ButtonLink>)}
    </div>}
    <DialogPresence>{missing && onSave && open && <FormDialog open formId={formId} size="sm" title="补入职资料"
      busy={busy} onClose={() => setOpen(false)} onSubmit={submit} submitLabel="保存入职资料" className="employee-intake-dialog">
      <div className="employee-form-grid">
      {numberMissing && <Field label="正式工号"><input name="employeeNo" maxLength={80} /></Field>}
      {departmentMissing && <Field label="归属部门"><ChoiceSelect aria-label="归属部门" placeholder="请选择部门" value={departmentId} onValueChange={setDepartmentId} options={[{ value: "", label: "请选择部门" }, ...directory.departments.filter(d => d.status === "active").map(d => ({ value: d.id, label: `${directory.centers.find(c => c.id === d.centerId)?.label} / ${d.label}` }))]} /></Field>}
      {positionMissing && <Field label="任职岗位"><ChoiceSelect aria-label="任职岗位" name="position" key={departmentId} defaultValue="" placeholder="请选择岗位" options={[{ value: "", label: "请选择岗位" }, ...directory.positions.filter(p => p.status === "active" && p.departmentId === departmentId).map(p => ({ value: p.label, label: p.label }))]} /></Field>}
      {message && <p role="alert">{message}</p>}
      </div>
    </FormDialog>}</DialogPresence>
  </section>;
}
