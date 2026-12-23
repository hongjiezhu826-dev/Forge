"use client";
import { ReadableText } from "../components/ui/ReadableText";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import type {
  GoalItem,
  GoalVersion,
  ProbationCase,
} from "../../lib/probation/types";
import { goalProgress } from "../../lib/probation/progress";
import {roleStandardLabel,type RoleStandard} from '../../lib/qualificationRoleStandard';
import {
  DateInput,
  Field,
  FileLinks,
  localDate,
  personLabel,
  signature,
  SubmitForm,
  Upload,
  value,
  type PanelProps,
} from "./shared";

const kinds = {
  quantity: "累计数量",
  threshold: "指标门槛",
  deliverable: "定性交付",
};
export const versionStatuses = {
  draft: "草稿",
  offered: "待员工确认",
  active: "生效",
  returned: "已退回",
  withdrawn: "已撤回",
  superseded: "已替代",
};
const target = (g: GoalItem) =>
  g.target === null
    ? "未填写"
    : [
        g.kind === "threshold" ? (g.direction === "lte" ? "≤" : "≥") : "",
        g.target,
        g.unit,
      ]
        .filter((v) => v !== "")
        .join(" ");
const fields = (g: GoalItem) => ({
  交付物: g.title,
  目标类型: kinds[g.kind],
  约定值: target(g),
  验收标准: g.standard,
  截止日期: localDate(g.dueOn),
  统计期间: g.period || "",
  数据来源: g.source,
});
export function VersionChanges({
  caseId,
  before,
  after,
}: {
  caseId: string;
  before: GoalItem[];
  after: GoalItem[];
}) {
  return (
    <section className="pb-changes">
      <h3>本版调整</h3>
      {after.map((g) => {
        const old = before.find((x) => x.id === g.id);
        if (!old) return <p key={g.id}>新增目标 · {g.title}</p>;
        const oldFields = fields(old);
        const changes = (
          Object.keys(oldFields) as (keyof typeof oldFields)[]
        ).filter((k) => oldFields[k] !== fields(g)[k]);
        const files = old.fileIds.join() !== g.fileIds.join(),
          carry = old.carryIds.join() !== g.carryIds.join();
        if (!changes.length && !files && !carry) return null;
        return (
          <article key={g.id}>
            <strong>{g.title}</strong>
            {changes.map((k) => (
              <p key={k}>
                {k}　{oldFields[k] || "未填写"} → {fields(g)[k] || "未填写"}
              </p>
            ))}
            {files && (
              <div>
                原附件{" "}
                {old.fileIds.length ? (
                  <FileLinks caseId={caseId} ids={old.fileIds} />
                ) : (
                  "无"
                )}{" "}
                → 本版附件{" "}
                {g.fileIds.length ? (
                  <FileLinks caseId={caseId} ids={g.fileIds} />
                ) : (
                  "无"
                )}
              </div>
            )}
            {carry && (
              <p>
                沿用验收记录　{old.carryIds.length} 条 → {g.carryIds.length} 条
              </p>
            )}
          </article>
        );
      })}
      {before
        .filter((g) => !after.some((x) => x.id === g.id))
        .map((g) => (
          <p key={g.id}>移除目标 · {g.title}</p>
        ))}
    </section>
  );
}
export function Progress({
  record,
  version,
  goal,
  frozenIds,
}: {
  frozenIds?: string[];
  record: ProbationCase;
  version: number;
  goal: GoalItem;
}) {
  const p = goalProgress(record, version, goal.id, frozenIds);
  if (goal.kind === "quantity")
    return (
      <span>
        已验收 {p.accepted ?? 0}/{goal.target} {goal.unit}{" "}
        {goal.target
          ? " · " + Math.round(((p.accepted || 0) * 100) / goal.target) + "%"
          : ""}{" "}
        {!frozenIds && (
          <>
            · {p.pending} {goal.unit}待验
          </>
        )}
      </span>
    );
  return (
    <span>
      {p.met === null ? "待核实" : p.met ? "达标" : "未达标"}
      {goal.kind === "threshold" && p.accepted !== null
        ? " · 核实值 " + p.accepted + " " + goal.unit
        : ""}
    </span>
  );
}
export function VersionBody({
  record,
  version,
}: {
  record: ProbationCase;
  version: GoalVersion;
}) {
  return (
    <div className="pb-version-body">
      <p className="pb-version-sigs">
        <span>主管确认　{signature(version.manager)}</span>
        <span>员工确认　{signature(version.employee)}</span>
      </p>
      {version.reason && <div><strong>变更原因</strong><ReadableText text={version.reason} /></div>}
      {version.feedback && <div><strong>办理意见</strong><ReadableText text={version.feedback} /></div>}
      {version.items.map((g) => (
        <article className="pb-item" key={g.id}>
          <h3>{g.title || "待填写交付物"}</h3>
          <ReadableText text={g.standard || "待填写验收标准"} />
          {g.roleStandard && <>
            <div><strong>引用岗位标准</strong><ReadableText text={g.roleStandard.requirement} /></div>
          </>}
          <p className="pb-item-meta">
            {kinds[g.kind]} {g.kind !== "deliverable" && target(g)} · 截止{" "}
            {localDate(g.dueOn) || "待填写"}
          </p>
          {g.kind === "threshold" && (
            <p>
              {g.period} · {g.source}
            </p>
          )}
          <FileLinks caseId={record.id} ids={g.fileIds} />
          {g.carryIds.map((id) => {
            const c = record.checkins.find((x) => x.id === id);
            return (
              c && (
                <p key={id}>
                  沿用原验收结果 · {c.note} {c.acceptedAmount ?? ""}{" "}
                  {g.unit} <FileLinks caseId={record.id} ids={c.fileIds} />
                </p>
              )
            );
          })}
          {["active", "superseded"].includes(version.status) && (
            <p className="pb-progress">
              <Progress record={record} version={version.number} goal={g} />
            </p>
          )}
        </article>
      ))}
    </div>
  );
}
function newGoal(): GoalItem {
  return {
    id: crypto.randomUUID(),
    title: "",
    standard: "",
    dueOn: "",
    kind: "deliverable",
    target: null,
    unit: "",
    direction: "gte",
    source: "",
    period: "",
    fileIds: [],
    carryIds: [],
  };
}
function GoalEditor({
  record,
  send,
  version,
  base,
  applicableStandard,
  onDirty,
  focusRequest=0,
}: {
  record: ProbationCase;
  send: PanelProps["send"];
  version?: GoalVersion;
  base?: GoalVersion;
  applicableStandard?: RoleStandard;
  onDirty?: (v: boolean) => void;
  focusRequest?: number;
}) {
  const [items, setItems] = useState<GoalItem[]>(
    () =>
      version?.items ??
      base?.items.map((g) => ({ ...g, carryIds: [] })) ?? [newGoal()],
  );
  const [reason, setReason] = useState(version?.reason || "");
  const firstField=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(!focusRequest) return;
    const frame=requestAnimationFrame(()=>firstField.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[focusRequest]);
  const revised = version ? version.number > 1 : record.versions.length > 0;
  const update = (id: string, patch: Partial<GoalItem>) => {
    onDirty?.(true);
    setItems((e) => e.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  };
  return (
    <form
      className="pb-form"
      onChange={() => onDirty?.(true)}
      onSubmit={async (e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const publish = submitter?.value === "publish";
        const ok = await send(
          version ? "goal-versions/" + version.number : "goal-versions",
          { items, reason, ...(publish ? { publish: true } : {}) },
          version ? "PATCH" : "POST",
        );
        if (ok) onDirty?.(false);
      }}
    >
      {items.map((g, i) => (
        <fieldset className="pb-item pb-form" key={g.id}>
          <legend>目标 {i + 1}</legend>
          {(applicableStandard || g.roleStandard) && <label>引用岗位标准要求（选填）
            <ChoiceSelect aria-label="引用岗位标准要求（选填）" placeholder="自行填写验收标准"
              value={g.roleStandard ? JSON.stringify([g.roleStandard.id,g.roleStandard.version,g.roleStandard.requirement]) : ''}
              onValueChange={next=>{
                onDirty?.(true);
                if(!next || !applicableStandard){update(g.id,{roleStandard:undefined});return;}
                const requirement=applicableStandard.requirements.find(line=>JSON.stringify([applicableStandard.id,applicableStandard.version,line])===next);
                if(requirement)update(g.id,{standard:requirement,roleStandard:{id:applicableStandard.id,version:applicableStandard.version,orgPositionId:applicableStandard.orgPositionId,requirement}});
              }}
              options={[
                { value: "", label: "自行填写验收标准" },
                ...(g.roleStandard && (!applicableStandard || g.roleStandard.id!==applicableStandard.id || g.roleStandard.version!==applicableStandard.version)
                  ? [{ value: JSON.stringify([g.roleStandard.id,g.roleStandard.version,g.roleStandard.requirement]), label: `已引用 · ${g.roleStandard.requirement}` }]
                  : []),
                ...(applicableStandard?.requirements.map(line=>({ value: JSON.stringify([applicableStandard.id,applicableStandard.version,line]), label: `${roleStandardLabel(applicableStandard)} · ${line}` })) ?? []),
              ]} /></label>}
          <label>
            目标名称 / 交付物
            <input
              ref={i===0 ? firstField : undefined} aria-label="目标名称 / 交付物"
              required
              value={g.title}
              onChange={(e) => update(g.id, { title: e.target.value })}
            />
          </label>
          <label>
            验收标准
            <textarea
              required
              value={g.standard}
              onChange={(e) => update(g.id, { standard: e.target.value })}
            />
          </label>
          <div className="pb-grid">
            <label>
              目标类型
              <ChoiceSelect
                aria-label="目标类型"
                value={g.kind}
                onValueChange={(next) => {
                  onDirty?.(true);
                  update(g.id, {
                    kind: next as GoalItem["kind"],
                    carryIds: [],
                  });
                }}
                options={Object.entries(kinds).map(([v, l]) => ({ value: v, label: l }))}
              />
            </label>
            <label>
              截止日期
              <DateInput
                required aria-label="截止日期"
                value={g.dueOn}
                onValueChange={dateValue => update(g.id, { dueOn: dateValue })}
              />
            </label>
          </div>
          {!g.dueOn && record.endsOn && <Button className="pb-inline-choice" type="button" onClick={() => update(g.id, { dueOn: record.endsOn })}>
            截止日同试用到期日 · {localDate(record.endsOn)}
          </Button>}
          {g.kind !== "deliverable" && (
            <div className="pb-grid">
              <label>
                约定值
                <input
                  required
                  type="number"
                  step="any"
                  value={g.target ?? ""}
                  onChange={(e) =>
                    update(g.id, {
                      target:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </label>
              <label>
                单位
                <input
                  required
                  value={g.unit}
                  onChange={(e) => update(g.id, { unit: e.target.value })}
                />
              </label>
            </div>
          )}
          {g.kind === "threshold" && (
            <div className="pb-grid">
              <label>
                比较方向
                <ChoiceSelect
                  aria-label="比较方向"
                  value={g.direction}
                  onValueChange={(next) => {
                    onDirty?.(true);
                    update(g.id, {
                      direction: next as GoalItem["direction"],
                    });
                  }}
                  options={[
                    { value: "gte", label: "不低于" },
                    { value: "lte", label: "不高于" },
                  ]}
                />
              </label>
              <label>
                统计期间
                <input
                  required
                  value={g.period || ""}
                  onChange={(e) => update(g.id, { period: e.target.value })}
                />
              </label>
              <label>
                数据来源
                <input
                  required
                  value={g.source}
                  onChange={(e) => update(g.id, { source: e.target.value })}
                />
              </label>
            </div>
          )}
          <details className="pb-optional"><summary>目标附件（选填）</summary><Upload
            caseId={record.id}
            ids={g.fileIds}
            onChange={(fileIds) => update(g.id, { fileIds })}
          /></details>
          {record.checkins
            .filter(
              (c) =>
                c.goalId === g.id &&
                c.status === "accepted" &&
                (c.version === record.activeVersion ||
                  base?.items
                    .find((x) => x.id === g.id)
                    ?.carryIds.includes(c.id)),
            )
            .map((c) => (
              <label className="pb-check" key={c.id}>
                <input
                  type="checkbox"
                  checked={g.carryIds.includes(c.id)}
                  onChange={(e) =>
                    update(g.id, {
                      carryIds: e.target.checked
                        ? [...g.carryIds, c.id]
                        : g.carryIds.filter((x) => x !== c.id),
                    })
                  }
                />
                沿用原验收结果 · {c.note}（{c.acceptedAmount ?? "已通过"}{" "}
                {g.unit}）
              </label>
            ))}
          {items.length > 1 && <Button
            type="button"
            onClick={() => {
              onDirty?.(true);
              setItems((it) => it.filter((x) => x.id !== g.id));
            }}
          >
            移除此目标
          </Button>}
        </fieldset>
      ))}
      <Button
        type="button"
        onClick={() => {
          onDirty?.(true);
          setItems((it) => [...it, newGoal()]);
        }}
      >
        添加目标
      </Button>
      {revised && <label>
        变更原因
        <textarea required value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>}
      <div className="pb-form-footer">
        <Button variant="quiet" formNoValidate type="submit" value="draft">保存草稿</Button>
        <Button variant="primary" type="submit" value="publish">发到员工飞书</Button>
      </div>
      {(record.goalDelivery === "needs-review" || record.goalDelivery === "unavailable") && <p>{record.goalDelivery === "needs-review"
        ? "花名册和飞书通讯录中的身份信息有冲突，请联系 HR 核对。"
        : "暂未查到员工的飞书收件地址，可先保存草稿。"}</p>}
    </form>
  );
}
export function Goals({ record, rights, send, applicableStandard, signingCard = false, editRequest=0 }: PanelProps & { signingCard?: boolean; editRequest?:number }) {
  const active = record.versions.find((v) => v.status === "active"),
    pending = record.versions.find(
      (v) => v.status === "offered" || v.status === "draft",
    );
  const history = record.versions
    .filter((v) => v !== pending && v !== active)
    .sort((a, b) => b.number - a.number);
  const [editing, setEditing] = useState(false),
    [dirtyVersion, setDirtyVersion] = useState<number | null>(null);
  const [dismissed,setDismissed]=useState(0);
  const showEditor=editing || editRequest>dismissed;
  const dirty = dirtyVersion !== null && pending?.number === dirtyVersion;
  const open = ["goals", "tracking"].includes(record.stage);
  const canDraft = rights.manager && open;
  return (
    <div className="pb-stack">
      {pending && (
        <section className="pb-card">
          <h2>
            {signingCard ? "本版约定" : versionStatuses[pending.status]}
          </h2>
          {active && (
            <VersionChanges
              caseId={record.id}
              before={active.items}
              after={pending.items}
            />
          )}
          <details open={signingCard || !active}>
            <summary>查看完整目标</summary>
            <VersionBody record={record} version={pending} />
          </details>
          {pending.status === "offered" && rights.employee && (
            <div className="pb-actions pb-signatures">
              <details>
                <summary>提出修改</summary>
                <SubmitForm
                  label="提交修改意见"
                  onSubmit={(d) =>
                    send("goal-versions/" + pending.number + "/return", {
                      note: value(d, "goal") + "：" + value(d, "note"),
                    })
                  }
                >
                  <label>
                    目标
                    <ChoiceSelect
                      aria-label="目标"
                      name="goal"
                      defaultValue={pending.items[0]?.title ?? ""}
                      options={pending.items.map((g) => ({ value: g.title, label: g.title }))}
                    />
                  </label>
                  <Field label="修改原因" name="note" type="textarea" />
                </SubmitForm>
              </details>
              <Button variant="primary"
                className="pb-primary"
                onClick={() =>
                  send("goal-versions/" + pending.number + "/confirm")
                }
              >
                确认此版本
              </Button>
            </div>
          )}
          {pending.status === "draft" && canDraft && (
            <>
              <details className="pb-draft-edit" open={editRequest>dismissed || undefined}>
                <summary>编辑草稿</summary>
                <GoalEditor
                  key={pending.number}
                  record={record}
                  send={send}
                  version={pending}
                  applicableStandard={applicableStandard}
                  base={active}
                  focusRequest={editRequest}
                  onDirty={(v) => setDirtyVersion(v ? pending.number : null)}
                />
              </details>
              {dirty && <p role="status">草稿有未提交的修改。</p>}
              <Button
                disabled={dirty}
                className="pb-primary pb-draft-issue"
                onClick={() =>
                  send("goal-versions/" + pending.number + "/issue")
                }
              >
                发到员工飞书
              </Button>
            </>
          )}
          {canDraft && (
            <details>
              <summary>撤回本版</summary>
              <SubmitForm
                label="确认撤回"
                onSubmit={(d) =>
                  send("goal-versions/" + pending.number + "/withdraw", {
                    note: value(d, "note"),
                  })
                }
              >
                <Field label="撤回原因" name="note" type="textarea" />
              </SubmitForm>
            </details>
          )}
        </section>
      )}
      {active && !signingCard && (
        <section className="pb-card">
          <h2>当前生效目标</h2>
          <VersionBody record={record} version={active} />
        </section>
      )}
      {!active && !pending && !canDraft && (
        <section className="pb-card">
          <h2>
            {open ? "主管尚未填写目标" : "本档案没有已确认的目标"}
          </h2>
          <p>负责主管　{personLabel(record.manager)}</p>
          <p>目标办理期限　{localDate(record.checkOn) || "待补日期"}</p>
        </section>
      )}
      {canDraft && !pending && (
        <section className="pb-card">
          {!active && !history.length ? <h2>填写试用期目标</h2> : <Button onClick={() => {if(showEditor) setDismissed(editRequest);setEditing(!showEditor);}} aria-expanded={showEditor}>
            {showEditor ? "收起编辑" : active ? "调整目标" : "填写试用期目标"}
          </Button>}
          {(showEditor || (!active && !history.length)) && (
            <GoalEditor
              record={record}
              send={send}
              base={active || history[0]}
              focusRequest={editRequest}
              applicableStandard={applicableStandard}
            />
          )}
        </section>
      )}
      {!signingCard && history.map((v) => (
        <details key={v.number} className="pb-card">
          <summary>
            V{v.number} · {versionStatuses[v.status]}
          </summary>
          <VersionBody record={record} version={v} />
        </details>
      ))}
    </div>
  );
}
