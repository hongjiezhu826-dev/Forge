"use client";
import { DateInput } from "../components/ui/DateInput";
import { useCallback, useEffect, useState } from "react";
import type { handoffView, myMapTasks } from "../../db/talentMap/handoffs";
import type { PersonalAction } from "../../db/talentMap/internalTypes";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { mapFetch, Field, CommandForm, message, useCommandKey } from "./client";
import { openRecord, selectMapTab } from "./atlasLocation";
import { ArrowRight, BriefcaseBusiness } from "lucide-react";
export function Handoffs({
  roleId,
  side,
  onChange,
}: {
  roleId: string;
  side: "external" | "internal";
  onChange?:()=>void;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof handoffView>>>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const [recruitmentLink, setRecruitmentLink] = useState("");
  const key = useCommandKey();
  const read = useCallback(
    (signal?: AbortSignal) =>
      mapFetch<Awaited<ReturnType<typeof handoffView>>>(
        "/api/talent-map/handoffs?" + new URLSearchParams({ roleId, side }),
        undefined,
        signal,
      ),
    [roleId, side],
  );
  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) { setData(result); setError(""); }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [read, revision]);
  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      await mapFetch("/api/talent-map/handoffs", key({ roleId, ...body }));
      setData(await read());
      onChange?.();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!data && !error) return <p role="status" className="tm-handoff-loading">正在读取交接任务…</p>;
  if (side === "external" && !data?.rows.length && !error) return null;
  return (
    <section className="tm-card tm-record-handoffs" aria-label="岗位寻访交接">
      <h3>岗位寻访交接</h3>
      {error && (
        <div className="tm-record-feedback">
          <p role="alert">{error}</p>
          <Button size="small" onClick={() => reload(value => value + 1)}>重新加载</Button>
        </div>
      )}
      {data?.rows.map((row) => (
        <article className="tm-event" key={row.id}>
          <b>{row.note}</b>
          <p>负责人 {data.recipients.find(person => person.username === row.recipient)?.name || row.recipient} · 截止 {row.dueOn} · {row.status === "open" ? "待跟进" : "已完成"}</p>
          {row.syncedRecruitmentStatus && <p>招聘进展 · {statusLabel(row.syncedRecruitmentStatus)}</p>}
          {row.status !== "open" && row.result && <p>处理结果 · {row.result}</p>}
          {side === "external" && row.status === "open" && (
            <CommandForm
              label="完成交接"
              formLabel="办理寻访交接"
              className="tm-handoff-result-form"
              busy={busy}
              submit={(f) =>
                act({
                  action: "close",
                  id: row.id,
                  version: row.version,
                  result: f.get("result"),
                })
              }
            >
              <Field label="处理结果">
                <input name="result" required />
              </Field>
            </CommandForm>
          )}
        </article>
      ))}
      {side === "internal" && data && (
        <details className="tm-disclosure">
          <summary tabIndex={0}>交给招聘负责人</summary>
          <CommandForm
            label="发起寻访任务"
            busy={busy}
            submit={(f) => act({ action: "create", ...Object.fromEntries(f), createRequisition: recruitmentLink === "new" })}
          >
            <Field label="招聘负责人">
              <ChoiceSelect
                aria-label="招聘负责人"
                name="recipient"
                defaultValue=""
                required
                placeholder="请选择"
                options={data.recipients.map((r) => ({ value: r.username, label: r.name || r.username }))}
              />
            </Field>
            <Field label="截止日期">
              <DateInput name="dueOn" type="date" required />
            </Field>
            <Field label="岗位补充需求">
              <textarea name="note" required maxLength={1000} />
            </Field>
            {(data.requisitions.length > 0 || data.positions.length > 0 || data.canCreateRequisition) && <Field label="关联招聘">
              <ChoiceSelect
                aria-label="关联招聘"
                value={recruitmentLink}
                placeholder="仅移交寻访任务"
                options={[
                  { value: "", label: "仅移交寻访任务" },
                  ...(data.requisitions.length > 0 ? [{ value: "requisition", label: "关联已有招聘需求" }] : []),
                  ...(data.positions.length > 0 ? [{ value: "position", label: "关联招聘岗位" }] : []),
                  ...(data.canCreateRequisition ? [{ value: "new", label: "新建招聘需求" }] : []),
                ]}
                onValueChange={setRecruitmentLink}
              />
            </Field>}
            {recruitmentLink === "requisition" && <Field label="招聘需求">
              <ChoiceSelect
                aria-label="招聘需求"
                name="recruitmentRequisitionId"
                defaultValue=""
                required
                placeholder="请选择"
                options={data.requisitions.map(item => ({ value: item.id, label: `${item.department} · ${item.title}` }))}
              />
            </Field>}
            {(recruitmentLink === "position" || (recruitmentLink === "new" && data.positions.length > 0)) && <Field label="招聘岗位">
              <ChoiceSelect
                aria-label="招聘岗位"
                name="recruitmentPositionId"
                defaultValue=""
                required={recruitmentLink === "position"}
                placeholder={recruitmentLink === "new" ? "沿用关键岗位信息" : "请选择"}
                options={[
                  ...(recruitmentLink === "new" ? [{ value: "", label: "沿用关键岗位信息" }] : []),
                  ...data.positions.map(item => ({ value: item.id, label: `${item.department} · ${item.title}` })),
                ]}
              />
            </Field>}
            {recruitmentLink === "new" && <Field label="立项原因"><textarea name="businessReason" required maxLength={1000}/></Field>}
          </CommandForm>
        </details>
      )}
    </section>
  );
}

function statusLabel(status: string) {
  const labels: Record<string, string> = { draft: "需求草稿", submitted: "待审批", clarification: "待补充", approved: "已批准",
    assigned: "已分配", staffed: "已落实", open: "招聘中", on_hold: "暂停", filled: "编制已满", closed: "已关闭",
    cancelled: "已取消", rejected: "未批准", hired: "已有候选人入职", position_direct: "岗位直接关联" };
  return labels[status] ?? status;
}
export function MySourcingTasks({ inbox = false, refreshKey = 0 }: { inbox?: boolean;refreshKey?:number }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof myMapTasks>> | null>(null),
    [personal, setPersonal] = useState<PersonalAction[]>([]),
    [error, setError] = useState(""),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    void Promise.all([
      mapFetch<Awaited<ReturnType<typeof myMapTasks>>>(
        "/api/talent-map/handoffs?personal=1",
        undefined,
        c.signal,
      ),
      inbox
        ? mapFetch<PersonalAction[]>(
            "/api/talent-map/internal?personal=1",
            undefined,
            c.signal,
          )
        : Promise.resolve([]),
    ])
      .then(([r, p]) => {
        if (!c.signal.aborted) { setRows(r); setPersonal(p); setError(""); }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(message(e));
      });
    return () => c.abort();
  }, [inbox, revision, refreshKey]);
  const pending = personal.filter((p) => !p.signedAt);
  if (inbox && !rows?.length && !pending.length) return null;
  return (
    <section className={inbox ? "tm-card" : "tc-personal-sourcing"}>
      <header className={inbox ? undefined : "tc-action-header"}><div><h3>{inbox ? "人才地图待办" : "我的寻访待办"}</h3></div></header>
      {error && <p role="alert">{error} <Button size="small" variant="quiet" type="button" onClick={() => refresh(n => n + 1)}>重新加载</Button></p>}
      {!inbox && !error && !rows && <p role="status">正在读取寻访事项…</p>}
      {!inbox && !error && rows?.length === 0 && <div className="tc-empty"><BriefcaseBusiness size={22}/><h4>目前没有待跟进的寻访事项</h4>
        <Button size="small" variant="primary" icon={<ArrowRight size={14}/>} onClick={()=>selectMapTab("external")}>去外部寻访地图</Button></div>}
      {rows?.map((r) => (
        <div className={inbox ? undefined : "tc-action-row"} key={r.kind + r.id}>
          {!inbox && <i className="tc-action-mark" aria-hidden="true"/>}
          <a
            onClick={event=>{
              if(inbox || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
              event.preventDefault();openRecord("external",r.roleId,r.kind==="handoff"?{}:{leadId:r.id});
            }}
            href={
              "/talent-map?" + new URLSearchParams(r.kind === "handoff"
                ? { view: "external", focus: r.roleId, panel: "external", recordRoleId: r.roleId }
                : { view: "external", roleId: r.roleId, leadId: r.id })
            }
          >
            {r.roleTitle} ·{" "}
            {r.kind === "handoff"
              ? "寻访任务"
              : r.kind === "review"
                ? "线索复核"
                : "联系跟进"}{" "}
            · {r.title}
          </a>
          <time dateTime={r.dueOn}>{r.dueOn}</time>
        </div>
      ))}
      {pending.map((p) => (
        <p key={p.id}>
          <a href={"/talent-map?"+new URLSearchParams({tab:"internal",view:"actions",actionId:p.id})}>{p.task}</a>　{p.due}
        </p>
      ))}
    </section>
  );
}
