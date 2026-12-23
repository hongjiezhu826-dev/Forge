'use client';
import {useAdministrationLocale,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useId,useState,type FormEvent} from 'react';
import { Minus, Plus } from "lucide-react";
import { Button, IconButton } from '../components/ui/Button';
import {Field} from '../components/ui/Field';
import type {SupplyItem} from '../../features/administration/contracts';
import type {SupplyBatchClaim} from '../../features/administration/batchContracts';
import {buildBatchPayload,cartLineInvalidReason,cartTotalQuantity,lineMaxQuantity,validateCartLines,type CartLine} from './claimCart';
import type {ClaimAttempt} from './useClaimSubmission';
import {errorMessage} from './api';

type ClaimCartDialogProps={
 lines:CartLine[];
 items:SupplyItem[];
 attempt:ClaimAttempt|null;
 recipientName:string;
 note:string;
 onNoteChange:(value:string)=>void;
 onClose:()=>void;
 onSubmit:(payload:SupplyBatchClaim)=>void;
 onRetry:()=>void;
 onReloadCatalog:()=>Promise<void>|void;
 onUpdateQuantity:(itemId:string,value:string)=>void;
 onRemove:(itemId:string)=>void;
};

export function ClaimCartDialog({lines,items,attempt,note,onNoteChange:setNote,onClose,onSubmit,onRetry,onReloadCatalog,onUpdateQuantity,onRemove}:ClaimCartDialogProps){
 const {t,localizeItem,localizeRecord,message}=useAdministrationLocale();
 const formId=useId();
 
 const [validationError,setValidationError]=useState('');
 const success=attempt?.phase==='success';
 const frozen=!!attempt&&(attempt.phase==='submitting'||attempt.phase==='uncertain'||success);
 const uncertain=attempt?.phase==='uncertain';
 const submitting=attempt?.phase==='submitting';
 const rows:CartLine[]=frozen?attempt!.payload.items.map(line=>{
  const item=items.find(candidate=>candidate.id===line.itemId);
  return {itemId:line.itemId,name:item?.name??line.itemId,specification:item?.specification??'',unit:item?.unit??'',available:item?.stockQuantity??null,itemVersion:line.itemVersion,stockVersion:item?.stockVersion??0,quantity:String(line.quantity)};
 }):lines;
 const noteValue=frozen?attempt!.payload.note:note;
 const count=rows.length,total=cartTotalQuantity(rows);
 const submit=(event:FormEvent)=>{
  event.preventDefault();
  if(submitting||uncertain||success)return;
  setValidationError('');
  const validation=validateCartLines(lines,items);
  if(!validation.ok){
   const invalidLine=lines.find(line=>cartLineInvalidReason(line,items));
   if (invalidLine) document.getElementById("claim-quantity-" + invalidLine.itemId)?.focus();
   const reason=invalidLine?cartLineInvalidReason(invalidLine,items.map(localizeItem)):validation.message;
   setValidationError(invalidLine?`${localizeRecord(invalidLine).name}: ${message(reason)}`:message(reason));
   return;
  }
  try{onSubmit(buildBatchPayload(crypto.randomUUID(),lines,note));}
  catch(error){setValidationError(message(errorMessage(error,t("请检查领用清单。"))));}
 };
 const reload=async()=>{try{await onReloadCatalog();}catch{/* the caller surfaces the error inline */}};
 return <Dialog open onClose={onClose} busy={submitting} title={t("领用清单")} closeLabel={t("关闭领用清单")} className="administration-cart-dialog"
  footer={success?<Button onClick={onClose}>{t("关闭")}</Button>:uncertain?<>
     <Button disabled={submitting} onClick={onClose}>{t("关闭")}</Button>
     <Button variant="primary" loading={submitting} onClick={onRetry}>{t("原样重试")}</Button>
    </>:attempt?.phase==='rejected'?<>
     <Button onClick={onClose}>{t("取消")}</Button>
     <Button variant="primary" onClick={()=>void reload()}>{t("重新加载清单")}</Button>
    </>:<>
     <Button disabled={submitting} onClick={onClose}>{t("取消")}</Button>
     <Button type="submit" form={formId} loading={submitting} variant="primary" disabled={count===0||submitting||uncertain}>{t("确认领用")}</Button>
    </>}>
  <form id={formId} onSubmit={submit}>
   {success?<div className="administration-claim-success" role="status">
    <p className="administration-claim-receipt">{t("领用已登记。")}</p>
    <ul className="administration-claim-receipt-lines">{attempt!.receipt.map(line=><li key={line.itemId}>{localizeRecord(line).name}{localizeRecord(line).specification?` · ${localizeRecord(line).specification}`:''} × {line.quantity} {localizeRecord(line).unit}</li>)}</ul>
    {attempt!.refreshError&&<div className="administration-error" role="alert"><span>{message(attempt!.refreshError)}</span><Button size="small" onClick={()=>void reload()}>{t("重新加载清单")}</Button></div>}
   </div>:<>
    <p className="administration-hint administration-cart-total" aria-live="polite">{t("共 ")}{count}{t(" 种物品 · ")}{total}{t(" 件")}</p>
    <ul className="administration-cart-lines">{rows.map(row=>{
     const quantity = Number(row.quantity);
     const limit = lineMaxQuantity(row);
     const label = localizeRecord(row).name;
     return <li key={row.itemId} className="administration-cart-line">
      <div className="administration-cart-line-main"><strong>{localizeRecord(row).name}</strong><span>{localizeRecord(row).specification||t("无规格")}{t(" · 剩余 ")}{row.available===null?t("待维护"):`${row.available} ${localizeRecord(row).unit}`}</span>
      </div>
      <div className="administration-cart-line-quantity">
       <label htmlFor={`claim-quantity-${row.itemId}`}>{t("数量（")}{localizeRecord(row).unit}）</label>
       <div className="administration-stepper">
       <IconButton label={t("减少 {0} 的领用数量", {"0":label})} tooltip={false} variant="quiet" disabled={frozen || !Number.isInteger(quantity) || quantity <= 1}
         onClick={()=>onUpdateQuantity(row.itemId,String(quantity - 1))}><Minus size={16}/></IconButton>
       <input id={`claim-quantity-${row.itemId}`} aria-label={t("{0} 领用数量", {"0":localizeRecord(row).name})} type="number" inputMode="numeric" min={1} max={limit} step={1} disabled={frozen} value={row.quantity} onChange={event=>onUpdateQuantity(row.itemId,event.target.value)}/>
       <IconButton label={t("增加 {0} 的领用数量", {"0":label})} tooltip={false} variant="quiet" disabled={frozen || !Number.isInteger(quantity) || quantity < 0 || quantity >= limit}
         onClick={()=>onUpdateQuantity(row.itemId,String(quantity + 1))}><Plus size={16}/></IconButton>
       </div>
      </div>
      <Button size="small" variant="quiet" disabled={frozen} onClick={()=>onRemove(row.itemId)} aria-label={t("移除 {0}", {"0":localizeRecord(row).name})}>{t("移除")}</Button>
     </li>;
    })}</ul>
    <Field label={t("用途（选填，整单共用）")}><textarea maxLength={300} rows={3} disabled={frozen} value={noteValue} onChange={event=>setNote(event.target.value)}/></Field>
    {uncertain&&<div className="administration-error" role="alert"><span>{message(attempt?.message||t("提交结果未确认，请原样重试。"))}</span></div>}
    {validationError&&<p className="administration-error" role="alert">{validationError}</p>}
    {attempt?.phase==='rejected'&&<div className="administration-error" role="alert"><span>{message(attempt.message)}</span><Button size="small" onClick={()=>void reload()}>{t("重新加载清单")}</Button></div>}
   </>}
  </form>
 </Dialog>;
}
