"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import type { FormEvent, ReactNode } from "react";
import type { Entry, InternalView, NominationConclusion } from "../../db/talentMap/internalTypes";
import {evidenceKey,evidenceReference,probationEvidenceHref} from '../../lib/probation/evidenceReference';
export type Values = Record<string, unknown>;
export type Save = (op: string, values: Values) => void;
export function formValues(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
}
export function Field({
  name,
  label,
  value = "",
  type = "text",
  required = true
}: {
  name: string;
  label: string;
  value?: string;
  type?: string;
  required?: boolean;
}) {
  if (type === "date") return <label>{label}<DateInput name={name} aria-label={label} defaultValue={value} required={required} /></label>;
  return <label>{label}<input name={name} type={type} defaultValue={value} required={required} maxLength={2000} /></label>;
}
function Readiness({
  value = "pending"
}: {
  value?: string;
}) {
  return <label>准备度<ChoiceSelect aria-label="准备度" name="readiness" defaultValue={value} options={[
    { value: "pending", label: "待确认" },
    { value: "developing", label: "培养后复核" },
    { value: "ready", label: "可立即接任" },
  ]} /></label>;
}
function Will({
  value = "pending"
}: {
  value?: string;
}) {
  return <label>员工意愿<ChoiceSelect aria-label="员工意愿" name="willingness" defaultValue={value} options={[
    { value: "pending", label: "待核实" },
    { value: "yes", label: "愿意" },
    { value: "no", label: "暂不愿意" },
  ]} /></label>;
}
export function Axis({
  name,
  label,
  values,
  value
}: {
  name: string;
  label: string;
  values: string[];
  value?: number;
}) {
  return <label>{label}<ChoiceSelect aria-label={label} name={name} defaultValue={value != null ? String(value) : ""} placeholder="待评" options={[
    { value: "", label: "待评" },
    ...values.map((v, i) => ({ value: String(i + 1), label: `${i + 1} · ${v}` })),
  ]} /></label>;
}
function Form({
  title,
  children,
  apply,
  button,
  expanded = false
}: {
  title: string;
  children: ReactNode;
  apply: (values: Record<string, string>) => void;
  button: string;
  expanded?: boolean;
}) {
  if (expanded) return <section className="tm-focused-form"><h4>{title}</h4><form onSubmit={e => apply(formValues(e))}>{children}<Button type="submit" variant="primary">{button}</Button></form></section>;
  return <details><summary tabIndex={0}>{title}</summary><form onSubmit={e => apply(formValues(e))}>{children}<Button type="submit" variant="primary">{button}</Button></form></details>;
}
export function AssessmentForm({
  entry,
  v,
  save,
  expanded = false
}: {
  entry: Entry;
  v: InternalView;
  save: Save;
  expanded?: boolean;
}) {
  const a = entry.assessment;
  return <Form expanded={expanded} title={v.published ? "为待评记录追加更正" : "主管初评与补证安排"} button={v.published ? "追加更正版本" : "保存初评"} apply={data => save(v.published ? "correctPending" : "assess", data)}>
 {v.published && <Field name="reason" label="发布后补证理由" />}
 {(["performance", "potential"] as const).map((axis, i) => <fieldset key={axis}><legend>{i ? "潜力" : "工作表现"}</legend>
 <Axis name={axis} label="档位" values={i ? v.potentialBands : v.performanceBands} value={i ? undefined : a?.material?.band} />
 <Field name={axis + "Evidence"} label="工作实例" value={a?.[axis].text} required={false} />
 <Field name={axis + "Source"} label="材料来源" value={a?.[axis].source} required={false} />
 <Field name={axis + "Date"} label="证据日期" type="date" value={a?.[axis].date} required={false} /></fieldset>)}
 <Field name="skills" label="技能" required={false} value={a?.skills} /><Field name="owner" label="补证人" value={a?.owner} required={false} /><Field name="due" label="补证日期" type="date" value={a?.due} required={false} />
 </Form>;
}
function Conclusion({value}:{value?:NominationConclusion|null}){
  if(!value)return <p>未提名为本岗位继任人选。</p>;
  const readiness={ready:"可立即接任",pending:"待确认",developing:"培养后复核"}[value.readiness];
  const willingness:Record<string,string>={yes:"愿意",no:"暂不愿意",pending:"待核实"};
  return <><p>准备度　{readiness}　意愿　{willingness[value.willingness]} {value.confirmedOn}</p>
    <div><strong>岗位差距</strong><ReadableText text={value.gap} /></div><p>复核日期　{value.reviewOn}</p></>;
}
export function SuccessionForms({
  entry,
  v,
  save,
  only
}: {
  entry: Entry;
  v: InternalView;
  save: Save;
  only?: "nomination" | "development" | "willingness";
}) {
  const n = entry.nomination;
  const options=entry.availableProbationEvidence || [];
  return <>
 {v.published && <section aria-label="发布时的继任结论"><h5>发布时的继任结论</h5><Conclusion value={entry.publishedNomination}/></section>}
 {(v.published || n) && <section aria-label="当前跟进结论"><h5>当前跟进结论</h5><Conclusion value={n}/></section>}
 {entry.probationEvidence && <p><a href={probationEvidenceHref(entry.probationEvidence)}>查看已验收成果 · {entry.probationEvidence.title}</a></p>}
 {!v.published && (!only || only === "nomination") && <Form expanded={only === "nomination"} title={n ? "修改继任提名" : "提名为本岗位继任人选"} button="保存提名" apply={({probationSource,...data}) => {
   const source=options.find(item=>evidenceKey(item)===probationSource);
   save("nominate",{...data,...(source?{probationEvidence:evidenceReference(source)}:entry.probationEvidence?{probationEvidence:null}:{})});
 }}>
 {options.length>0 && <label>引用该员工已验收的试用成果（选填）<ChoiceSelect
   aria-label="引用该员工已验收的试用成果（选填）"
   name="probationSource"
   defaultValue={entry.probationEvidence?evidenceKey(entry.probationEvidence):""}
   placeholder="不引用"
   options={[
     { value: "", label: "不引用" },
     ...options.map(item => ({ value: evidenceKey(item), label: `${item.title} · ${item.acceptedAt.slice(0,10)}` })),
   ]}
 /></label>}
 <Readiness value={n?.readiness} />{v.canManage ? <><Will value={n?.willingness} /><Field name="confirmedOn" label="意愿确认日期" type="date" required={false} value={n?.confirmedOn} /></> : <input type="hidden" name="willingness" value="pending" />}
 <Field name="gap" label="岗位差距及依据" value={n?.gap} /><Field name="reviewOn" label="复核日期" type="date" value={n?.reviewOn} /></Form>}
 {(!only || only === "willingness") && n && v.canManage && <Form expanded={only === "willingness"} title="核实员工意愿" button="保存意愿" apply={data => save("will", data)}><Will value={n.willingness} /><Field name="confirmedOn" label="确认日期" type="date" value={n.confirmedOn} required={false} /></Form>}
 {entry.hasPriority && n && <p>{entry.priority ? "已确认本岗位优先" : "已确认其他岗位优先"}</p>}
 {!only && entry.conflict && n && <><p role="status">该员工同时被其他岗位提名，当前未计入岗位覆盖人数。</p>{v.canSign && <Form title="确认本岗位优先" button="确认优先岗位" apply={d => save("priority", d)}><Field name="reason" label="优先安排理由" /></Form>}</>}
 {n && (!only || only === "development") && <Form expanded={only === "development"} title="安排发展行动" button="保存行动" apply={d => save("action", {
      ...d,
      communicated: d.communicated === "on"
    })}>
 <Field name="task" label="具体任务" /><Field name="assignee" label="负责人账号" /><Field name="reviewer" label="验收经理账号" />
 <Field name="due" label="到期日期" type="date" /><Field name="acceptance" label="验收证据要求" /><label><input type="checkbox" name="communicated" />已与员工本人沟通</label></Form>}
 {(!only || only === "development") && n?.actions.map(action => <article key={action.id}><strong>{action.task}</strong><p>负责人 {action.assignee} · 到期 {action.due} · 验收经理 {action.reviewer}</p><div><strong>验收要求</strong><ReadableText text={action.acceptance} /></div>
 {!action.communicated ? <Button type="submit" variant="primary" onClick={() => save("communicate", {
        actionId: action.id
      })}>确认已与员工沟通</Button> : action.evidence ? <div><strong>员工提交</strong><ReadableText text={action.evidence} /></div> : <p>已沟通，等待员工提交证据。</p>}
 {action.signedAt ? <div>验收人 {action.signedBy} · {action.signedAt.slice(0, 10)}<ReadableText text={action.reason} /></div> : action.evidence && v.canSign && <Form title="验收行动" button="签署并更新准备度" apply={d => save("sign", {
        ...d,
        actionId: action.id
      })}><Readiness value={n.readiness} /><Field name="reason" label="验收结论及依据" /></Form>}</article>)}
 </>;
}
