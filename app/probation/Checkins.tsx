"use client";
import { ReadableText } from "../components/ui/ReadableText";
import { useEffect, useState } from "react";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { openSupplementAmount } from "../../lib/probation/progress";
import type { Checkin, GoalItem } from "../../lib/probation/types";
import {
  Field,
  FileLinks,
  localDate,
  signature,
  SubmitForm,
  Upload,
  value,
  type PanelProps,
} from "./shared";

const statuses = {
  pending: "待主管验收",
  accepted: "已验收",
  supplement: "需补充",
};
function EvidenceForm({
  caseId,
  goal,
  version,
  send,
  previous,
}: {
  caseId: string;
  goal: GoalItem;
  version: number;
  send: PanelProps["send"];
  previous?: Checkin;
}) {
  const [fileIds, setFiles] = useState<string[]>([]);
  return (
    <SubmitForm
      label={previous ? "提交补充材料" : "提交进展"}
      onSubmit={async (d) => {
        const ok = await send("checkins", {
          version,
          goalId: goal.id,
          note: value(d, "note"),
          amount:
            goal.kind === "deliverable" ? null : Number(value(d, "amount")),
          fileIds,
          previousId: previous?.id || "",
        });
        if (ok) setFiles([]);
        return ok;
      }}
    >
      <Field
        label="本期成果及依据"
        name="note"
        type="textarea"
        required={!fileIds.length}
      />
      {goal.kind !== "deliverable" && (
        <Field
          label={"本次报送值（" + goal.unit + "）"}
          type="number"
          name="amount"
        />
      )}
      <Upload caseId={caseId} ids={fileIds} onChange={setFiles} />
    </SubmitForm>
  );
}
function Verification({
  item,
  goal,
  send,
}: {
  item: Checkin;
  goal: GoalItem;
  send: PanelProps["send"];
}) {
  const [status, setStatus] = useState("accepted");
  return (
    <SubmitForm
      label="提交验收意见"
      onSubmit={(d) =>
        send("checkins/" + item.id + "/review", {
          status,
          acceptedAmount:
            status === "accepted" && goal.kind !== "deliverable"
              ? Number(value(d, "acceptedAmount"))
              : null,
          feedback: value(d, "feedback"),
          nextOn: value(d, "nextOn"),
        })
      }
    >
      <label>
        验收结果
        <ChoiceSelect
          aria-label="验收结果"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: "accepted", label: "通过" },
            { value: "supplement", label: "需补充" },
          ]}
        />
      </label>
      {status === "accepted" && goal.kind !== "deliverable" && (
        <Field
          label={"认可值（" + goal.unit + "）"}
          type="number"
          name="acceptedAmount"
          defaultValue={item.amount ?? ""}
        />
      )}
      <Field label="验收依据或待补内容" type="textarea" name="feedback" />
      <Field
        label="下次跟进日期"
        name="nextOn"
        type="date"
        required={status === "supplement"}
      />
    </SubmitForm>
  );
}
export function Checkins({ record, rights, send }: PanelProps) {
  useEffect(()=>{
    const hash=window.location.hash;
    if(!hash.startsWith('#checkin-')) return;
    try {
      const target=document.getElementById(decodeURIComponent(hash.slice(1)));
      if(target){target.focus({preventScroll:true});target.scrollIntoView?.({block:'center'});}
    } catch { /* A malformed fragment cannot identify a record. */ }
  },[record.id,record.revision]);
  const active = record.versions.find((v) => v.number === record.activeVersion);
  const tracking =
    record.stage === "tracking" ||
    (!!record.review?.supplementTo &&
      ["self", "manager"].includes(record.stage));
  return (
    <div className="pb-stack">
      {tracking && active && rights.employee && (
        <section className="pb-card">
          <h2>填报进展</h2>
          {active.items.map((g) => (
            <details key={g.id} open={active.items.length === 1 || undefined}>
              <summary>{g.title}</summary>
              <ReadableText text={g.standard} />
              <EvidenceForm
                caseId={record.id}
                goal={g}
                version={active.number}
                send={send}
              />
            </details>
          ))}
        </section>
      )}
      <section className="pb-card">
        <h2>阶段回顾</h2>
        {!record.checkins.length && (
          <p>暂无进展记录。{!active && "目标经双方确认后可填报进展。"}</p>
        )}
        {[...record.checkins].reverse().map((c) => {
          const g = record.versions
            .find((v) => v.number === c.version)
            ?.items.find((g) => g.id === c.goalId);
          const prior = record.checkins.find((x) => x.id === c.previousId);
          const partial =
            g?.kind === "quantity" &&
            c.status === "accepted" &&
            (c.acceptedAmount ?? 0) < (c.amount ?? 0);
          const supplement = c.status === "supplement" || partial;
          return (
            <article className="pb-item" key={c.id} id={'checkin-'+c.id} tabIndex={-1}>
              <h3>
                {g?.title || "目标记录"}
              </h3>
              <div className="pb-checkin-record">
                <div>
                  <strong>员工提交</strong>
                  <p>{signature(c.submitted)}</p>
                  <ReadableText text={c.note} />
                  {c.amount !== null && (
                    <p>
                      报送 {c.amount} {g?.unit}
                    </p>
                  )}
                  <FileLinks caseId={record.id} ids={c.fileIds} />
                  {prior && (
                    <div>补充自 {signature(prior.submitted)}<ReadableText text={prior.note} /></div>
                  )}
                </div>
                <div>
                  <strong>{statuses[c.status]}</strong>
                  {c.reviewed && (
                    <>
                      <p>{signature(c.reviewed)}</p>
                      <ReadableText text={c.feedback} />
                      {c.acceptedAmount !== null && (
                        <p>
                          认可 {c.acceptedAmount} {g?.unit}
                        </p>
                      )}
                    </>
                  )}
                  {c.nextOn && <p>下次跟进　{localDate(c.nextOn)}</p>}
                </div>
              </div>
              {tracking &&
                c.version === active?.number &&
                g &&
                rights.manager &&
                c.status === "pending" && (
                  <details open={record.checkins.filter(item => item.status === "pending" && item.version === record.activeVersion).length === 1 || undefined}>
                    <summary>验收本次成果</summary>
                    <Verification item={c} goal={g} send={send} />
                  </details>
                )}
              {tracking &&
                c.version === active?.number &&
                g &&
                rights.employee &&
                supplement &&
                openSupplementAmount(record, c) > 0 && (
                  <details>
                    <summary>补交材料</summary>
                    <EvidenceForm
                      caseId={record.id}
                      goal={g}
                      version={c.version}
                      send={send}
                      previous={c}
                    />
                  </details>
                )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
