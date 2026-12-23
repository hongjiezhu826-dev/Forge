'use client';

import {useAdministrationLocale,useAdministrationApi} from './AdministrationLocale';
import {useCallback,useEffect,useRef,useState} from 'react';
import {History,RefreshCw} from 'lucide-react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {AdministrationPagination} from './AdministrationPagination';
import {auditTypeLabels,supplyAuditTypes,type SupplyAuditPage,type SupplyAuditType} from '../../features/administration/insightContracts';
import {errorMessage,isAbortError,isAuthorizationError} from './api';
import {CleanupDialog} from './CleanupDialog';

const typeIcon:Record<string,string>={stock:'库存',safety:'安全库存',visibility:'记录',rejection:'拒绝'};

/** Merged timeline of stock movements, safety changes, visibility events and rejections. */
export function AuditPanel({onAuthorizationLost}:{onAuthorizationLost:()=>void}){
 const {t,formatDate,message}=useAdministrationLocale();
 const {administrationGet}=useAdministrationApi();
 const displayTime=formatDate;
 const [cleanup,setCleanup]=useState(false);
 const [type,setType]=useState<SupplyAuditType>('all'),[page,setPage]=useState(1),[data,setData]=useState<SupplyAuditPage|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const generation=useRef(0);
 const load=useCallback(async(nextType:SupplyAuditType,nextPage:number)=>{
  const token=++generation.current;setLoading(true);
  try{
   const result=await administrationGet<SupplyAuditPage>(`/api/administration?view=audit&type=${nextType}&page=${nextPage}`);
   if(token===generation.current){setData(result);setPage(result.page);setError('');}
  }catch(caught){
   if(token!==generation.current||isAbortError(caught))return;
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   setError(errorMessage(caught,t("审计记录加载失败，请重试。")));
  }finally{if(token===generation.current)setLoading(false);}
 },[onAuthorizationLost,administrationGet,t]);
 useEffect(()=>{let active=true;const lifetime=generation;void Promise.resolve().then(()=>{if(active)void load(type,page);});return()=>{active=false;lifetime.current++;};},[type,page,load]);
 const entries=data?.entries??[],total=data?.total??0,maxPage=Math.max(1,Math.ceil(total/25));
 return <div className="administration-audit">
  <div className="administration-toolbar">

   <div className="administration-spacer"/>
   <ChoiceSelect compact aria-label={t("审计类型")} value={type} onValueChange={next=>{setType(next as SupplyAuditType);setPage(1);}} options={supplyAuditTypes.map(value=>({value,label:t(auditTypeLabels[value])}))} />


   <Button size="small" icon={<RefreshCw size={15}/>} loading={loading} onClick={()=>void load(type,page)}>{t("刷新")}</Button>
   <Button size="small" variant="danger" disabled={loading} onClick={()=>setCleanup(true)}>{t("清除审计记录")}</Button>
  </div>
  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={loading} onClick={()=>void load(type,page)}>{t("重新加载审计")}</Button></div>}
  {loading&&entries.length===0?<p className="administration-hint" role="status">{t("正在加载审计记录…")}</p>:entries.length===0?<div className="administration-empty"><History size={32}/><h2>{t("暂无审计记录")}</h2></div>:<ol className="administration-audit-list">
   {entries.map(entry=><li key={`${entry.type}:${entry.id}`} data-type={entry.type}>
    <div className="administration-audit-head"><span className="administration-status" data-state={entry.type}>{t(typeIcon[entry.type]??entry.type)}</span><strong>{entry.title}</strong><time dateTime={entry.occurredAt}>{displayTime(entry.occurredAt)}</time></div>
    <p>{entry.detail||'—'}</p>
    <div className="administration-audit-meta">{entry.actorName||entry.actorUsername||t("未知操作人")}{entry.actorUsername&&entry.actorName?`（${entry.actorUsername}）`:''}</div>
   </li>)}
  </ol>}
  {!loading&&total>25&&<div className="administration-pagination"><AdministrationPagination total={total} page={page} pageCount={maxPage} disabled={loading} onPageChange={setPage}/></div>}

  {cleanup&&<CleanupDialog kind="audit" onClose={()=>setCleanup(false)} onAuthorizationLost={onAuthorizationLost} onComplete={()=>{setCleanup(false);setType('all');setPage(1);setData(null);void load('all',1);}}/>}
 </div>;
}
