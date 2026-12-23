import { CaseTimeline } from "./CaseTimeline";
import { Button } from "../components/ui/Button";
import { useLayoutEffect, useRef, useState } from "react";
import type { CaseOptions } from "../../lib/probation/types";
import { DirectoryBrowser, OrganizationPicker, OrganizationStatus, recipientOptions, useProbationOrganization } from "./OrganizationPicker";
import { DateInput, Field, personLabel, SubmitForm, useResource, value, type PanelProps } from "./shared";

export function History({
  record,
  rights,
  send,
  rebindCandidate,
  bindingRoleConflict,
  mode = "all",
  choosingManager = false,
  onBrowse,
  onChosen,
}: PanelProps & {
  mode?: "all" | "log" | "handoff" | "date" | "account";
  choosingManager?: boolean;
  onBrowse?: () => void;
  onChosen?: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const wasChoosing = useRef(false);
  useLayoutEffect(() => {
    if (wasChoosing.current && !choosingManager) trigger.current?.focus({ preventScroll: true });
    wasChoosing.current = choosingManager;
  }, [choosingManager]);
  const canTransfer = rights.hr && record.stage !== "archived";
  const [lookupOpened, setLookupOpened] = useState(mode === "handoff");
  const [managerId, setManagerId] = useState("");
  const options = useResource<CaseOptions>(
    canTransfer && lookupOpened
      ? "/api/probation/options?caseId=" + encodeURIComponent(record.id)
      : null,
    `${record.revision}/${bindingRoleConflict ?? rebindCandidate?.id ?? ""}`,
  );
  const employee = options.data?.employees.find(
    (person) => person.id === record.employeeId,
  );
  const organization = useProbationOrganization(
    canTransfer && lookupOpened ? record.employeeId : undefined,
    `${record.revision}/${bindingRoleConflict ?? rebindCandidate?.id ?? ""}`,
  );
  const managerOptions = recipientOptions(
    organization,
    options.data,
    employee,
    [record.manager.id, record.employeeUserId],
  );
  const manager = managerOptions.find((p) => p.value === managerId);
  const selectedLocal=organization.data?.people.find(p=>"feishu:"+p.id===managerId)?.localUserId || managerId;
  const caseAssignment=!!employee && !employee.managerIds.includes(selectedLocal);
  return (
    <>
    {choosingManager && <DirectoryBrowser input={search} choices={managerOptions} selected={manager} organization={organization}
      choose={value => { setManagerId(value); onChosen?.(); }}/>}
    <div hidden={choosingManager} inert={choosingManager} className={choosingManager ? undefined : "pb-stack"}>
      {(mode === "all" || mode === "log") && <section className="pb-card pb-history-log">
        <h2>办理记录</h2>
        <CaseTimeline caseId={record.id} events={record.events} />
      </section>}
      {(mode === "all" || mode === "account") && rights.hr && record.employeeUserId && rebindCandidate && (
        <section className="pb-card">
          <h2>确认员工账号重新绑定</h2>
          <p>
            员工主档的当前绑定为 {personLabel(rebindCandidate)}
            。确认后，后续事项由该账号接手。
          </p>
          <SubmitForm
            label="确认账号交接"
            onSubmit={(d) => send("rebind", { reason: value(d, "reason"), expectedEmployeeUserId: rebindCandidate.id })}
          >
            <Field label="账号交接原因" name="reason" type="textarea" />
          </SubmitForm>
        </section>
      )}
      {(mode === "all" || mode === "date") && rights.hr && ["goals", "tracking"].includes(record.stage) && (
        <details className="pb-card" open={mode === "date" || undefined}>
          <summary>调整阶段回顾日期</summary>
          <SubmitForm
            label="保存回顾日期"
            onSubmit={(d) =>
              send("check-date", {
                checkOn: value(d, "checkOn"),
                reason: value(d, "reason"),
              })
            }
          >
            <label>
              阶段回顾日期
              <DateInput
                name="checkOn"
                min={record.startsOn}
                max={record.endsOn}
                defaultValue={record.checkOn}
                required
              />
            </label>
            <Field label="调整原因" name="reason" type="textarea" />
          </SubmitForm>
        </details>
      )}
      {canTransfer && lookupOpened && options.data && (
        <OrganizationStatus organization={organization} />
      )}
      {canTransfer && (mode === "all" || mode === "handoff") && (
        <details
          className="pb-card"
          id="pb-transfer-manager"
          open={mode === "handoff" || undefined}
          onToggle={(e) => {
            if (e.currentTarget.open) setLookupOpened(true);
          }}
        >
          <summary>办理主管交接</summary>
          {options.error ? (
            <p role="alert">
              {options.error} <Button onClick={options.refresh}>重试</Button>
            </p>
          ) : !options.data ? (
            <p>正在读取主管名单…</p>
          ) : (
            <SubmitForm
              label="确认交接"
              disabled={!manager}
              onSubmit={(d) =>
                send("transfer", {
                  managerUserId: value(d, "manager"),
                  ...(caseAssignment ? { managerAssignment: "case" } : {}),
                  reason: value(d, "reason"),
                })
              }
            >
              <p>现任主管　{personLabel(record.manager)}</p>
              <OrganizationPicker
                label={caseAssignment ? "本档案接任主管" : "接任主管"}
                name="manager"
                choices={managerOptions}
                selected={manager}
                organization={organization}
                triggerRef={trigger}
                onBrowse={onBrowse}
                onChange={setManagerId}
              />
              <Field label="交接原因" name="reason" type="textarea" />
            </SubmitForm>
          )}
        </details>
      )}
    </div>
    </>
  );
}
