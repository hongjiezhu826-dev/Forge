'use client';
import {localeTag} from '../../features/administration/locale';
import {useAdministrationLocale,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useId,useRef,useState,type FormEvent} from 'react';
import {Button} from '../components/ui/Button';
import {Field} from '../components/ui/Field';
import type {SupplyItem} from '../../features/administration/contracts';

export type SafetyStockPayload={id:string;itemId:string;itemVersion:number;stockVersion:number;safetyVersion:number;safetyStock:number};

/**
 * Dedicated safety-threshold dialog. Stock and item versions are captured when the dialog opens so
 * a conflicting change fails cleanly and the manager reloads instead of overwriting newer data.
 */
export function SafetyStockDialog({item,busy,error,recoveryNotice,onClose,onSubmit,onReload}:{item:SupplyItem;busy:boolean;error:string;recoveryNotice:string;onClose:()=>void;onSubmit:(payload:SafetyStockPayload)=>void;onReload:()=>void}){
 const {t,locale,localizeItem,message}=useAdministrationLocale();
 const formId=useId();
 
 const id=useRef(crypto.randomUUID()).current;
 const [threshold,setThreshold]=useState(String(item.safetyStock??0));
 const [formError,setFormError]=useState('');
 const submit=(event:FormEvent)=>{
  event.preventDefault();setFormError('');
  const value=threshold.trim();
  if(!/^\d+$/.test(value)||Number(value)>99999999){setFormError(t("安全库存须为 0 至 99999999 的整数。"));return;}
  onSubmit({id,itemId:item.id,itemVersion:item.version,stockVersion:item.stockVersion,safetyVersion:item.safetyVersion??0,safetyStock:Number(value)});
 };
 return <Dialog open onClose={onClose} busy={busy} title={t("设置安全库存")} closeLabel={t("关闭安全库存")}
  secondary={<Button disabled={busy} onClick={onClose}>{t("取消")}</Button>}
  primary={<Button type="submit" form={formId} loading={busy} variant="primary">{t("保存安全库存")}</Button>}>
  <form id={formId} onSubmit={submit}>
   <div className="administration-claim-item"><div><strong>{localizeItem(item).name}</strong><p>{localizeItem(item).specification||t("无规格")}{t(" · 当前剩余 ")}{item.stockQuantity===null?t("待维护"):`${item.stockQuantity.toLocaleString(localeTag(locale))} ${localizeItem(item).unit}`}</p></div></div>
   <Field label={t("安全库存阈值（{0}）", {"0":localizeItem(item).unit})} required><input type="number" min={0} max={99999999} step={1} value={threshold} onChange={event=>setThreshold(event.target.value)}/></Field>

   {formError&&<p className="administration-error" role="alert">{message(formError)}</p>}
   {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={busy} onClick={onReload}>{t("重新加载清单")}</Button></div>}
   {recoveryNotice&&<p className="administration-hint" role="status">{message(recoveryNotice)}</p>}
  </form>
 </Dialog>;
}
