"use client";

import { Plus, RefreshCw, Copy, Download, Check } from "lucide-react";
import {type ReactNode, useEffect, useId, useRef, useState} from "react";
import {tenantFetch} from "../../lib/client/tenantFetch";
import {Button} from "../components/ui/Button";
import {DialogPresence, ModalShell} from "../components/ui/Dialog";
import {Field} from "../components/ui/Field";
import "./recruitment-intake.css";
import {createInvitationQr} from "../../lib/recruitmentIntake/qr";
import {FIRST_APPLICATION_VERSION, INTAKE_TEMPLATE_VERSION} from "../../lib/recruitmentIntake/schema";
import {ChoiceSelect} from "../components/ui/ChoiceSelect";

type InviteProps = {disabled?: boolean; positionId?: string; positionTitle?: string; sourceCandidateId?: string; positions?: {id:string;title:string;department?:string}[]; renderTrigger?: (open: () => void) => ReactNode};
export function RecruitmentIntakeInvite({disabled = false, positionId, positionTitle, sourceCandidateId, positions, renderTrigger}: InviteProps) {
  const [form, setForm] = useState<'first'|'formal'|null>(null);
  return <>{(positionId || Boolean(positions?.length)) && <Button disabled={disabled} onClick={() => setForm('first')}>邀请首次投递</Button>}
    {renderTrigger ? renderTrigger(() => { if (!disabled) setForm('formal'); }) : <Button icon={<Plus size={16} strokeWidth={1.8}/>} disabled={disabled} onClick={() => setForm('formal')}>{sourceCandidateId ? '邀请补填正式登记' : '邀请候选人填写'}</Button>}
    <DialogPresence>{form && <InviteDialog key={form} open short={form==='first'} onClose={() => setForm(null)} positionId={positionId}
      sourceCandidateId={sourceCandidateId} positions={positions} initialTitle={positionTitle}/>}</DialogPresence></>;
}
function InviteDialog({onClose: closeParent,open=true,onExitComplete,positionId,initialTitle,short,sourceCandidateId,positions}: InviteProps & {open?:boolean;onExitComplete?:()=>void;onClose: () => void;initialTitle?:string;short:boolean}) {
  const formId = useId();
  const [positionTitle, setPositionTitle] = useState(initialTitle || "");
  const [selectedId, setSelectedId] = useState(positionId || "");
  const [link, setLink] = useState<{url: string; expiresAt: string} | null>(null);
  const [qr, setQr] = useState<ReturnType<typeof createInvitationQr> | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const linkKind = short ? '投递' : '登记';
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [open]);
  function onClose() { request.current?.abort(); request.current = null; setBusy(false); closeParent(); }
  async function generate() {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError("");
    try {
      const bodyInput = {templateVersion:short ? FIRST_APPLICATION_VERSION : INTAKE_TEMPLATE_VERSION,
        ...(short || positionId ? {positionId:selectedId} : {positionTitle:positionTitle.trim()}), ...(sourceCandidateId ? {sourceCandidateId} : {})};
      const response = await tenantFetch("/api/recruitment/intake/invites", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(bodyInput), signal: controller.signal});
      const body = await response.json() as {ok?: boolean; data?: {url: string; expiresAt: string}; error?: string};
      if (!response.ok || !body.ok || !body.data) throw new Error(body.error || "暂时无法生成链接，请重试。");
      if (!controller.signal.aborted) {
        setLink(body.data);
        try {setQr(createInvitationQr(body.data.url));}
        catch {setNotice(`二维码暂时无法生成，请复制${linkKind}链接。`);}
      }
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "暂时无法生成链接，请重试。"); }
    finally { if (!controller.signal.aborted) {request.current = null; setBusy(false);} }
  }
  async function copy() {
    try {await navigator.clipboard.writeText(link!.url); setNotice(`${linkKind}链接已复制。`);}
    catch {setNotice("无法自动复制，请选中下方链接手动复制。");}
  }
  function download() {
    if (!qr) return;
    const url = URL.createObjectURL(new Blob([qr.svg], {type: "image/svg+xml"}));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `候选人${linkKind}二维码.svg`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const title = short ? '邀请首次投递' : sourceCandidateId ? '邀请补填正式登记' : '邀请候选人填写';
  return <ModalShell open={open} onExitComplete={onExitComplete} onClose={onClose} title={title} className="ros-intake-dialog"
    secondary={link ? <>{qr && <Button icon={<Download size={16}/>} onClick={download}>下载二维码 SVG</Button>}<Button icon={<Check size={16}/>} onClick={onClose}>完成</Button></> : <Button onClick={onClose}>取消</Button>}
    primary={link ? <Button icon={<Copy size={16}/>} variant="primary" onClick={() => void copy()}>复制链接</Button> : <Button icon={<RefreshCw size={16}/>} form={formId} type="submit" variant="primary" loading={busy} disabled={short && !selectedId}>{short ? '生成投递链接' : '生成登记链接'}</Button>}>
    {!link ? <form id={formId} onSubmit={event => {event.preventDefault(); void generate();}}>
      {short && !positionId ? <Field label="应聘岗位"><ChoiceSelect aria-label="应聘岗位" value={selectedId} disabled={busy} onValueChange={setSelectedId}
        placeholder="选择此次投递的岗位" options={(positions || []).map(p=>({value:p.id,label:p.title,detail:p.department}))}/></Field>
        : <Field label={short ? '应聘岗位' : '应聘职位（选填）'}><input maxLength={120} value={positionTitle} onChange={event => setPositionTitle(event.target.value)} disabled={busy || Boolean(positionId)}/></Field>}
      {error && <p role="alert">{error}</p>}
    </form> : <><Field label={short ? '首次投递链接' : '候选人登记链接'}><input value={link.url} readOnly onFocus={event => event.currentTarget.select()}/></Field><p>有效期至 {new Date(link.expiresAt).toLocaleString("zh-CN")}</p>
      {qr && <figure className="ros-intake-qr"><svg role="img" aria-label={`候选人${linkKind}二维码`} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${qr.size}v${qr.size}H0z`}/><path fill="#000" d={qr.path}/></svg></figure>}
      {notice && <p role="status">{notice}</p>}</>}
  </ModalShell>;
}
