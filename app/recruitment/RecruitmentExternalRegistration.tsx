import {Fragment, useEffect, useRef, useState} from "react";
import Image from "next/image";
import {Download} from "lucide-react";
import {FIRST_APPLICATION_VERSION, intakeTemplate, validateHandwrittenSignature} from "../../lib/recruitmentIntake/schema";
import {downloadRegistrationPng, fetchRegistrationPhoto, registrationPhotoUrl, type RegistrationExportMetadata} from "../../lib/recruitmentIntake/export";
import {Button} from "../components/ui/Button";
import {SectionHeader} from "../components/ui/SectionHeader";
import {InlineNotice} from "../components/ui/InlineNotice";
import {ChoiceSelect} from "../components/ui/ChoiceSelect";
import type {RecruitmentCandidate} from "./recruitmentTypes";
import "./recruitment-intake.css";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function text(value: unknown) {return typeof value === "string" ? value : "";}

export function candidateRegistrations(candidate: RecruitmentCandidate) {
  const profile = candidate.profilePayload ?? {};
  const first = record(profile.externalRegistration);
  const entries = first ? [{
    key: "first",
    form: first,
    submittedAt: text(profile.externalRegistrationSubmittedAt) || (profile.libraryEntrySource === "external_registration" ? candidate.createdAt : ""),
  }] : [];
  if (Array.isArray(profile.externalRegistrationHistory)) {
    for (const [index, raw] of profile.externalRegistrationHistory.entries()) {
      const entry = record(raw);
      const form = record(entry?.registration);
      if (entry && form) entries.push({key: text(entry.inviteId) || text(entry.sourceCandidateId) || String(index), form, submittedAt: text(entry.submittedAt)});
    }
  }
  const date = (e: typeof entries[number]) => e.submittedAt || text(e.form.filledAt);
  return entries.sort((a, b) => date(b).localeCompare(date(a)));
}

export function talentRoleLabel(candidate: RecruitmentCandidate) {
  const registration = candidateRegistrations(candidate).find(entry => text(entry.form.positionTitle).trim());
  if (registration) return `应聘 · ${text(registration.form.positionTitle).trim()}`;
  return candidate.currentTitle ? `现职 · ${candidate.currentTitle}` : "现职待补充";
}

export function RegistrationHistory({candidate, companyName}: {candidate: RecruitmentCandidate; companyName?: string}) {
  const entries = candidateRegistrations(candidate);
  const [key, setKey] = useState("");
  const entry = entries.find(item => item.key === key) || entries[0];
  if (!entry) return null;
  return <>
    {entries.length > 1 && <ChoiceSelect aria-label="选择登记记录" placeholder="选择登记记录" value={entry.key} onValueChange={setKey}
      options={entries.map((item, index) => ({
        value: item.key,
        label: [item.submittedAt.slice(0, 10) || text(item.form.filledAt), text(item.form.positionTitle)].filter(Boolean).join(" · ") || `登记记录 ${entries.length - index}`,
        detail: `第 ${entries.length - index} 份登记`,
      }))} />}
    <RecruitmentExternalRegistration key={entry.key} value={entry.form} companyName={companyName} submittedAt={entry.submittedAt || text(entry.form.filledAt)} />
  </>;
}
function signaturePreview(value: unknown) {
  try {return validateHandwrittenSignature(value);} catch {return "";}
}

function RegistrationPhoto({data}: {data: Record<string, unknown>}) {
  const [source, setSource] = useState(""), [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const url = registrationPhotoUrl(data);
  useEffect(() => {
    let disposed = false, objectUrl = "";
    void fetchRegistrationPhoto(data).then(blob => {
      if (disposed || !blob) return;
      objectUrl = URL.createObjectURL(blob); setSource(objectUrl);
    }).catch(() => {if (!disposed) setError("照片暂时无法读取，请重试或检查附件权限。");});
    return () => {disposed = true; if (objectUrl) URL.revokeObjectURL(objectUrl);};
  }, [data, attempt]);
  if (!url) return null;
  return <div className="ros-registration-photo">
    {source && <Image src={source} alt="候选人登记照片" width={180} height={240} unoptimized/>}
    {error && <InlineNotice tone="error">{error}<Button onClick={() => {setError(""); setAttempt(attempt + 1);}}>重新读取照片</Button></InlineNotice>}
    <a href={url} download={text(data.photoOriginalName) || "登记照片"}>下载登记照片</a>
  </div>;
}

export function RecruitmentExternalRegistration({value, ...metadata}: {value: unknown} & RegistrationExportMetadata) {
  const [exporting, setExporting] = useState(false), [error, setError] = useState("");
  const exportingRef = useRef(false);
  const data = record(value);
  if (!data) return null;
  if (data.templateVersion === FIRST_APPLICATION_VERSION) return <section className="ros-registration">
    <SectionHeader headingLevel={3} title="首次投递"/>
    <dl>{[["positionTitle","应聘岗位"],["name","姓名"],["phone","联系电话"],["email","电子邮箱"]].map(([key,label]) =>
      text(data[key]) && <Fragment key={key}><dt>{label}</dt><dd>{text(data[key])}</dd></Fragment>)}</dl>
  </section>;
  const template = intakeTemplate(data);
  async function download() {
    if (exportingRef.current) return;
    exportingRef.current = true; setExporting(true); setError("");
    try {await downloadRegistrationPng(data, metadata);}
    catch (cause) {setError(cause instanceof Error ? cause.message : "登记表导出失败，请重试。");}
    finally {exportingRef.current = false; setExporting(false);}
  }
  const basic = new Set(["positionTitle", "name", "phone", "email"]);
  const handwrittenSignature = signaturePreview(data.handwrittenSignature);
  return <section className="ros-registration">
    <SectionHeader headingLevel={3} title="候选人自填登记" actions={<Button icon={<Download size={17} strokeWidth={1.8}/>} loading={exporting} onClick={() => void download()}>导出登记表</Button>}/>
    {error && <InlineNotice tone="error">{error}</InlineNotice>}
    {registrationPhotoUrl(data) && <RegistrationPhoto key={text(data.photoDocumentId)} data={data}/>}
    <dl>{template.fields.filter(field => basic.has(field.key)).map(field => <Fragment key={field.key}><dt>{field.label}</dt><dd>{text(data[field.key]) || "未填写"}</dd></Fragment>)}</dl>
    <details><summary>其他个人信息与本人签名</summary><dl>{template.fields.filter(field => !basic.has(field.key)).map(field => <Fragment key={field.key}><dt>{field.label}</dt><dd>{text(data[field.key]) || "未填写"}</dd></Fragment>)}</dl>
      <p>{template.attestation}</p><p>{data.consent === true ? "本人已确认上述声明。" : "未记录真实性确认。"}</p>
      {handwrittenSignature && <Image alt="候选人手写签名" className="ros-registration-signature" width={900} height={300} src={handwrittenSignature} unoptimized/>}
    </details>
    {template.sections.map(section => {
      const rows = Array.isArray(data[section.key]) ? (data[section.key] as unknown[]).map(record).filter(row => row !== null) : [];
      return <details key={section.key}><summary>{section.label} · {rows.length} 条</summary>{rows.length ? rows.map((row, index) => <dl key={index}>{section.fields.map(field => <Fragment key={field.key}><dt>{field.label}</dt><dd>{text(row[field.key]) || "未填写"}</dd></Fragment>)}</dl>) : <p>未填写</p>}</details>;
    })}
  </section>;
}
