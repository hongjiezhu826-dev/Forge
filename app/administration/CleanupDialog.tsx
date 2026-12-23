'use client';
import {useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '../components/ui/Button';
import type {SupplyCleanupKind,SupplyCleanupReceipt} from '../../features/administration/cleanupContracts';
import {errorMessage,isAuthorizationError,isKnownRejection} from './api';

export function CleanupDialog({kind,onClose,onComplete,onAuthorizationLost}:{kind:SupplyCleanupKind;onClose:()=>void;onComplete:(receipt:SupplyCleanupReceipt)=>void;onAuthorizationLost:()=>void}){
 const {t,message}=useAdministrationLocale();
 const {administrationPost}=useAdministrationApi();
 const [id]=useState(()=>crypto.randomUUID());
 const [receipt,setReceipt]=useState<SupplyCleanupReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
 const pending=useRef(false),alive=useRef(true);
 const title=kind==='trash'?t("清空回收站"):t("清除审计记录");
 const prepare=useCallback(async()=>{
  if(pending.current)return;
  pending.current=true;setBusy(true);setError('');
  try{
   const next=await administrationPost<SupplyCleanupReceipt>('prepare_cleanup',{id,kind});
   if(alive.current)setReceipt(next);
  }catch(caught){
   if(!alive.current)return;
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   setError(errorMessage(caught,t("清理范围加载失败，请重试。")));
  }finally{pending.current=false;if(alive.current)setBusy(false);}
 },[id,kind,onAuthorizationLost,administrationPost,t]);
 useEffect(()=>{alive.current=true;let active=true;void Promise.resolve().then(()=>{if(active)void prepare();});return()=>{active=false;alive.current=false;};},[prepare]);
 const execute=async()=>{
  if(pending.current||!receipt)return;
  pending.current=true;setBusy(true);setError('');
  try{
   const result=await administrationPost<SupplyCleanupReceipt>('execute_cleanup',{id});
   if(!result.completed)throw new Error(t("清理结果尚未确认，请原样重试。"));
   if(alive.current){setUncertain(false);onComplete(result);}
  }catch(caught){
   if(!alive.current)return;
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   setUncertain(!isKnownRejection(caught));setError(errorMessage(caught));
  }finally{pending.current=false;if(alive.current)setBusy(false);}
 };
 return <Dialog open title={title} busy={busy} onClose={onClose}
  secondary={<Button disabled={busy} onClick={onClose}>{t("取消")}</Button>}
  primary={<Button variant="danger" loading={busy} disabled={!uncertain&&(!receipt||receipt.count===0||!!error)} onClick={()=>void execute()}>
   {uncertain?t("原样重试"):kind==='trash'?t("确认清空"):t("确认清除")}
  </Button>}>
  {receipt?<>
   <p>{t("本次将")}{kind==='trash'?t("清空回收站中的"):t("清除审计页中的")} {receipt.count}{t(" 条记录")}{kind==='trash'?t("，清空后无法恢复。"):t("。")}</p>

  </>:<p role="status">{t("正在核对清理范围…")}</p>}
  {error&&<div className="administration-error" role="alert"><span>{message(error)}{uncertain?t(" 结果尚未确认，请原样重试。"):''}</span>{!receipt&&<Button size="small" disabled={busy} onClick={()=>void prepare()}>{t("重新加载范围")}</Button>}</div>}
 </Dialog>;
}
