"use client";

import { DateInput } from "../components/ui/DateInput";
import { ReadableText } from "../components/ui/ReadableText";
import { Check, X } from "lucide-react";
import {tenantFetch as fetch} from '../../lib/client/tenantFetch';
import {useCallback,useEffect,useState} from 'react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {Field} from '../components/ui/Field';
import {ForgeStampButton} from '../components/ui/motion/primitives';
import type {OfferApprovalView,OfferPolicy} from '../../db/recruitment/offerApprovalTypes';
const labels={pending:'待审批',approved:'已批准，可按本版本发录用通知书',returned:'已退回，补充后重新提交',rejected:'本轮方案已拒绝',revoked:'已撤销',expired:'已过期'};
export function RecruitmentOfferApproval({approval,onRecordSent,historyOnly}:{historyOnly?:boolean;approval:OfferApprovalView;onRecordSent:()=>void}){
 return <article className="ros-offer-history"><h4>{labels[approval.status]}</h4><p>有效期至 {new Date(approval.expiresAt).toLocaleString('zh-CN')}</p>
  <p>{approval.snapshot.terms.currency} 月基本工资 {(approval.snapshot.terms.baseMonthlyMinor/100).toFixed(2)}，{approval.snapshot.terms.salaryMonths} 薪；年度浮动 {(approval.snapshot.terms.variableAnnualMinor/100).toFixed(2)}</p>
  {approval.snapshot.terms.otherTerms&&<ReadableText text={approval.snapshot.terms.otherTerms} />}{approval.comment&&<div><b>意见：</b><ReadableText text={approval.comment} /></div>}
  {approval.invalidReason&&<p role="status">{approval.invalidReason}</p>}
  {approval.delivery==='failed'&&<p role="status">飞书发送失败，可在本站处理。</p>}{approval.delivery==='unbound'&&<p>审批人未绑定飞书，待站内处理。</p>}
  {approval.delivery==='paused'&&<p>飞书审批交互已暂停，可在本站处理。</p>}{approval.delivery==='needs_review'&&<p>飞书投递结果待核对，可在本站处理。</p>}
  {approval.consumedAt?<p>已记录发出录用通知书。</p>:!historyOnly&&approval.status==='approved'&&<ForgeStampButton label="记录已发出录用通知书" ariaLabel="记录已发出录用通知书" stampedLabel="已落章记录" sealText="录" allowClickConfirm disabled={!approval.canRecordSent} onConfirm={onRecordSent}/>}
 </article>;
}
type Data={approvals:OfferApprovalView[];approvers:Array<{userId:string;displayName:string}>;profiles:Array<{id:string;version:number}>;policy:OfferPolicy;canManagePolicy:boolean};
async function action(action:string,input:Record<string,unknown>){const response=await fetch('/api/recruitment-os/approvals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,input})});const body=await response.json() as {error?:string;message?:string;result:{id:string;version:number}};if(!response.ok)throw new Error(body.error||body.message||'操作未完成，请刷新后重试。');return body.result;}
export function RecruitmentOfferApprovalRequest({applicationId,stage,onChanged,historyOnly}:{historyOnly?:boolean;applicationId:string;stage:string;onChanged?:()=>void}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[sending,setSending]=useState('');
 const load=useCallback(async(signal?:AbortSignal)=>{const response=await fetch(`/api/recruitment-os/approvals?applicationId=${encodeURIComponent(applicationId)}`,{signal,cache:'no-store'});if(!response.ok)throw new Error(response.status===403?'当前账号没有录用审批管理权限。':'无法读取录用审批。');return await response.json() as Data;},[applicationId]);
 useEffect(()=>{const controller=new AbortController();void load(controller.signal).then(result=>{if(!controller.signal.aborted)setData(result);}).catch(e=>{if(e.name!=='AbortError')setError(e.message);});return()=>controller.abort();},[load]);
 async function perform(work:()=>Promise<unknown>){if(busy)return;setBusy(true);setError('');try{await work();setSending('');onChanged?.();}catch(e){setError(e instanceof Error?e.message:'操作失败。');}finally{try{setData(await load());}catch{/* Keep the operation error visible. */}setBusy(false);}}
 if(!data)return <section className="ros-offer-approval"><h3>录用审批</h3><p role={error?'alert':'status'}>{error||'正在读取审批…'}</p></section>;
 if(historyOnly)return <section className="ros-offer-approval"><h3>历史录用审批</h3>{data.approvals.length ? data.approvals.map(a=><RecruitmentOfferApproval key={a.id} approval={a} historyOnly onRecordSent={()=>{}}/>) : <p>暂无历史审批记录。</p>}</section>;
 return <section className="ros-offer-approval"><h3>录用审批</h3>{error&&<p role="alert">{error}</p>}
  {!data.policy.enforcementEnabledAt&&<p>本企业尚未启用录用通知书审批规则。</p>}
  {!data.policy.enforcementEnabledAt&&['interview','interview_passed'].includes(stage)&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void perform(()=>action('record-sent',{applicationId,sentAt:new Date(String(f.get('sentAt'))).toISOString(),evidence:f.get('evidence')}));}}><Field label="实际发送时间" required><DateInput type="datetime-local" name="sentAt" disabled={busy}/></Field><Field label="发送证据" required><textarea name="evidence" disabled={busy}/></Field><Button icon={<Check size={16} strokeWidth={1.8}/>}  type="submit" disabled={busy}>记录已发出录用通知书</Button></form>}
  {data.canManagePolicy&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void perform(()=>action('policy',{expectedVersion:data.policy.version,enableEnforcement:true,acceptNewRequests:f.get('acceptNewRequests')==='true',approvalTtlHours:Number(f.get('ttl'))}));}}><Field label="新审批请求"><ChoiceSelect aria-label="新审批请求" name="acceptNewRequests" defaultValue={String(data.policy.acceptNewRequests)} disabled={busy} options={[{value:'true',label:'允许提交'},{value:'false',label:'暂停提交'}]}/></Field><Field label="审批有效期（小时）" required><input name="ttl" type="number" min="1" max="8760" defaultValue={data.policy.approvalTtlHours} disabled={busy}/></Field><Button type="submit" disabled={busy}>{data.policy.enforcementEnabledAt?'保存审批规则':'确认启用审批规则'}</Button></form>}
  {['offer','accepted','hired'].includes(stage)&&!data.approvals.length&&<p>历史流程，无审批记录。</p>}
  {['interview','interview_passed'].includes(stage)&&data.policy.enforcementEnabledAt&&!data.policy.acceptNewRequests&&<p>已暂停新审批，发放仍需有效授权。</p>}
  {data.approvals.map(a=><div key={a.id}><RecruitmentOfferApproval approval={a} onRecordSent={()=>setSending(a.id)}/>
   {a.canDecide&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void perform(()=>action('decide',{approvalId:a.id,expectedVersion:a.version,decision:f.get('decision'),comment:f.get('comment'),requestKey:crypto.randomUUID()}));}}>
    <Field label="本轮决定" required><ChoiceSelect aria-label="本轮决定" name="decision" defaultValue="" required disabled={busy} placeholder="请选择" options={[{value:'approved',label:'批准本版本'},{value:'returned',label:'退回补充'},{value:'rejected',label:'拒绝本方案'}]}/></Field><Field label="审批意见（退回或拒绝必填）"><textarea name="comment" maxLength={2000} disabled={busy}/></Field><Button icon={<Check size={16} strokeWidth={1.8}/>}  type="submit" disabled={busy}>确认提交决定</Button>
   </form>}
   {a.canRevoke&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void perform(()=>action('revoke',{approvalId:a.id,expectedVersion:a.version,reason:f.get('reason'),requestKey:crypto.randomUUID()}));}}><Field label="撤销原因" required><input name="reason" maxLength={2000} disabled={busy}/></Field><Button type="submit" disabled={busy}>撤销本轮审批</Button></form>}
   {sending===a.id&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void perform(()=>action('record-sent',{approvalId:a.id,expectedVersion:a.version,sentAt:new Date(String(f.get('sentAt'))).toISOString(),evidence:f.get('evidence')}));}}><Field label="实际发送时间" required><DateInput type="datetime-local" name="sentAt" disabled={busy}/></Field><Field label="发送证据" required><textarea name="evidence" disabled={busy}/></Field><Button icon={<Check size={16} strokeWidth={1.8}/>}  type="submit" disabled={busy}>确认已按批准版本发出</Button><Button icon={<X size={16} strokeWidth={1.8}/>}  disabled={busy} onClick={()=>setSending('')}>取消</Button></form>}
  </div>)}
 </section>;
}
