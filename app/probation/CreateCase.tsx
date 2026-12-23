import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import type { CaseOptions, CaseView, ProbationIntake } from "../../lib/probation/types";
import { ProbationDialog, type CasePresenceProps } from "./CaseDialog";
import { RosterIntake } from "./RosterIntake";
import { DirectoryBrowser, OrganizationPicker, OrganizationStatus, recipientOptions, useProbationOrganization } from "./OrganizationPicker";
import { Field, localDate, SubmitForm, useResource, useSave, value } from "./shared";

export function CreateCase({
  onCreated,
  options,
  initialEmployeeId,
  recruitmentIntake,
  onClose,
  batch,
  ...presence
}: CasePresenceProps & {
  onCreated: (v: CaseView) => void;
  options: ReturnType<typeof useResource<CaseOptions>>;
  initialEmployeeId: string;
  recruitmentIntake?: ProbationIntake;
  onClose: () => void;
  batch?: { remaining: number; onSkip: () => void };
}) {
  const save = useSave(onCreated);
  const [id, setId] = useState(initialEmployeeId);
  const [manualManager, setManualManager] = useState<string | null>(null);
  const data = options.data;
  const employee = data?.employees.find((x) => x.id === id);
  const employeeDetails = employee && [
    employee.department,
    employee.position,
    employee.hireDate && "入职 " + localDate(employee.hireDate),
  ].filter(Boolean).join(" · ");
  const organization = useProbationOrganization(
    employee?.id,
    employee?.employeeUserId,
  );
  const managerOptions = recipientOptions(
    organization,
    data,
    employee,
  );
  const directManager = organization.available
    ? organization.data?.people.find(
        (p) => p.id === organization.data?.directManagerId,
      )
    : undefined;
  const soleManagerId = employee?.managerIds.length === 1 ? employee.managerIds[0] : "";
  const linkedManager = soleManagerId && organization.data?.people.find(p => p.localUserId === soleManagerId);
  const eligibleDirect = directManager && managerOptions.find(p => p.value === "feishu:" + directManager.id);
  const soleManager=(organization.data || organization.error) ? managerOptions.find(p=>p.value===soleManagerId || (linkedManager && p.value==="feishu:"+linkedManager.id)) : undefined;
  const hiringManagerId = recruitmentIntake?.suggestedManagerUserId;
  const hiringManager = hiringManagerId && organization.data?.people.find(person => person.localUserId === hiringManagerId);
  const hiringChoice = hiringManagerId ? managerOptions.find(p => p.value === hiringManagerId
    || (hiringManager && p.value === "feishu:" + hiringManager.id)) : undefined;
  const suggested = eligibleDirect || hiringChoice || (directManager ? undefined : soleManager);
  const manager = managerOptions.find(
    (p) => p.value === (manualManager ?? suggested?.value),
  );
  const managerLocal=organization.data?.people.find(person=>"feishu:"+person.id===manager?.value)?.localUserId || manager?.value;
  const caseAssignment=!!employee && (!employee.managerIds.length || !!managerLocal && !employee.managerIds.includes(managerLocal));
  const managerLabel = caseAssignment ? "本档案负责主管" : "负责主管";
  const [choosingManager, setChoosingManager] = useState(false);
  const managerTrigger = useRef<HTMLButtonElement>(null);
  const managerSearch = useRef<HTMLInputElement>(null);
  const wasChoosing = useRef(false);
  useLayoutEffect(() => {
    if (wasChoosing.current && !choosingManager) managerTrigger.current?.focus({ preventScroll: true });
    wasChoosing.current = choosingManager;
  }, [choosingManager]);
  function selectEmployee(employeeId: string) {
    if (employeeId !== id) {
      setManualManager(null);
    }
    setId(employeeId);
  }
  function prepared() {
    options.refresh();
    organization.refresh();
  }
  return (
    <ProbationDialog {...presence} title={choosingManager ? "选择" + managerLabel : "建立试用期档案"}
      onClose={choosingManager ? () => setChoosingManager(false) : onClose} busy={save.busy} wide
      secondary={choosingManager ? <Button onClick={() => setChoosingManager(false)}>返回建档表单</Button> : <>
        <Button onClick={onClose} disabled={save.busy}>取消</Button>
        {batch && <span>本批尚有 {batch.remaining} 人</span>}
        {batch && batch.remaining > 1 && <Button onClick={batch.onSkip} disabled={save.busy}>跳过此人</Button>}
      </>}
      primary={data && data.employees.length > 0 && (!initialEmployeeId || employee) &&
        <span hidden={choosingManager}><Button variant="primary" loading={save.busy}
          type="submit" form="pb-case-create" disabled={!employee || !manager}>建立档案</Button></span>}>
      {choosingManager && <DirectoryBrowser input={managerSearch} choices={managerOptions}
        selected={manager} organization={organization} choose={value => { setManualManager(value); setChoosingManager(false); }}/>}
      <section className="pb-card pb-create" hidden={choosingManager} inert={choosingManager}>
      {options.error ? (
        <div role="alert">
          {options.error} <Button onClick={options.refresh}>重试</Button>
        </div>
      ) : !data ? (
        <p>正在读取试用员工…</p>
      ) : initialEmployeeId && !employee ? (
        <p>这名员工已不在待建档名单。 <Link href={"/probation?view=hr&employeeId=" + encodeURIComponent(initialEmployeeId)}>查看当前试用档案</Link></p>
      ) : !data.employees.length ? (
        <p>员工档案中暂无待建档试用员工。 <Button type="button" onClick={options.refresh}>重新读取名单</Button></p>
      ) : (
        <fieldset disabled={save.busy} className="pb-reset">
          <SubmitForm
            id="pb-case-create" externalSubmit
            label="建立档案"
            disabled={!employee || !manager}
            onSubmit={(d) =>
              save.send("/api/probation/cases", {
                employeeId: id,
                managerUserId: manager!.value,
                ...(recruitmentIntake ? { intakeQueueId: recruitmentIntake.id } : {}),
                ...(caseAssignment ? { managerAssignment: "case" } : {}),
                startsOn: value(d, "startsOn"),
                endsOn: value(d, "endsOn"),
                checkOn: value(d, "checkOn"),
              })
            }
          >
            {initialEmployeeId && employee ? <div className="pb-selected-employee">
              <div><strong>试用员工　{employee.name}{employee.employeeNo && " · " + employee.employeeNo}</strong>
                {employeeDetails && <small>{employeeDetails}</small>}
              </div>
            </div> : <label>
              试用员工
              <ChoiceSelect
                aria-label="试用员工"
                required
                placeholder="请选择员工"
                value={id}
                onValueChange={selectEmployee}
                options={[
                  { value: "", label: "请选择员工" },
                  ...data.employees.map((e) => ({
                    value: e.id,
                    label: `${e.name} · ${e.employeeNo} · ${e.department}`,
                  })),
                ]}
              />
              {employeeDetails && <small>{employeeDetails}</small>}
            </label>}
            {recruitmentIntake && <small>{recruitmentIntake.standardReady ? "岗位标准已就绪" : "岗位标准待配置"} · {recruitmentIntake.evidenceCount} 条招聘摘要</small>}
            {employee && <>
              {!employee.employeeUserId && <RosterIntake key={id} employeeId={id} onPrepared={prepared}/>}
              <div className="pb-directory-field" key={"manager-" + employee.id}>
                <OrganizationPicker
                  label={managerLabel}
                  triggerRef={managerTrigger}
                  onBrowse={() => setChoosingManager(true)}
                  name="manager"
                  choices={managerOptions}
                  selected={manager}
                  organization={organization}
                  onChange={setManualManager}
                />
                {manualManager === null && suggested && <small>
                  {eligibleDirect ? "飞书直属主管" : hiringChoice ? "录用时推荐的主管" : "部门负责主管"}
                </small>}
                {(organization.error || (organization.data && !organization.available)) && <OrganizationStatus organization={organization}/>}
              </div>
              <div className="pb-grid pb-create-dates" key={id + (recruitmentIntake?.id ?? "")}>
                <Field label="试用开始日" name="startsOn" type="date"
                  defaultValue={recruitmentIntake?.suggestedStartsOn ?? employee.hireDate}/>
                <Field label="试用到期日" name="endsOn" type="date" defaultValue={recruitmentIntake?.suggestedEndsOn}/>
                <Field label="阶段回顾日期" name="checkOn" type="date" required={false}/>
              </div>
              {!employee.hireDate && <small>主档未登记入职日，请填写试用开始日。</small>}
            </>}
          </SubmitForm>
        </fieldset>
      )}
      {save.error && (
        <p role="alert">
          {save.error} <Button onClick={options.refresh}>刷新建档名单</Button>
        </p>
      )}
      </section>
    </ProbationDialog>
  );
}
