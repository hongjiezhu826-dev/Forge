'use client';

import { DateInput } from "../components/ui/DateInput";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import {useAdministrationSwitchLock,useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useCallback,useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {ChevronDown,ClipboardList,Download,ExternalLink,MoreHorizontal,RefreshCw,Search,Trash2} from 'lucide-react';
import {ActionBar} from '../components/ui/ActionBar';
import {Button} from '../components/ui/Button';
import {DialogPresence} from '../components/ui/Dialog';
import {AdministrationPagination} from './AdministrationPagination';
import {Field} from '../components/ui/Field';
import {Menu,MenuItem} from '../components/ui/Menu';
import {CleanupDialog} from './CleanupDialog';
import {deliveryLabels,type SupplyRecord} from '../../features/administration/contracts';
import {emptyRecordFilter,type SupplyRecordDetails,type SupplyRecordFilter,type SupplyRecordGroup,type SupplyRecordGroups,type SupplyRecordStatus,type SupplyRecordView,type SupplyVisibility} from '../../features/administration/recordContracts';
import {errorMessage,isAbortError,isAuthorizationError,isKnownRejection} from './api';

type RecordView='active'|'trash';
type FilterDraft={q:string;from:string;to:string;status:SupplyRecordStatus|''};
export type RecordListLocation={warehouseId:string;view:RecordView;draft:FilterDraft;filters:SupplyRecordFilter;page:number};
type DetailState={records:SupplyRecordView[];total:number;page:number;loading:boolean;error:string};
type PendingMutation={action:'trash_record'|'restore_record'|'purge_record';input:{id:string;requestId:string;version:number};message:string;phase:'submitting'|'uncertain'|'failed'};
const isPendingDelivery=(row:SupplyRecord)=>['pending','sending'].includes(row.notificationStatus)||['pending','sending'].includes(row.ledgerStatus)||['pending','sending'].includes(row.returnStatus??'')||['pending','sending'].includes(row.returnLedgerStatus??'');
const emptyDraft:FilterDraft={q:'',from:'',to:'',status:''};
const filterSearch=(filter:SupplyRecordFilter)=>{const params=new URLSearchParams();for(const key of ['q','from','to','status'] as const)if(filter[key])params.set(key,filter[key]);return params.toString();};
/** Dates are Beijing calendar days, so the API receives timezone-explicit ISO boundaries. */
const dateBoundary=(value:string,end:boolean)=>value?new Date(`${value}T${end?'23:59:59.999':'00:00:00.000'}+08:00`).toISOString():'';

/**
 * Grouped records and recycle bin. Every view change invalidates in-flight list/detail responses so a
 * slower active-view reply can never overwrite trash (or another page) content.
 */
export function RecordsPanel({baseUrl,canManage=true,onAuthorizationLost,initialLocation,onLocationChange}:{baseUrl:string;canManage?:boolean;onAuthorizationLost:()=>void;initialLocation?:RecordListLocation;onLocationChange?:(value:RecordListLocation)=>void}){
 const {t,localizeRecord,formatDate,message,warehouseId}=useAdministrationLocale();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const fulfillFormId=useId();
 const date=formatDate;
 const [cleanup,setCleanup]=useState(false);
 const [view,setView]=useState<RecordView>(canManage && initialLocation?.view === 'trash' ? 'trash' : 'active');
 const [groups,setGroups]=useState<SupplyRecordGroup[]>([]);
 const [total,setTotal]=useState(0),[page,setPage]=useState(initialLocation?.page ?? 1);
 const [loading,setLoading]=useState(true),[error,setError]=useState('');
 const [draft,setDraft]=useState<FilterDraft>(initialLocation?.draft ?? emptyDraft),[filters,setFilters]=useState<SupplyRecordFilter>(initialLocation?.filters ?? emptyRecordFilter);
 const capturedSearch=useRef(false);
 const captureSearch=useCallback((input:HTMLInputElement|null)=>{
  if(!input || capturedSearch.current)return;
  capturedSearch.current=true;
  const typed=input.value;
  if(typed) setDraft(current=>current.q===typed?current:{...current,q:typed});
 },[]);
 const [expanded,setExpanded]=useState<string[]>([]),[details,setDetails]=useState<Record<string,DetailState>>({});
 const [confirm,setConfirm]=useState<SupplyRecord|null>(null),[purge,setPurge]=useState<SupplyRecord|null>(null),[mutation,setMutation]=useState<PendingMutation|null>(null);
 const [fulfillTarget,setFulfillTarget]=useState<{row:SupplyRecordView;id:string}|null>(null),[fulfillQuantity,setFulfillQuantity]=useState(''),[fulfillBusy,setFulfillBusy]=useState(false),[fulfillError,setFulfillError]=useState(''),[rowError,setRowError]=useState('');
 const viewRef=useRef<RecordView>(view),listToken=useRef(0),listAbort=useRef<AbortController|null>(null);
 const detailTokens=useRef<Map<string,number>>(new Map()),detailAborts=useRef<Map<string,AbortController>>(new Map());
 const expandedRef=useRef(expanded),detailsRef=useRef(details),pageRef=useRef(page),filtersRef=useRef(filters);
 expandedRef.current=expanded;detailsRef.current=details;pageRef.current=page;filtersRef.current=filters;

 const fetchGroups=useCallback(async(nextPage:number,nextView:RecordView,silent=false):Promise<SupplyRecordGroups|null>=>{
  const token=++listToken.current;
  listAbort.current?.abort();
  const controller=new AbortController();
  listAbort.current=controller;
  if(!silent)setLoading(true);
  if(!silent)setError('');
  try{
   const query=filterSearch(filtersRef.current),result=await administrationGet<SupplyRecordGroups>(`/api/administration?view=record_groups&trash=${nextView==='trash'?1:0}&page=${nextPage}${query?`&${query}`:''}`,{signal:controller.signal});
   if(token!==listToken.current||viewRef.current!==nextView)return null;
   if(!Array.isArray(result.groups))throw new Error(t("领用记录加载失败，请重试。"));
   setGroups(result.groups);setTotal(result.total);setPage(result.page);setLoading(false);
   if(result.groups.length===0&&result.total>0&&result.page>1){
    setPage(Math.max(1,Math.ceil(result.total/result.pageSize)));
    return null;
   }
   return result;
  }catch(caught){
   if(token!==listToken.current)return null;
   if(!silent)setLoading(false);
   if(isAbortError(caught))return null;
   if(isAuthorizationError(caught)){onAuthorizationLost();return null;}
   if(!silent)setError(errorMessage(caught,t("领用记录加载失败，请重试。")));
   return null;
  }
 },[onAuthorizationLost,administrationGet,t]);

 useEffect(()=>{void fetchGroups(page,view);},[page,view,filters,fetchGroups]);
 useEffect(()=>{if(warehouseId)onLocationChange?.({warehouseId,view,draft,filters,page});},[warehouseId,view,draft,filters,page,onLocationChange]);

 const loadDetails=useCallback(async(key:string,nextPage:number)=>{
  const token=(detailTokens.current.get(key)??0)+1;
  detailTokens.current.set(key,token);
  detailAborts.current.get(key)?.abort();
  const controller=new AbortController();
  detailAborts.current.set(key,controller);
  const viewAtStart=viewRef.current;
  setDetails(current=>({...current,[key]:{records:current[key]?.records??[],total:current[key]?.total??0,page:nextPage,loading:true,error:''}}));
  try{
   const query=filterSearch(filtersRef.current),result=await administrationGet<SupplyRecordDetails>(`/api/administration?view=record_group&trash=${viewAtStart==='trash'?1:0}&key=${encodeURIComponent(key)}&page=${nextPage}${query?`&${query}`:''}`,{signal:controller.signal});
   if(detailTokens.current.get(key)!==token||viewRef.current!==viewAtStart)return;
   setDetails(current=>({...current,[key]:{records:result.records,total:result.total,page:result.page,loading:false,error:''}}));
  }catch(caught){
   if(detailTokens.current.get(key)!==token||viewRef.current!==viewAtStart)return;
   if(isAbortError(caught))return;
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   setDetails(current=>({...current,[key]:{records:current[key]?.records??[],total:current[key]?.total??0,page:nextPage,loading:false,error:errorMessage(caught,t("明细加载失败，请重试。"))}}));
  }
 },[onAuthorizationLost,administrationGet,t]);

 const abortDetails=()=>{
  detailAborts.current.forEach(controller=>controller.abort());
  detailAborts.current.clear();detailTokens.current.clear();
 };
 const switchView=(next:RecordView)=>{
  if(next===viewRef.current)return;
  if(mutation?.phase==='submitting'||mutation?.phase==='uncertain')return;
  viewRef.current=next;listToken.current++;abortDetails();
  const nextFilters=next==='trash'?{...filtersRef.current,status:'' as const}:filtersRef.current;
  filtersRef.current=nextFilters;setFilters(nextFilters);
  if(next==='trash')setDraft(current=>({...current,status:''}));
  setView(next);setPage(1);setGroups([]);setTotal(0);setExpanded([]);setDetails({});setError('');setConfirm(null);setRowError('');setMutation(null);
 };
 const applyFilters=()=>{
  const next:SupplyRecordFilter={q:draft.q.trim(),from:dateBoundary(draft.from,false),to:dateBoundary(draft.to,true),status:viewRef.current==='trash'?'':draft.status};
  filtersRef.current=next;setDraft(current=>({...current,q:next.q,status:next.status}));setFilters(next);
  setPage(1);setExpanded([]);setDetails({});abortDetails();
 };
 const resetFilters=()=>{
  const next:SupplyRecordFilter={...emptyRecordFilter};filtersRef.current=next;setDraft({...emptyDraft});setFilters(next);
  setPage(1);setExpanded([]);setDetails({});abortDetails();setError('');
 };
 const exportRecords=()=>{
  const query=filterSearch(filtersRef.current);
  window.open(`/api/administration?view=records_export&warehouseId=${warehouseId}&trash=${viewRef.current==='trash'?1:0}${query?`&${query}`:''}`,'_blank','noopener');
 };
 const reload=useCallback(async()=>{
  const result=await fetchGroups(pageRef.current,viewRef.current);
  if(!result)return;
  const keys=expandedRef.current.filter(key=>result.groups.some(group=>group.key===key));
  setDetails(current=>{
   const next:Record<string,DetailState>={};
   for(const key of keys)if(current[key])next[key]=current[key];
   return next;
  });
  setExpanded(keys);
  for(const key of keys)void loadDetails(key,1);
 },[fetchGroups,loadDetails]);

 useEffect(()=>()=>{listToken.current++;abortDetails();},[]);

 const hasPending=Object.entries(details).some(([key,detail])=>expanded.includes(key)&&detail.records.some(isPendingDelivery));
 useEffect(()=>{
  if(!hasPending)return;
  const timer=setInterval(()=>{
   void fetchGroups(pageRef.current,viewRef.current,true);
   for(const key of expandedRef.current){const detail=detailsRef.current[key];if(detail)void loadDetails(key,detail.page);}
  },6000);
  return ()=>clearInterval(timer);
 },[hasPending,fetchGroups,loadDetails]);

 const toggleGroup=(group:SupplyRecordGroup)=>{
  const key=group.key,isOpen=expanded.includes(key);
  if(isOpen)setExpanded(current=>current.filter(candidate=>candidate!==key));
  else{setExpanded(current=>[...current,key]);if(!details[key])void loadDetails(key,1);}
 };
 const mutate=async(action:'trash_record'|'restore_record'|'purge_record',input:{id:string;requestId:string;version:number},retry=false)=>{
  if(mutation?.phase==='submitting')return;
  if(mutation?.phase==='uncertain'&&!retry)return;
  setMutation({action,input,message:'',phase:'submitting'});setRowError('');
  try{
   await administrationPost<SupplyVisibility&{replayed:boolean}>(action,input);
   setMutation(null);setConfirm(null);setPurge(null);
   await reload();
  }catch(caught){
   if(isAuthorizationError(caught)){setMutation(null);setConfirm(null);setPurge(null);onAuthorizationLost();return;}
   setMutation({action,input,message:errorMessage(caught),phase:isKnownRejection(caught)?'failed':'uncertain'});
  }
 };
 const startTrash=(row:SupplyRecord)=>{
  if(mutation?.phase==='submitting'||mutation?.phase==='uncertain')return;
  setMutation(null);setConfirm(row);
 };
 const confirmTrash=()=>{
  if(!confirm)return;
  void mutate('trash_record',{id:crypto.randomUUID(),requestId:confirm.id,version:confirm.visibilityVersion??0});
 };
 const startPurge=(row:SupplyRecord)=>{
  if(mutation?.phase==='submitting'||mutation?.phase==='uncertain')return;
  setMutation(null);setPurge(row);
 };
 const confirmPurge=()=>{
  if(!purge)return;
  void mutate('purge_record',{id:crypto.randomUUID(),requestId:purge.id,version:purge.visibilityVersion??0});
 };
 const restore=(row:SupplyRecord)=>{
  if(mutation?.phase==='submitting'||mutation?.phase==='uncertain')return;
  void mutate('restore_record',{id:crypto.randomUUID(),requestId:row.id,version:row.visibilityVersion??0});
 };
 const retryMutation=()=>{if(mutation)void mutate(mutation.action,mutation.input,true);};
 const startFulfill=(row:SupplyRecordView)=>{
  if(fulfillBusy||mutationLocked)return;
  setRowError('');setFulfillError('');setFulfillQuantity(String(row.quantity));setFulfillTarget({row,id:crypto.randomUUID()});
 };
 const confirmFulfill=async(event:FormEvent)=>{
  event.preventDefault();
  if(!fulfillTarget||fulfillBusy)return;
  const text=fulfillQuantity.trim(),quantity=Number(text);
  if(!/^\d+$/.test(text)||quantity<0||quantity>fulfillTarget.row.quantity){setFulfillError(t("本次发放数量须为 0 至 {0} 的整数。", {"0":fulfillTarget.row.quantity}));return;}
  setFulfillBusy(true);setFulfillError('');setRowError('');
  try{
   await administrationPost('fulfill',{id:fulfillTarget.row.id,quantity,mutationId:fulfillTarget.id});
   setFulfillTarget(null);
   await reload();
  }catch(caught){
   if(isAuthorizationError(caught)){setFulfillTarget(null);onAuthorizationLost();return;}
   setFulfillError(errorMessage(caught,t("发放登记失败，请重试。")));
  }finally{setFulfillBusy(false);}
 };
 const maxPage=Math.max(1,Math.ceil(total/25)),hasFilter=!!(filters.q||filters.from||filters.to||filters.status);
 const mutationLocked=mutation?.phase==='submitting'||mutation?.phase==='uncertain';
 useAdministrationSwitchLock(mutationLocked||fulfillBusy||!!confirm||!!purge||!!fulfillTarget||cleanup);
 const fulfillRemaining=fulfillTarget?Math.max(0,fulfillTarget.row.quantity-(Number.isFinite(Number(fulfillQuantity))?Number(fulfillQuantity):0)):0;
 const fulfillZero=fulfillQuantity.trim()!==''&&Number(fulfillQuantity)===0;

 const recordRow=(row:SupplyRecordView)=>{
  const pending=row.status==='pending',issued=row.status==='fulfilled'?(row.issuedQuantity??row.quantity):0,returned=row.status==='rejected'?row.quantity:row.status==='fulfilled'?row.quantity-issued:0,unissued=row.status==='fulfilled'&&issued===0,localized=localizeRecord(row);
  const amount=pending?t('待发放 {0} {1}',{'0':row.quantity,'1':localized.unit}):t(row.status==='rejected'?'已拒绝 {0} {1}':unissued?'未发放 {0} {1}':'实发 {0} {1}',{'0':issued,'1':localized.unit});
  const quantityDetail=pending?t('申请 {0} {1}',{'0':row.quantity,'1':localized.unit}):t('申请 {0} {1} · 实发 {2} {1}',{'0':row.quantity,'1':localized.unit,'2':issued})+(returned>0?t(' · 已退回库存 {0} {1}',{'0':returned,'1':localized.unit}):'');
  return <article className="administration-record" key={row.id}>
   <div className="administration-record-main">
    <div>
     <h2>{localized.itemName}<span>{amount}</span></h2>
     <p>{quantityDetail}</p>
     {row.returnLedgerStatus==='failed'&&<p className="administration-note" role="status">{t('库存已退回，飞书退库台账同步失败')}</p>}
     <p>{localizeRecord(row).specification||t("无规格")} · {row.requesterName} · {date(row.createdAt)}</p>
     {row.note&&<p className="administration-note">{t("用途：")}{row.note}</p>}
     {row.fulfillmentNote&&<p className="administration-note">{t("发放备注：")}{row.fulfillmentNote}</p>}
    </div>
    <div className="administration-record-tools">
     <span className="administration-status" data-state={row.status}>{unissued?t("未发放（已结束）"):row.status==='fulfilled'?t("已发放"):row.status==='rejected'?t("已拒绝"):t("待发放")}</span>
     {canManage&&<Menu label={t("记录操作 {0}", {"0":localizeRecord(row).itemName})} triggerContent={<MoreHorizontal size={18}/>} portal>
      {view==='active'?<MenuItem disabled={mutationLocked||fulfillBusy} tone="danger" onSelect={()=>startTrash(row)}>{t("删除记录")}</MenuItem>:<>
       <MenuItem disabled={mutationLocked||fulfillBusy} onSelect={()=>restore(row)}>{t("恢复")}</MenuItem>
       <MenuItem disabled={mutationLocked||fulfillBusy} tone="danger" onSelect={()=>startPurge(row)}>{t("彻底删除")}</MenuItem>
      </>}
     </Menu>}
    </div>
   </div>
   <footer>
    <span>{t("行政接收：")}{row.receivedAt?t("已确认 · ")+date(row.receivedAt):t("待确认")}</span>
    {row.receivedAt&&row.returnStatus&&<span>{t("员工回执：")}{{pending:t("待发送"),sending:t("发送中"),sent:t("已送达"),failed:t("暂不可用")}[row.returnStatus]}</span>}
    <span data-state={row.notificationStatus}>{t("飞书通知：")}{row.notificationStatus==='sent'?t("已通知"):t(deliveryLabels[row.notificationStatus])}</span>
    <span data-state={row.ledgerStatus}>{t("领用台账：")}{t(deliveryLabels[row.ledgerStatus])}</span>
    {view==='active'&&pending&&<Button size="small" loading={fulfillBusy&&fulfillTarget?.row.id===row.id} disabled={fulfillBusy||mutationLocked} onClick={()=>startFulfill(row)}>{t("登记已发放")}</Button>}
    {row.returnLedgerStatus&&<span data-state={row.returnLedgerStatus}>{t('退库台账：')}{t(deliveryLabels[row.returnLedgerStatus])}</span>}
    {row.status==='fulfilled'&&<span>{unissued?t("结束于"):t("发放于")} {date(row.fulfilledAt)}</span>}
   </footer>
  </article>;
 };

 return <div className="administration-records-view">
  <ActionBar className="administration-toolbar administration-records-toolbar" label={t("领用记录")}>
   {view==='active'&&baseUrl&&<a className="administration-link" href={baseUrl} target="_blank" rel="noreferrer">{t("飞书台账")}<ExternalLink size={15}/></a>}
   <Button size="small" icon={<RefreshCw size={15}/>} disabled={loading} onClick={()=>void reload()}>{t("刷新记录")}</Button>
   <Button size="small" icon={<Download size={15}/>} onClick={exportRecords}>{t("导出 Excel")}</Button>
   {canManage&&<Button size="small" variant={view==='trash'?'secondary':'quiet'} disabled={mutationLocked} onClick={()=>switchView(view==='trash'?'active':'trash')}>{view==='trash'?t("返回领用记录"):t("回收站")}</Button>}
   {view==='trash'&&<Button size="small" variant="danger" disabled={loading||mutationLocked||fulfillBusy} onClick={()=>setCleanup(true)}>{t("一键清空回收站")}</Button>}
  </ActionBar>
  {cleanup&&<CleanupDialog kind="trash" onClose={()=>setCleanup(false)} onAuthorizationLost={onAuthorizationLost} onComplete={()=>{setCleanup(false);abortDetails();setExpanded([]);setDetails({});setPage(1);void fetchGroups(1,'trash');}}/>}
  <div className="administration-toolbar administration-records-filters" role="group" aria-label={t("筛选领用记录")}>
   <div className="administration-search ui-search-field"><Search size={17} aria-hidden="true"/><input ref={captureSearch} aria-label={t("搜索领用人或物品")} placeholder={t("搜索领用人或物品")} maxLength={80} value={draft.q} onChange={event=>setDraft(current=>({...current,q:event.target.value}))} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();applyFilters();}}}/></div>
   <ChoiceSelect aria-label={t("记录状态")} placeholder={t("全部")} value={draft.status} disabled={view==='trash'}
     onValueChange={value=>setDraft(current=>({...current,status:value as SupplyRecordStatus|''}))}
     options={[{value:"",label:t("全部")},{value:"pending",label:t("待发放")},{value:"fulfilled",label:t("已结束")},{value:"rejected",label:t("已拒绝")}]} />
   <div className="administration-records-dates">
    <DateInput type="date" aria-label={t("开始日期")} value={draft.from} max={draft.to||undefined} onValueChange={dateValue => setDraft(current=>({...current,from:dateValue}))}/>
    <span className="administration-hint">{t("至")}</span>
    <DateInput type="date" aria-label={t("结束日期")} value={draft.to} min={draft.from||undefined} onValueChange={dateValue => setDraft(current=>({...current,to:dateValue}))}/>
   </div>
   <div className="administration-records-query">
    <Button size="small" variant="quiet" onClick={resetFilters}>{t("重置")}</Button>
    <Button size="small" variant="primary" onClick={applyFilters}>{t("查询")}</Button>
   </div>
  </div>
  {mutation&&mutation.phase!=='submitting'&&<div className="administration-error" role="alert">
   <span>{t({trash_record:"删除记录",purge_record:"彻底删除记录",restore_record:"恢复记录"}[mutation.action])}{t("未完成：")}{message(mutation.message)}</span>
   {mutation.phase==='uncertain'?<Button size="small" onClick={retryMutation}>{t("原样重试")}</Button>:<><Button size="small" onClick={()=>{setMutation(null);setConfirm(null);void reload();}}>{t("重新加载记录")}</Button><Button size="small" variant="quiet" onClick={()=>setMutation(null)}>{t("关闭提示")}</Button></>}
  </div>}
  {rowError&&<div className="administration-error" role="alert"><span>{message(rowError)}</span><Button size="small" variant="quiet" onClick={()=>setRowError('')}>{t("关闭提示")}</Button></div>}
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={loading} onClick={()=>void fetchGroups(page,view)}>{t("重新加载记录")}</Button></div>}
  {loading?<p className="administration-hint" role="status">{t("正在加载领用记录…")}</p>:groups.length===0?<div className="administration-empty">
   {view==='trash'?<Trash2 size={32}/>:<ClipboardList size={32}/>}
   <h2>{view==='trash'?t("回收站为空"):hasFilter?t("没有符合条件的领用记录"):t("暂无领用记录")}</h2>

  </div>:<div className="administration-record-groups">{groups.map((group,index)=>{
   const open=expanded.includes(group.key),panelId=`administration-group-panel-${index}`,detail=details[group.key];
   return <article className="administration-record-group" key={group.key}>
    <button type="button" className="administration-group-toggle" aria-expanded={open} aria-controls={panelId} onClick={()=>toggleGroup(group)}>
     <ChevronDown className="administration-group-chevron" data-open={open} size={18} aria-hidden="true"/>
     <span className="administration-group-title"><strong>{localizeRecord(group).itemName}</strong><span>{localizeRecord(group).specification||t("无规格")} · {localizeRecord(group).unit}</span></span>
     <span className="administration-group-metrics"><span>{group.count}{t(" 条记录")}</span><span>{t('有效扣减 {0} {1}',{'0':group.quantity,'1':localizeRecord(group).unit})}</span>{group.issuedQuantity!==undefined&&<span>{t('已发 {0} {1}',{'0':group.issuedQuantity,'1':localizeRecord(group).unit})}</span>}{group.pendingQuantity!==undefined&&<span>{t('待发占用 {0} {1}',{'0':group.pendingQuantity,'1':localizeRecord(group).unit})}</span>}{group.returnedQuantity!==undefined&&<span>{t('已退回 {0} {1}',{'0':group.returnedQuantity,'1':localizeRecord(group).unit})}</span>}{group.pendingCount>0&&<span className="administration-status" data-state="pending">{group.pendingCount}{t(" 待发放")}</span>}</span>
    </button>
    {open&&<div className="administration-group-detail" id={panelId} role="region" aria-label={t("{0} 领用明细", {"0":localizeRecord(group).itemName})}>
     {detail?.loading&&!detail.records.length?<p className="administration-hint" role="status">{t("正在加载明细…")}</p>:detail?.error?<div className="administration-error" role="alert"><span>{message(detail.error)}</span><Button size="small" onClick={()=>void loadDetails(group.key,detail.page)}>{t("重新加载明细")}</Button></div>:!detail?.records.length?<p className="administration-hint">{t("该分组下暂无记录。")}</p>:<div className="administration-records">{detail.records.map(recordRow)}</div>}
     {detail&&detail.total>detail.records.length&&<div className="administration-pagination administration-detail-pagination"><AdministrationPagination total={detail.total} page={detail.page} pageCount={Math.ceil(detail.total/25)} disabled={detail.loading} onPageChange={next=>loadDetails(group.key,next)}/></div>}
    </div>}
   </article>;
  })}</div>}
  {!loading&&total>25&&<div className="administration-pagination"><AdministrationPagination unit="group" total={total} page={page} pageCount={maxPage} disabled={loading} onPageChange={setPage}/></div>}
  <DialogPresence>{confirm&&<Dialog open onClose={()=>setConfirm(null)} busy={mutation?.phase==='submitting'} title={t("删除记录")} closeLabel={t("关闭删除记录")}
   secondary={<Button disabled={mutation?.phase==='submitting'} onClick={()=>setConfirm(null)}>{t("取消")}</Button>}
   primary={<Button variant="danger" loading={mutation?.phase==='submitting'} disabled={mutation?.phase==='uncertain'} onClick={confirmTrash}>{t("确认删除")}</Button>}>
    <p>{t("确认将“")}{localizeRecord(confirm).itemName} {confirm.quantity} {localizeRecord(confirm).unit}”（{confirm.requesterName}{t("）移入回收站？")}</p>
    {mutation?.phase==='uncertain'&&<div className="administration-error" role="alert"><span>{message(mutation.message)}</span><Button size="small" onClick={retryMutation}>{t("原样重试")}</Button></div>}
    {mutation?.phase==='failed'&&<div className="administration-error" role="alert"><span>{message(mutation.message)}</span><Button size="small" onClick={()=>{setMutation(null);setConfirm(null);void reload();}}>{t("重新加载记录")}</Button></div>}
  </Dialog>}</DialogPresence>
  <DialogPresence>{purge&&<Dialog open onClose={()=>setPurge(null)} busy={mutation?.phase==='submitting'} title={t("彻底删除记录")} closeLabel={t("关闭彻底删除")}
   secondary={<Button disabled={mutation?.phase==='submitting'} onClick={()=>setPurge(null)}>{t("取消")}</Button>}
   primary={<Button variant="danger" loading={mutation?.phase==='submitting'} disabled={mutation?.phase==='uncertain'} onClick={confirmPurge}>{t("彻底删除")}</Button>}>
    <p>{t("确认将“")}{localizeRecord(purge).itemName} {purge.quantity} {localizeRecord(purge).unit}”（{purge.requesterName}{t("）从回收站彻底删除？删除后无法恢复。")}</p>
    {mutation?.phase==='uncertain'&&<div className="administration-error" role="alert"><span>{message(mutation.message)}</span><Button size="small" onClick={retryMutation}>{t("原样重试")}</Button></div>}
    {mutation?.phase==='failed'&&<div className="administration-error" role="alert"><span>{message(mutation.message)}</span><Button size="small" onClick={()=>{setMutation(null);setPurge(null);void reload();}}>{t("重新加载记录")}</Button></div>}
  </Dialog>}</DialogPresence>
  <DialogPresence>{fulfillTarget&&<Dialog open onClose={()=>setFulfillTarget(null)} busy={fulfillBusy} title={t("登记发放")} closeLabel={t("关闭登记发放")}
   secondary={<Button disabled={fulfillBusy} onClick={()=>setFulfillTarget(null)}>{t("取消")}</Button>}
   primary={<Button type="submit" form={fulfillFormId} variant="primary" loading={fulfillBusy}>{fulfillZero?t("确认结束申请"):t("确认发放")}</Button>}>
   <form id={fulfillFormId} onSubmit={confirmFulfill} noValidate>
    <div className="administration-claim-item"><div><strong>{localizeRecord(fulfillTarget.row).itemName}</strong><p>{localizeRecord(fulfillTarget.row).specification||t("无规格")} · {fulfillTarget.row.requesterName}{t(" 申请 ")}{fulfillTarget.row.quantity} {localizeRecord(fulfillTarget.row).unit}</p></div></div>
    <Field label={t("本次发放数量（{0}）", {"0":localizeRecord(fulfillTarget.row).unit})} helper={fulfillZero?t("本次未发放，申请的 {0} {1} 将全部退回库存，申请随即结束。", {"0":fulfillTarget.row.quantity,"1":localizeRecord(fulfillTarget.row).unit}):fulfillRemaining>0?t("未发放的 {0} {1} 将退回库存，申请会标记为已发放（部分发放）。", {"0":fulfillRemaining,"1":localizeRecord(fulfillTarget.row).unit}):undefined} required><input type="number" min={0} max={fulfillTarget.row.quantity} step={1} value={fulfillQuantity} onChange={event=>setFulfillQuantity(event.target.value)}/></Field>
    {fulfillError&&<div className="administration-error" role="alert"><span>{message(fulfillError)}</span></div>}
   </form>
  </Dialog>}</DialogPresence>
 </div>;
}

