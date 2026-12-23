"use client";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { useState } from "react";
import { employeeArchiveHref } from "../admin/employees/archiveLocation";
import type {
  PreparedRosterEmployee,
  RosterIntakeView,
} from "../../lib/probation/rosterTypes";
import { localDate, useResource, useSave } from "./shared";

export function RosterIntake({
  onPrepared,
  employeeId,
  caseId,
}: {
  onPrepared: (id: string, prepared: PreparedRosterEmployee) => void | Promise<void>;
  employeeId: string;
  caseId?: string;
}) {
  const [open, setOpen] = useState(false);
  const visible = !!caseId || open;
  const [choice, setChoice] = useState("");
  const [department, setDepartment] = useState("");
  const [result, setResult] = useState("");
  const [needsSourceCheck, setNeedsSourceCheck] = useState(false);
  const path = "/api/probation-roster?employeeId=" + encodeURIComponent(employeeId);
  const data = useResource<RosterIntakeView>(visible ? path : null);
  const save = useSave<PreparedRosterEmployee>((prepared) => {
    setResult(prepared.message);
    setNeedsSourceCheck(!!caseId && !prepared.linked && !prepared.review);
    return onPrepared(prepared.employeeId, prepared);
  });
  const people = data.data?.people ?? [];
  const selected =
    people.find((p) => p.id === choice) ??
    (people.length === 1 ? people[0] : undefined);
  const selectedDepartment = selected?.suggestedDepartmentId || department;
  const fillsEmployeeNumber = selected?.pendingMasters?.some(
    candidate => candidate.departmentId === selectedDepartment && candidate.id === employeeId,
  );
  const content = (
    <>
      {visible &&
        (data.error ? (
          <p role="alert">
            {data.error}{" "}
            <Button type="button" onClick={data.refresh}>
              重新读取花名册
            </Button>
          </p>
        ) : !data.data ? (
          <p role="status">正在读取花名册…</p>
        ) : !people.length ? (
          <p>
            花名册里没有与这份员工档案对应的账号核对记录。
            {caseId && <> <a href={employeeArchiveHref(employeeId)}>查看员工主档</a></>}
          </p>
        ) : (
          <div className="pb-stack">
            {people.length > 1 && <label>
              花名册试用员工
              <ChoiceSelect
                aria-label="花名册试用员工"
                placeholder="请选择员工"
                value={selected?.id ?? ""}
                disabled={save.busy}
                onValueChange={(next) => {
                  setChoice(next);
                  setDepartment("");
                  setResult("");
                  setNeedsSourceCheck(false);
                }}
                options={[
                  { value: "", label: "请选择员工" },
                  ...people.map((person) => ({
                    value: person.id,
                    label: `${person.name} · ${person.employeeNo} · ${person.department}`,
                  })),
                ]}
              />
            </label>}
            {selected && (
              <>
                {!caseId && <p>
                  {[
                    selected.position,
                    selected.hireDate && "入职 " + localDate(selected.hireDate),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>}
                {selected.suggestedDepartmentId ? !caseId && <p>归属部门　{data.data.departments.find(d => d.id === selected.suggestedDepartmentId)?.name}</p> : <label>
                  Forge 归属部门
                  <ChoiceSelect
                    aria-label="Forge 归属部门"
                    placeholder="请选择该员工实际所属部门"
                    value={selectedDepartment}
                    disabled={!!selected.suggestedDepartmentId}
                    onValueChange={setDepartment}
                    options={[
                      { value: "", label: "请选择该员工实际所属部门" },
                      ...data.data.departments.map((d) => ({
                        value: d.id,
                        label: `${d.center} / ${d.name}`,
                      })),
                    ]}
                  />
                </label>}
                {fillsEmployeeNumber && <p>将正式工号 {selected.employeeNo} 补入员工档案。</p>}
                {selected.conflict ? (
                  <p role="alert">
                    该员工的花名册标识有冲突，请 HR 核对源记录。{!caseId && <Button type="button" onClick={data.refresh}>重新读取花名册</Button>}
                  </p>
                ) : !needsSourceCheck && !selected.canVerifyIdentity && (
                  <p>
                    {caseId ? "花名册的本人身份尚待补全，请核对该员工的主档和飞书记录。" : "可先建档，之后核对员工账号。"}
                  </p>
                )}
                {caseId && (needsSourceCheck || selected.conflict || !selected.canVerifyIdentity) ? <div className="pb-account-actions">
                  <a href={employeeArchiveHref(employeeId)}>查看员工主档</a>
                  <Button type="button" onClick={() => { setResult(""); setNeedsSourceCheck(false); data.refresh(); }}>重新读取花名册</Button>
                </div> : <Button
                  type="button"
                  variant={caseId ? "primary" : "secondary"}
                className={caseId ? "pb-primary" : undefined}
                  disabled={
                    save.busy ||
                    data.data.expired ||
                    selected.conflict ||
                    !selectedDepartment
                  }
                  onClick={() =>
                    void save.send("/api/probation-roster", {
                      sourceId: selected.id,
                      departmentId: selectedDepartment,
                      ...(caseId ? {caseId} : {}),
                      employeeId,
                    })
                  }
                >
                  {save.busy
                    ? "正在核对…"
                    : fillsEmployeeNumber ? "补正式工号并核对账号" : caseId ? "核对并关联本人账号" : "核对本人账号"}
                </Button>}
              </>
            )}
            {data.data.expired && (
              <p role="alert">
                飞书账号核对资料已过期，可先处理员工档案。
              </p>
            )}
          </div>
        ))}
      {save.error && <p role="alert">{save.error}</p>}
      {result && <p role="status">{result}</p>}
    </>
  );
  if (caseId) return <div className="pb-case-roster">{content}</div>;
  return (
    <details
      className="pb-employee-account-check"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>核对花名册中的飞书收件人</summary>
      {content}
    </details>
  );
}
