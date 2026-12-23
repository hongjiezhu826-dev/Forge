"use client";
import { ReadableText } from "../components/ui/ReadableText";
import type { GoalItem, GoalJudgment } from "../../lib/probation/types";
import { useState } from "react";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { Progress, VersionBody } from "./Goals";
import {
  Field,
  DateInput,
  FileLinks,
  localDate,
  personLabel,
  signature,
  SubmitForm,
  value,
  type PanelProps,
} from "./shared";

function ManagerAssessment({
  items,
  record,
  send,
}: {
  items: GoalItem[];
  record: PanelProps["record"];
  send: PanelProps["send"];
}) {
  const review = record.review!;
  const [judgments, setJudgments] = useState<
      Record<string, { met: string; note: string }>
    >(() =>
      Object.fromEntries(
        review.judgments.map((j) => [
          j.goalId,
          { met: String(j.met), note: j.note },
        ]),
      ),
    ),
    [note, setNote] = useState(review.managerNote);
  function save(draft: boolean) {
    const entries: GoalJudgment[] = items
      .filter((g) => judgments[g.id]?.met)
      .map((g) => ({
        goalId: g.id,
        met: judgments[g.id].met === "true",
        note: judgments[g.id].note,
      }));
    return send("reviews/manager", {
      judgments: entries,
      note,
      ...(draft ? { draft: true } : {}),
    });
  }
  return (
    <form
      className="pb-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
    >
      {items.map((g) => {
        const j = judgments[g.id] || { met: "", note: "" };
        const selfNote = review.selfItems?.find(item => item.goalId === g.id)?.note;
        const accepted = record.checkins.filter(c => c.goalId === g.id && review.evidenceIds.includes(c.id)).map(c => c.feedback).filter(Boolean).join("\n");
        return (
          <fieldset className="pb-item" key={g.id}>
            <legend>{g.title}</legend>
            <div><small>验收标准</small><ReadableText text={g.standard} /></div>
            {selfNote && <div><strong>员工自评</strong><ReadableText text={selfNote} /></div>}
            <label>
              达成判断
              <ChoiceSelect
                aria-label="达成判断"
                required
                placeholder="待评"
                value={j.met}
                onValueChange={(next) =>
                  setJudgments({
                    ...judgments,
                    [g.id]: { ...j, met: next },
                  })
                }
                options={[
                  { value: "", label: "待评" },
                  { value: "true", label: "达标" },
                  { value: "false", label: "未达标" },
                ]}
              />
            </label>
            {accepted && !j.note && <Button className="pb-inline-choice" type="button" onClick={() => setJudgments({
              ...judgments, [g.id]: { ...j, note: accepted },
            })}>引用该目标的阶段验收意见</Button>}
            <label>
              评价依据
              <textarea
                required
                value={j.note}
                onChange={(e) =>
                  setJudgments({
                    ...judgments,
                    [g.id]: { ...j, note: e.target.value },
                  })
                }
              />
            </label>
          </fieldset>
        );
      })}
      <label>
        转正建议
        <textarea
          required
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="pb-actions">
        <Button type="button" onClick={() => save(true)}>
          保存评估草稿
        </Button>
        <Button variant="primary" type="submit" className="pb-primary">提交主管评估</Button>
      </div>
    </form>
  );
}
export function Review({ record, rights, send, canManuallyClose }: PanelProps) {
  const [rationale, setRationale] = useState("");
  const [decision,setDecision]=useState("");
  const [effectiveDate,setEffectiveDate]=useState("");
  const rv = record.review,
    v = record.versions.find((v) => v.number === rv?.version);
  if (!rv || !v)
    return (
      <section className="pb-card">
        <h2>期末评估</h2>
        <p>
          {record.pendingVersion
            ? "待拟议目标办理完毕，再由 HR 发起评估。"
            : "尚未发起评估。"}
        </p>
        {record.stage === "tracking" && rights.hr && !record.pendingVersion && (
          <Button variant="primary" className="pb-primary" onClick={() => send("reviews/start")}>
            发起期末评估
          </Button>
        )}
      </section>
    );
  const stage = record.stage === "approval" ? "closing" : record.stage;
  const tooEarly=decision==="转正" && effectiveDate>new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"});
  const future = rv.decision === "转正" && Boolean(rv.effectiveOn) &&
    rv.effectiveOn > new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  const basis = (
      <section className="pb-card pb-review-basis" id="pb-review-evidence" tabIndex={-1}>
        <h2>评估依据</h2>
        <p>发起人　{signature(rv.started)}</p>
        {(rights.manager || rights.hr) && (
          <p>
            已判达标 {rv.judgments.filter((j) => j.met).length}/{v.items.length}{" "}
            项 · {v.items.length - rv.judgments.length} 项待评
          </p>
        )}
        <details>
          <summary>查看双方确认记录及完整目标</summary>
          <VersionBody version={v} record={record} />
        </details>
        {v.items.map((g) => {
          const judgment = rv.judgments.find((x) => x.goalId === g.id);
          return (
            <article className="pb-item" key={g.id}>
              <h3>{g.title}</h3>
              <ReadableText text={g.standard} />
              <p>截止 {localDate(g.dueOn)}</p>
              <p>
                <Progress
                  record={record}
                  frozenIds={rv.evidenceIds}
                  version={v.number}
                  goal={g}
                />
              </p>
              {record.checkins
                .filter(
                  (c) => rv.evidenceIds.includes(c.id) && c.goalId === g.id,
                )
                .map((c) => (
                  <div key={c.id}><strong>已验收</strong><ReadableText text={c.note} />
                    <FileLinks caseId={record.id} ids={c.fileIds} />
                  </div>
                ))}
              <div><strong>员工自评</strong><ReadableText text={rv.selfItems?.find((i) => i.goalId === g.id)?.note || "待填写"} /></div>
              {(rights.manager || rights.hr) && (
                <div><strong>主管判断　{judgment ? (judgment.met ? "达标" : "未达标") : "待评"}</strong>
                  {judgment?.note && <ReadableText text={judgment.note} />}
                </div>
              )}
            </article>
          );
        })}
        {rv.selfNote && <div><strong>自评小结</strong><ReadableText text={rv.selfNote} /></div>}
        {rv.managerNote && <div><strong>主管意见</strong><ReadableText text={rv.managerNote} /></div>}
        {rv.history?.map((h, i) => (
          <details key={i}>
            <summary>
              {signature(h.by)} · 退回{h.to === "manager" ? "主管" : "员工"}补充
            </summary>
            <p>
              {h.note}　截止 {localDate(h.dueOn) || "待补日期"}
            </p>
            <div><strong>原自评</strong><ReadableText text={h.review.selfNote} /></div>
            <div><strong>原主管意见</strong><ReadableText text={h.review.managerNote} /></div>
          </details>
        ))}
      </section>
  );
  return (
    <div className="pb-stack pb-review-flow">
      {stage === "self" && rights.employee && (
        <section className="pb-card">
          <h2>员工自评</h2>
          <SubmitForm
            label="提交自评"
            onSubmit={(d) =>
              send("reviews/self", {
                note: value(d, "note"),
                selfItems: v.items.map((g) => ({
                  goalId: g.id,
                  note: value(d, g.id),
                })),
              })
            }
          >
            {v.items.map((g) => (
              <div key={g.id}><Field
                label={g.title}
                name={g.id}
                type="textarea"
                defaultValue={
                  rv.selfItems?.find((x) => x.goalId === g.id)?.note
                }
              /><div><small>验收标准</small><ReadableText text={g.standard} /></div></div>
            ))}
            <Field
              label="自评小结"
              name="note"
              type="textarea"
              required={false}
              defaultValue={rv.selfNote}
            />
          </SubmitForm>
        </section>
      )}
      {stage === "manager" && rights.manager && (
        <section className="pb-card">
          <h2>主管评估</h2>
          <ManagerAssessment items={v.items} record={record} send={send} />
        </section>
      )}
      {stage === "closing" && !rv.recorded && !rv.decided && rights.hr && (
        <section className="pb-card">
          <h2>办理试用期结果</h2>
          <p>主管评估　{rv.managerNote}</p>
          <a className="pb-text-action" href="#pb-review-evidence">查看目标与验收依据</a>
          <SubmitForm
            label={decision==="转正" ? "办理转正" : decision==="转人工办理" ? "登记办理回执" : "办理结果"}
            disabled={!decision || tooEarly}
            onSubmit={(d) =>
              send("reviews/record", {
                decision,
                rationale: value(d, "rationale"),
                effectiveOn: value(d, "effectiveOn"),
                ...(decision==="转人工办理" ? {archiveRef:value(d,"archiveRef")} : {}),
              })
            }
          >
            <label>
              处理结果
              <ChoiceSelect
                aria-label="处理结果"
                name="decision"
                required
                placeholder="请选择"
                value={decision}
                onValueChange={setDecision}
                options={[
                  { value: "", label: "请选择" },
                  { value: "转正", label: "转正" },
                  { value: "转人工办理", label: "转人工办理" },
                ]}
              />
            </label>
            <label>处理依据（选填）<textarea name="rationale" value={rationale} onChange={e => setRationale(e.target.value)}/></label>
            {!rationale && rv.managerNote && <Button className="pb-inline-choice" type="button" onClick={() => setRationale(rv.managerNote)}>引用主管建议</Button>}
            <label>生效日期<DateInput aria-label="生效日期" name="effectiveOn" required value={effectiveDate} onValueChange={setEffectiveDate}/></label>
            {tooEarly && <p role="status">转正生效日为 {localDate(effectiveDate)}，当天起可办理转正。</p>}
            {decision==="转人工办理" && <Field label="员工主档办理记录编号或人工处理凭据" name="archiveRef"/>}
          </SubmitForm>
          <details>
            <summary>退回补充</summary>
            <SubmitForm
              label="提交退回意见"
              onSubmit={(d) =>
                send("reviews/return", {
                  to: value(d, "to"),
                  note: value(d, "note"),
                  dueOn: value(d, "dueOn"),
                })
              }
            >
              <label>
                接手人
                <ChoiceSelect
                  aria-label="接手人"
                  name="to"
                  defaultValue="self"
                  options={[
                    { value: "self", label: `员工 · ${record.employeeName}` },
                    { value: "manager", label: `主管 · ${record.manager.name}` },
                  ]}
                />
              </label>
              <Field label="待补事项及材料" name="note" type="textarea" />
              <Field label="补交截止日" name="dueOn" type="date" />
            </SubmitForm>
          </details>
        </section>
      )}
      {stage==="closing" && !rv.recorded && !rv.decided && !rights.hr && <section className="pb-card"><h2>等待 HR 办理结果</h2>
        <p>主管评估已提交。经办 HR　{personLabel(record.hr)}</p></section>}
      {(rv.decided || rv.recorded) && (
        <section className="pb-card">
          <h2>{rv.decision}</h2>
          {rv.decided && <p>历史审批记录　{signature(rv.decided)}</p>}
          <p>{rv.rationale}</p>
          <p>生效日期　{localDate(rv.effectiveOn)}</p>
          <p>HR 办理　{rv.recorded ? signature(rv.recorded) : future ? "待生效" : "待 HR 办理"}</p>
          {rv.archiveRef && <p>档案办理凭据　{rv.archiveRef}</p>}
          <p>
            结果收悉　
            {rv.received
              ? signature(rv.received)
              : rv.manualClosure
                ? "员工未收悉"
                : "待员工收悉"}
          </p>
          {rv.decided && stage === "closing" && rights.hr && !rv.recorded && (
            rv.decision === "转正" ? (
              !rv.effectiveOn ? <p role="status">请先核对转正生效日。</p> : !future &&
              <Button variant="primary" type="button" onClick={() => void send("reviews/record", {})}>办理转正</Button>
            ) :
            <SubmitForm
              label="登记办理回执"
              onSubmit={(d) =>
                send("reviews/record", { archiveRef: value(d, "archiveRef") })
              }
            >
              <Field
                label="员工主档办理记录编号或人工处理凭据"
                name="archiveRef"
              />
            </SubmitForm>
          )}
          {rv.manualClosure && (
            <section className="pb-item">
              <h3>已人工结案</h3>
              <p>{signature(rv.manualClosure.by)}</p>
              {rights.hr && (
                <>
                  <p>无法送达原因　{rv.manualClosure.reason}</p>
                  <p>处理依据　{rv.manualClosure.basis}</p>
                </>
              )}
            </section>
          )}
          {stage === "closing" && rights.hr && canManuallyClose && (
            <details>
              <summary>登记无法送达并结案</summary>
              <SubmitForm
                label="登记人工结案"
                onSubmit={(d) =>
                  send("reviews/manual-close", {
                    reason: value(d, "reason"),
                    basis: value(d, "basis"),
                  })
                }
              >
                <p>
                  主档办理回执已登记，归档后将标记为“员工未收悉”。
                </p>
                <Field name="reason" label="无法送达原因" type="textarea" />
                <Field
                  name="basis"
                  label="人工处理依据及记录编号"
                  type="textarea"
                />
              </SubmitForm>
            </details>
          )}
          {stage === "closing" && rights.employee && !rv.received && (
            <Button variant="primary"
              className="pb-primary"
              onClick={() => send("reviews/acknowledge")}
            >
              确认收悉
            </Button>
          )}
        </section>
      )}
      {basis}
    </div>
  );
}
