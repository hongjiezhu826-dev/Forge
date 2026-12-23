'use client';
import {localeTag} from '../../features/administration/locale';
import {useAdministrationSwitchLock,useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useCallback,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {RefreshCw,ShoppingCart} from 'lucide-react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {AdministrationPagination} from './AdministrationPagination';
import { ReadableText } from "../components/ui/ReadableText";
import {Field} from '../components/ui/Field';
import {errorMessage,isAbortError,isAuthorizationError,isKnownRejection} from './api';
import type {PurchaseDecision,PurchaseReview,PurchaseReviews} from '../../features/administration/purchaseReviewContracts';
import './purchases.css';

type PurchaseFilter=PurchaseDecision|'all';
type HandledDecision=Exclude<PurchaseDecision,'pending'>;
type DecisionTarget={request:PurchaseReview;decision:HandledDecision;id:string};
type DecisionInput={id:string;requestId:string;decision:HandledDecision;reason:string};
type DecisionAttempt={input:DecisionInput;phase:'submitting'|'uncertain'|'rejected';error:string};
const decisionLabels:Record<PurchaseDecision,string>={pending:'待处理',accepted:'已接受',rejected:'已拒绝'};
const notificationLabels:Record<PurchaseReview['notificationStatus'],string>={'':'暂无通知状态',pending:'等待通知发起人',sending:'正在通知发起人',sent:'已通知发起人',failed:'通知发送失败'};

function DecisionDetails({request}:{request:PurchaseReview}){
 const {t,formatDate}=useAdministrationLocale();
 
 const displayTime=formatDate;
 return <dl className="administration-purchase-decision">
  <div className="administration-purchase-reason"><dt>{t("处理原因")}</dt><dd><ReadableText text={request.reason||t("未记录原因")} /></dd></div>
  <div className="administration-purchase-meta-item"><dt>{t("处理人")}</dt><dd>{request.decidedBy||t("未记录")}</dd></div>
  <div className="administration-purchase-meta-item"><dt>{t("处理时间")}</dt><dd>{request.decidedAt?<time dateTime={request.decidedAt}>{displayTime(request.decidedAt)}</time>:t("未记录")}</dd></div>
  <div className="administration-purchase-meta-item"><dt>{t("结果通知")}</dt><dd data-notification={request.notificationStatus}>{t(notificationLabels[request.notificationStatus])}</dd></div>
 </dl>;
}

export function PurchasesPanel({onAuthorizationLost}:{onAuthorizationLost:()=>void}){
 const {t,locale,localizeRecord,formatDate,message}=useAdministrationLocale();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const displayTime=formatDate;
 const displayRequest=(request:PurchaseReview)=>request.kind==='new_item'?request:localizeRecord(request);
 const [selection,setSelection]=useState<{status:PurchaseFilter;page:number}>({status:'pending',page:1});
 const [data,setData]=useState<PurchaseReviews|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const formId=useId();
 const [target,setTarget]=useState<DecisionTarget|null>(null),[dialogOpen,setDialogOpen]=useState(false),[reason,setReason]=useState(''),[formError,setFormError]=useState('');
 const [attempt,setAttempt]=useState<DecisionAttempt|null>(null),[lastResult,setLastResult]=useState<PurchaseReview|null>(null),[authorizationLost,setAuthorizationLost]=useState(false);
 const [receiptLoading,setReceiptLoading]=useState(false),[receiptError,setReceiptError]=useState('');
 const listGeneration=useRef(0),listAbort=useRef<AbortController|null>(null),mutationGeneration=useRef(0),mutationLock=useRef(false);
 const lastResultRef=useRef<PurchaseReview|null>(null),receiptAbort=useRef<AbortController|null>(null);
 const active=useRef(true),unauthorized=useRef(false),attemptRef=useRef<DecisionAttempt|null>(null),reasonInput=useRef<HTMLTextAreaElement>(null);
 const busy=attempt?.phase==='submitting',uncertain=attempt?.phase==='uncertain';
 useAdministrationSwitchLock(busy||uncertain||dialogOpen);

 const loseAuthorization=useCallback(()=>{
  if(!active.current||unauthorized.current)return;
  unauthorized.current=true;
  listGeneration.current++;listAbort.current?.abort();receiptAbort.current?.abort();mutationGeneration.current++;mutationLock.current=false;attemptRef.current=null;lastResultRef.current=null;
  setData(null);setLastResult(null);setReceiptLoading(false);setReceiptError('');setTarget(null);setDialogOpen(false);setReason('');setAttempt(null);setFormError('');setError('');setLoading(false);setAuthorizationLost(true);
  onAuthorizationLost();
 },[onAuthorizationLost]);

 const loadReceipt=useCallback(async(requestId:string,token:number)=>{
  receiptAbort.current?.abort();
  const controller=new AbortController();receiptAbort.current=controller;
  setReceiptLoading(true);setReceiptError('');
  try{
   const result=await administrationGet<{request:PurchaseReview}>(`/api/administration?view=purchase&requestId=${encodeURIComponent(requestId)}`,{signal:controller.signal});
   if(!active.current||token!==listGeneration.current||lastResultRef.current?.id!==requestId||unauthorized.current)return;
   if(!result.request||result.request.id!==requestId||!['accepted','rejected'].includes(result.request.decision))throw new Error(t("通知状态暂时无法加载。"));
   lastResultRef.current=result.request;setLastResult(result.request);
  }catch(caught){
   if(!active.current||token!==listGeneration.current||lastResultRef.current?.id!==requestId||isAbortError(caught))return;
   if(isAuthorizationError(caught)){loseAuthorization();return;}
   setReceiptError(errorMessage(caught,t("通知状态暂时无法加载。")));
  }finally{
   if(active.current&&token===listGeneration.current&&lastResultRef.current?.id===requestId){setReceiptLoading(false);receiptAbort.current=null;}
  }
 },[loseAuthorization,administrationGet,t]);

 const load=useCallback(async(status:PurchaseFilter,page:number)=>{
  if(!active.current||unauthorized.current)return;
  const token=++listGeneration.current;
  listAbort.current?.abort();
  const controller=new AbortController();listAbort.current=controller;
  setLoading(true);setError('');
  if(lastResultRef.current)void loadReceipt(lastResultRef.current.id,token);
  try{
   const result=await administrationGet<PurchaseReviews>(`/api/administration?view=purchases&status=${status}&page=${page}`,{signal:controller.signal});
   if(!active.current||token!==listGeneration.current||unauthorized.current)return;
   if(!Array.isArray(result.requests)||!Number.isInteger(result.total)||result.total<0||!Number.isInteger(result.page)||result.page<1||result.pageSize!==25)throw new Error(t("采购需求加载失败，请重试。"));
   const lastPage=Math.max(1,Math.ceil(result.total/result.pageSize));
   if(result.requests.length===0&&page>lastPage){
    setData(null);setSelection({status,page:lastPage});
    return;
   }
   setData(result);
  }catch(caught){
   if(!active.current||token!==listGeneration.current||isAbortError(caught))return;
   if(isAuthorizationError(caught)){loseAuthorization();return;}
   setError(errorMessage(caught,t("采购需求加载失败，请重试。")));
  }finally{
   if(active.current&&token===listGeneration.current){setLoading(false);listAbort.current=null;}
  }
 },[loseAuthorization,loadReceipt,administrationGet,t]);

 useEffect(()=>{
  active.current=true;
  const lists=listGeneration,mutations=mutationGeneration;
  return()=>{active.current=false;lists.current++;listAbort.current?.abort();receiptAbort.current?.abort();mutations.current++;};
 },[]);
 useEffect(()=>{
  let current=true;
  const lists=listGeneration;
  void Promise.resolve().then(()=>{if(current)void load(selection.status,selection.page);});
  return()=>{current=false;lists.current++;listAbort.current?.abort();receiptAbort.current?.abort();};
 },[selection,load]);

 const select=(status:PurchaseFilter,page:number)=>{
  listGeneration.current++;listAbort.current?.abort();receiptAbort.current?.abort();
  setData(null);setError('');setLoading(true);setSelection({status,page});
 };
 const openDecision=(request:PurchaseReview,decision:HandledDecision)=>{
  if(mutationLock.current||attemptRef.current?.phase==='uncertain'||unauthorized.current)return;
  setTarget({request,decision,id:crypto.randomUUID()});setReason('');setFormError('');setAttempt(null);attemptRef.current=null;setDialogOpen(true);
 };
 const closeDialog=()=>{
  if(mutationLock.current)return;
  setDialogOpen(false);
  if(attemptRef.current?.phase!=='uncertain'){setTarget(null);setReason('');setFormError('');setAttempt(null);attemptRef.current=null;}
 };
 const changeReason=(value:string)=>{
  if(mutationLock.current||attemptRef.current?.phase==='uncertain')return;
  setReason(value);setFormError('');
  if(attemptRef.current&&attemptRef.current.input.reason!==value.trim()){
   attemptRef.current=null;setAttempt(null);setTarget(current=>current?{...current,id:crypto.randomUUID()}:null);
  }
 };
 const submit=async(event:FormEvent)=>{
  event.preventDefault();
  if(!target||mutationLock.current||unauthorized.current)return;
  const trimmed=reason.trim();
  if(!trimmed){setFormError(t("请填写处理原因。"));reasonInput.current?.focus();return;}
  if(trimmed.length>300){setFormError(t("处理原因不能超过 300 字。"));reasonInput.current?.focus();return;}
  const input=attemptRef.current?.input??{id:target.id,requestId:target.request.id,decision:target.decision,reason:trimmed};
  const nextAttempt:DecisionAttempt={input,phase:'submitting',error:''};
  const token=++mutationGeneration.current;
  mutationLock.current=true;attemptRef.current=nextAttempt;setAttempt(nextAttempt);setFormError('');
  try{
   const result=await administrationPost<{request:PurchaseReview}>('decide_purchase',input);
   if(!active.current||token!==mutationGeneration.current||unauthorized.current)return;
   if(!result.request||result.request.id!==input.requestId||result.request.decision==='pending')throw new Error(t("暂时无法确认处理结果，请重试确认。"));
   lastResultRef.current=result.request;setLastResult(result.request);setReceiptError('');setDialogOpen(false);setTarget(null);setReason('');setAttempt(null);attemptRef.current=null;
   setData(null);
   void load(selection.status,selection.page);
  }catch(caught){
   if(!active.current||token!==mutationGeneration.current)return;
   if(isAuthorizationError(caught)){loseAuthorization();return;}
   const failedAttempt:DecisionAttempt={input,phase:isKnownRejection(caught)?'rejected':'uncertain',error:errorMessage(caught,t("暂时无法确认处理结果，请重试确认。"))};
   attemptRef.current=failedAttempt;setAttempt(failedAttempt);
  }finally{if(token===mutationGeneration.current)mutationLock.current=false;}
 };

 if(authorizationLost)return <p className="administration-error" role="alert">{t("管理权限已变更，无法继续查看采购需求。")}</p>;
 const requests=data?.requests??[],total=data?.total??0,page=data?.page??selection.page,maxPage=Math.max(1,Math.ceil(total/25));
 const action=target?.decision==='accepted'?t("接受"):t("拒绝");
 return <div className="administration-purchases">
  <div className="administration-toolbar administration-purchases-toolbar">

   <div className="administration-purchases-filters">
    <Field label={t("处理状态")}><ChoiceSelect compact aria-label={t("处理状态")} value={selection.status} disabled={busy} onValueChange={next=>select(next as PurchaseFilter,1)} options={[{value:'pending',label:t("待处理")},{value:'accepted',label:t("已接受")},{value:'rejected',label:t("已拒绝")},{value:'all',label:t("全部")}]} /></Field>
    <Button size="small" aria-label={t("刷新采购需求")} icon={<RefreshCw size={15}/>} loading={loading||receiptLoading} disabled={busy} onClick={()=>void load(selection.status,selection.page)}>{t("刷新")}</Button>
   </div>
  </div>
  {uncertain&&target&&<div className="administration-purchase-uncertain" role="status"><span>“{displayRequest(target.request).name}{t("”的处理结果尚未确认。")}</span><Button size="small" onClick={()=>setDialogOpen(true)}>{t("继续确认")}</Button></div>}
  {lastResult&&<section className="administration-purchase-receipt" aria-label={t("最近处理结果")} aria-busy={receiptLoading}>
   <div className="administration-purchase-heading"><h2>{t("最近处理结果")}</h2><span className="administration-status" data-purchase-state={lastResult.decision}>{t(decisionLabels[lastResult.decision])}</span></div>
   <p className="administration-purchase-saved" role="status">“{displayRequest(lastResult).name}{t("”的处理结果已保存。")}</p>
   <DecisionDetails request={lastResult}/>
   {receiptLoading&&<p className="administration-hint" role="status">{t("正在更新通知状态…")}</p>}
   {receiptError&&<p className="administration-error" role="alert">{t("处理结果已保存，通知状态暂未更新：")}{message(receiptError)}</p>}
  </section>}
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={loading||busy} onClick={()=>void load(selection.status,selection.page)}>{t("重新加载采购需求")}</Button></div>}
  <div aria-busy={loading} className="administration-purchase-list">
   {loading?<p className="administration-hint" role="status">{t("正在加载采购需求…")}</p>:requests.length===0&&!error?<div className="administration-empty"><ShoppingCart size={32} aria-hidden="true"/><h2>{selection.status==='pending'?t("暂无待处理采购需求"):t("暂无符合条件的采购需求")}</h2></div>:requests.map(request=>{const localized=displayRequest(request);return <article className="administration-purchase" key={request.id} aria-label={localized.name}>
    <div className="administration-purchase-heading">
     <div className="administration-purchase-title">
      <h2>{localized.name}</h2>
      <span className="administration-purchase-chip">{request.quantity.toLocaleString(localeTag(locale))} {localized.unit}</span>
      <span className="administration-purchase-chip administration-purchase-chip--muted">{request.kind==='new_item'?t("新增物品"):t("缺货补充")}</span>
     </div>
     <div className="administration-purchase-head-end">
      <span className="administration-status" data-state={request.decision} data-purchase-state={request.decision}>{t(decisionLabels[request.decision])}</span>
      {request.decision==='pending'&&<div className="administration-purchase-actions"><Button size="small" disabled={busy||uncertain} onClick={()=>openDecision(request,'rejected')}>{t("拒绝")}</Button><Button size="small" variant="primary" disabled={busy||uncertain} onClick={()=>openDecision(request,'accepted')}>{t("接受")}</Button></div>}
     </div>
    </div>
    <dl className="administration-purchase-details">
     <div className="administration-purchase-meta-item"><dt>{t("申请人")}</dt><dd><span>{request.requesterName||request.requesterUsername||t("未记录申请人")}</span>{request.requesterName&&request.requesterUsername&&<span className="administration-purchase-username">{request.requesterUsername}</span>}</dd></div>
     <div className="administration-purchase-meta-item"><dt>{t("申请时间")}</dt><dd><time dateTime={request.createdAt}>{displayTime(request.createdAt)}</time></dd></div>
     <div className="administration-purchase-meta-item"><dt>{t("规格")}</dt><dd>{localized.specification||t("未填写规格")}</dd></div>
     <div className="administration-purchase-meta-item administration-purchase-purpose"><dt>{t("用途")}</dt><dd><ReadableText text={request.note||t("未填写用途")} /></dd></div>
    </dl>
    {request.decision!=='pending'&&<DecisionDetails request={request}/>}
   </article>;})}
  </div>
  {!loading&&total>0&&<div className="administration-pagination">{maxPage>1?<AdministrationPagination total={total} page={page} pageCount={maxPage} disabled={Boolean(busy)} onPageChange={next=>select(selection.status,next)}/>:<span>{t('共 {0} 条',{'0':total})}</span>}</div>}

  {dialogOpen&&target&&<Dialog open title={t("{0}采购需求", {"0":action})} closeLabel={t("关闭处理窗口")} className="administration-purchase-dialog" initialFocusRef={reasonInput} onClose={closeDialog} busy={busy}
   secondary={<Button disabled={busy} onClick={closeDialog}>{uncertain?t("稍后确认"):t("取消")}</Button>}
   primary={<Button type="submit" form={formId} loading={busy} variant={target.decision==='accepted'?'primary':'danger'}>{uncertain?t("重试确认"):t("确认{0}", {"0":action})}</Button>}>
   <form id={formId} noValidate onSubmit={event=>void submit(event)}>
    <div className="administration-claim-item"><div><strong>{displayRequest(target.request).name}</strong><p>{displayRequest(target.request).specification||t("未填写规格")} · {target.request.quantity.toLocaleString(localeTag(locale))} {displayRequest(target.request).unit}</p><p>{t("申请人：")}{target.request.requesterName||target.request.requesterUsername||t("未记录申请人")}</p></div></div>
    <Field label={t("处理原因")} required error={message(formError)}><textarea ref={reasonInput} rows={4} maxLength={300} readOnly={busy||uncertain} value={reason} onChange={event=>changeReason(event.target.value)}/></Field>
    {attempt?.error&&<p className="administration-error" role="alert">{message(attempt.error)}</p>}

   </form>
  </Dialog>}
 </div>;
}
