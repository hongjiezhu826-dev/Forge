'use client';
import {useCallback,useRef,useState} from 'react';
import type {SupplyBatchClaim,SupplyBatchResult} from '../../features/administration/batchContracts';
import type {SupplyItem} from '../../features/administration/contracts';
import {errorMessage,isAbortError,isKnownRejection} from './api';
import {useAdministrationApi} from './AdministrationLocale';
export type ClaimReceiptLine={itemId:string;name:string;specification:string;unit:string;quantity:number};
export type ClaimAttempt={
 payload:SupplyBatchClaim;
 phase:'submitting'|'uncertain'|'rejected'|'success';
 message:string;
 applicationId:string;
 receipt:ClaimReceiptLine[];
 refreshError:string;
};
/**
 * Owns the single in-flight batch attempt. The payload and its v4 UUID are frozen when submission
 * starts: retry always reuses the same object, and a new UUID requires an explicit reselect.
 */
export function useClaimSubmission({items,onCommitted,onReload}:{items:SupplyItem[];onCommitted:(itemIds:string[])=>void;onReload:()=>Promise<void>}){
 const {administrationPost}=useAdministrationApi();
 const [attempt,setAttempt]=useState<ClaimAttempt|null>(null);
 const lock=useRef(false);
 const describe=useCallback((payload:SupplyBatchClaim):ClaimReceiptLine[]=>payload.items.map(line=>{
  const item=items.find(candidate=>candidate.id===line.itemId);
  return {itemId:line.itemId,name:item?.name??line.itemId,specification:item?.specification??'',unit:item?.unit??'',quantity:line.quantity};
 }),[items]);
 const run=useCallback(async(payload:SupplyBatchClaim)=>{
  if(lock.current)return;
  lock.current=true;
  setAttempt({payload,phase:'submitting',message:'',applicationId:'',receipt:describe(payload),refreshError:''});
  try{
   const result=await administrationPost<SupplyBatchResult>('claim_batch',payload);
   const applicationId=result?.record?.applicationId||payload.id;
   setAttempt({payload,phase:'success',message:'',applicationId,receipt:describe(payload),refreshError:''});
   onCommitted(payload.items.map(line=>line.itemId));
   try{await onReload();}
   catch(error){if(!isAbortError(error))setAttempt(current=>current&&current.phase==='success'?{...current,refreshError:`${errorMessage(error,'清单加载失败')}；领用已登记，清单刷新失败，请重新加载清单。`}:current);}
  }catch(error){
   setAttempt({payload,phase:isKnownRejection(error)?'rejected':'uncertain',message:errorMessage(error),applicationId:'',receipt:describe(payload),refreshError:''});
  }finally{lock.current=false;}
 },[describe,onCommitted,onReload,administrationPost]);
 const retry=useCallback(()=>{
  if(!attempt||attempt.phase!=='uncertain')return;
  void run(attempt.payload);
 },[attempt,run]);
 const reloadAfterSuccess=useCallback(async()=>{
  if(!attempt||attempt.phase!=='success')return;
  try{await onReload();setAttempt(latest=>latest&&latest.phase==='success'?{...latest,refreshError:''}:latest);}
  catch(error){if(!isAbortError(error))setAttempt(latest=>latest&&latest.phase==='success'?{...latest,refreshError:`${errorMessage(error,'清单加载失败')}；领用已登记，清单刷新失败，请重新加载清单。`}:latest);}
 },[attempt,onReload]);
 const dismiss=useCallback(()=>{
  if(attempt?.phase==='submitting'||attempt?.phase==='uncertain')return;
  setAttempt(null);
 },[attempt]);
 return {attempt,submit:run,retry,reloadAfterSuccess,dismiss};
}
