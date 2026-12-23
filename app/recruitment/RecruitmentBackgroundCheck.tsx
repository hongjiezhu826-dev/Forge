"use client";

import {useEffect, useId, useRef, useState} from 'react';
import { Download, Mail, RefreshCw, ShieldCheck, X, Check } from "lucide-react";
import {tenantFetch} from '../../lib/client/tenantFetch';
import type {BackgroundCheckSummary, BackgroundOfferOption} from '../../lib/recruitmentBackgroundCheck/schema';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {DialogPresence, ModalShell} from '../components/ui/Dialog';
import {Field} from '../components/ui/Field';
import {CeramicCardSkeleton} from '../components/ui/motion/primitives';
import './recruitment-background-check.css';

const endpoint='/api/recruitment/background-checks';
const labels:Record<BackgroundCheckSummary['status'],string>={sending:'正在发送',sent:'待回签',failed:'发送失败',unknown:'发送结果待核实',submitted:'已回签',revoked:'已撤销'};
async function read<T>(response:Response):Promise<T>{
 const body=await response.json() as {ok?:boolean;data?:T;error?:string};
 if(!response.ok||!body.ok||!body.data)throw new Error(body.error||'操作未完成，请稍后重试。');
 return body.data;
}
type BackgroundTarget = { forOffer?: string; onChanged?: () => void };

export function RecruitmentBackgroundCheck({disabled=false, forOffer, onChanged, triggerLabel="发起背调"}:{disabled?:boolean; triggerLabel?:string} & BackgroundTarget){
 const [open,setOpen]=useState(false);
 return <><Button disabled={disabled} icon={<ShieldCheck size={16}/>} onClick={()=>setOpen(true)}>{triggerLabel}</Button>
  <DialogPresence>{open&&<BackgroundDialog open disabled={disabled} forOffer={forOffer} onChanged={onChanged} onClose={()=>setOpen(false)}/>}</DialogPresence></>;
}
function BackgroundDialog({disabled,onClose,open=true,onExitComplete,forOffer,onChanged}:{open?:boolean;onExitComplete?:()=>void;disabled:boolean;onClose:()=>void} & BackgroundTarget){
 const formId = useId();
 const [offers,setOffers]=useState<BackgroundOfferOption[]>([]),[offerId,setOfferId]=useState(forOffer || '');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [review,setReview]=useState(false),[revoking,setRevoking]=useState(false);
 const [contactName,setContactName]=useState(''),[contactPhone,setContactPhone]=useState(''),[contactEmail,setContactEmail]=useState('');
 const [reload,setReload]=useState(0),[checkedAt,setCheckedAt]=useState(()=>Date.now());
 const request=useRef<AbortController|null>(null),mutation=useRef(false);
 const selected=offers.find(item=>item.offerId===offerId),check=selected?.check;
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  void tenantFetch(endpoint,{signal:controller.signal,cache:'no-store'}).then(read<{offers:BackgroundOfferOption[]}>).then(data=>{if(!controller.signal.aborted){const choices = forOffer ? data.offers.filter(item => item.offerId === forOffer) : data.offers;
     setOffers(choices);setCheckedAt(Date.now());
     if (forOffer) {
       const check = choices[0]?.check;
       setContactName(check?.contactName || '');setContactPhone(check?.contactPhone || '');setContactEmail(check?.contactEmail || '');
     }}})
   .catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'无法加载背调记录。');})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[reload,open,forOffer]);
 useEffect(()=>()=>request.current?.abort(),[open]);
 function select(value:string){
  setOfferId(value);setReview(false);setRevoking(false);setError('');
  const current=offers.find(item=>item.offerId===value)?.check;
  setContactName(current?.contactName||'');setContactPhone(current?.contactPhone||'');setContactEmail(current?.contactEmail||'');
 }
 async function act(action:'send'|'revoke'){
  if(disabled||mutation.current||!selected||action==='send'&&!review||action==='revoke'&&(!revoking||!check))return;
  mutation.current=true;const controller=new AbortController();request.current=controller;setBusy(true);setError('');
  try{
   const input=action==='send'?{action,offerId:selected.offerId,expectedVersion:check?.version??0,contactName:contactName.trim(),contactPhone:contactPhone.trim(),contactEmail:contactEmail.trim()}:{action,checkId:check!.id,expectedVersion:check!.version};
   const updated=await read<BackgroundCheckSummary>(await tenantFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:controller.signal}));
   if(!controller.signal.aborted){setOffers(items=>items.map(item=>item.offerId===selected.offerId?{...item,check:updated}:item));setReview(false);setRevoking(false);onChanged?.();}
  }catch(cause){if(!controller.signal.aborted){setError(cause instanceof Error?cause.message:'操作未完成，请刷新状态后再试。');setReview(false);setRevoking(false);setLoading(true);setReload(value=>value+1);}}
  finally{mutation.current=false;if(!controller.signal.aborted){request.current=null;setBusy(false);}}
 }
 async function download(){
  if(!check||disabled||mutation.current)return;
  mutation.current=true;setBusy(true);setError('');const controller=new AbortController();request.current=controller;
  try{
   const response=await tenantFetch(`${endpoint}/export?id=${encodeURIComponent(check.id)}`,{signal:controller.signal,cache:'no-store'});
   if(!response.ok){await read(response);return;}
   const blob=await response.blob();if(controller.signal.aborted)return;
   const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=`${selected?.candidateName||'候选人'}-背调回签档案.html`;
   document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'档案下载失败。');}
  finally{mutation.current=false;if(!controller.signal.aborted){request.current=null;setBusy(false);}}
 }
 const expired=check?.status==='sent'&&Date.parse(check.expiresAt)<=checkedAt;
 const canSend=!check||(!check.submittedAt&&check.status==='failed');
 const canRevoke=check&&['sent','submitted','unknown'].includes(check.status);
 const sending = review && canSend;
 const editing = selected && canSend && !review;
 return <ModalShell open={open} onExitComplete={onExitComplete} onClose={onClose} busy={busy} title="背调邀请与回签" className="ros-background-dialog"
  secondary={(revoking || sending || editing) && <Button disabled={busy} onClick={revoking ? () => setRevoking(false) : sending ? () => setReview(false) : onClose}>{sending ? "返回修改" : "取消"}</Button>}
  primary={revoking ? <Button variant="danger" icon={<Check size={16}/>} disabled={disabled} loading={busy} onClick={() => void act('revoke')}>确认撤销</Button>
   : sending ? <Button variant="primary" icon={<Mail size={16}/>} disabled={disabled} loading={busy} onClick={() => void act('send')}>确认发送邮件</Button>
   : editing ? <Button variant="primary" type="submit" form={formId} disabled={busy || disabled || !contactName.trim() || !contactPhone.trim() || !contactEmail.trim()} icon={<Mail size={16}/>}>核对发送</Button>
   : undefined}>
  <div className="ros-background-toolbar"><Field label="已发录用通知书的候选人"><ChoiceSelect aria-label="已发录用通知书的候选人" value={offerId} disabled={Boolean(forOffer)||loading||busy||review} placeholder="请选择候选人与岗位" options={[{value:'',label:'请选择候选人与岗位'},...offers.map(item=>({value:item.offerId,label:`${item.candidateName} · ${item.positionTitle}`}))]} onValueChange={select}/></Field><Button disabled={busy||loading||review} icon={<RefreshCw size={16}/>} onClick={()=>{setRevoking(false);setLoading(true);setReload(value=>value+1);}}>刷新状态</Button></div>
  {loading&&<CeramicCardSkeleton label="正在加载…" />}
  {!loading&&!offers.length&&!error&&<p role="status">暂无已发送的录用通知书。</p>}
  {error&&<p role="alert" className="ros-background-error">{error}</p>}
  {selected&&<>
   <dl className="ros-background-summary"><div><dt>候选人</dt><dd>{selected.candidateName}</dd></div><div><dt>岗位</dt><dd>{selected.positionTitle}</dd></div><div><dt>收件邮箱</dt><dd>{selected.email}</dd></div><div><dt>背调状态</dt><dd>{check?(expired?'邀请已过期':labels[check.status]):'未发起'}</dd></div></dl>
   {check?.sentAt&&<p className="ros-background-meta">发送于 {new Date(check.sentAt).toLocaleString('zh-CN')} · 有效期至 {new Date(check.expiresAt).toLocaleString('zh-CN')}</p>}
   {check?.status==='unknown'&&<p role="status">邮件发送结果尚未确认，请先核对邮箱。</p>}
   {check?.status==='sending'&&<p role="status">发送处理中，请稍后刷新状态。</p>}
   {editing&&<form id={formId} onSubmit={event=>{event.preventDefault();if(!disabled&&!busy)setReview(true);}} className="ros-background-form">
    <Field label="联系人员" required><input value={contactName} onChange={event=>setContactName(event.target.value)} placeholder="例如：张敏（招聘 HR）" required maxLength={100} disabled={busy||disabled}/></Field>
    <Field label="撤销授权联系电话" required><input type="tel" value={contactPhone} onChange={event=>setContactPhone(event.target.value)} placeholder="例如：0576-88888888 或 138xxxx8888" required maxLength={80} disabled={busy||disabled}/></Field>
    <Field label="撤销授权联系邮箱" required><input type="email" value={contactEmail} onChange={event=>setContactEmail(event.target.value)} placeholder="例如：hr@company.com" required maxLength={254} disabled={busy||disabled}/></Field>
   </form>}
   {review&&canSend&&<section className="ros-background-review" aria-label="确认背调邀请">
    <h3>确认发送背调邀请</h3><p>将通过飞书邮箱发送背调授权链接，有效期 7 天。</p>
    <dl><div><dt>授权书</dt><dd>S8-07 背调授权书</dd></div><div><dt>联系人员</dt><dd>{contactName}</dd></div><div><dt>撤销授权联系方式</dt><dd>{contactPhone} · {contactEmail}</dd></div></dl>
   </section>}
   {check?.submittedAt&&<p className="ros-background-meta">回签于 {new Date(check.submittedAt).toLocaleString('zh-CN')}</p>}
   {check&&!review&&<div className="ros-background-actions">
    {check.submittedAt&&<Button disabled={disabled||busy} icon={<Download size={16}/>} onClick={()=>void download()}>下载回签档案</Button>}
    {canRevoke&&!revoking&&<Button variant="danger" disabled={disabled||busy} icon={<X size={16}/>} onClick={()=>setRevoking(true)}>撤销背调邀请</Button>}
   </div>}
   {revoking&&<section className="ros-background-review" aria-label="确认撤销背调邀请"><p>撤销后候选人链接将失效。</p></section>}
  </>}
 </ModalShell>;
}
