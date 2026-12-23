'use client';
import { DateInput } from "../components/ui/DateInput";
import {useId,useRef,useState,type FormEvent} from 'react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {Field} from '../components/ui/Field';
import type {SupplyItem} from '../../features/administration/contracts';
import {isItStockItemType,itStockItemTypes,supplyItemTypeLabels} from '../../features/administration/routingContracts';
import {MAX_STOCK} from '../../features/administration/stockContracts';
import {AdministrationDialog,useAdministrationApi,useAdministrationLocale} from './AdministrationLocale';
import {inputArrival,shanghaiInputNow} from './StockHistoryDialog';
import {errorMessage,isAuthorizationError,isKnownRejection} from './api';

type Receipt={id:string;quantity:number;occurredAt:string;note:string}&(
 {mode:'existing';itemId:string;itemVersion:number;stockVersion:number}|
 {mode:'new';itemType:typeof itStockItemTypes[number];name:string;specification:string;unit:string}
);
type Props={items:SupplyItem[];onClose:()=>void;onReload:()=>Promise<void>;onSaved:(quantity:number,stock:number,unit:string)=>void;onAuthorizationLost:()=>void};

export function ItStockInDialog({items,onClose,onReload,onSaved,onAuthorizationLost}:Props){
 const {t,message,localizeItem,formatNumber}=useAdministrationLocale();
 const formId=useId();
 const {administrationPost}=useAdministrationApi();
 const available=items.filter(item=>item.enabled&&isItStockItemType(item.itemType));
 const [mode,setMode]=useState<'existing'|'new'>(available.length?'existing':'new');
 const [itemId,setItemId]=useState(''),[itemType,setItemType]=useState<typeof itStockItemTypes[number]>('laptop');
 const [name,setName]=useState(''),[specification,setSpecification]=useState(''),[unit,setUnit]=useState('台');
 const [quantity,setQuantity]=useState(''),[time,setTime]=useState(shanghaiInputNow),[note,setNote]=useState('');
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState<Receipt|null>(null);
 const submitting=useRef(false),selected=available.find(item=>item.id===itemId);
 const locked=busy||!!retry;
 async function submit(event:FormEvent){
  event.preventDefault();
  if(submitting.current)return;
  let receipt=retry;
  if(!receipt){
   const count=Number(quantity);
   if(!Number.isSafeInteger(count)||count<1||count>MAX_STOCK){setError(t('入库数量须为 1 至 99999999 的整数。'));return;}
   let occurredAt:string;
   try{occurredAt=inputArrival(time);}catch{setError(t('请填写有效的入库时间。'));return;}
   const details={id:crypto.randomUUID(),quantity:count,occurredAt,note:note.trim()};
   if(mode==='new'){
    if(!name.trim()||!unit.trim()){setError(t('请填写必填项。'));return;}
    receipt={...details,mode,itemType,name:name.trim(),specification:specification.trim(),unit:unit.trim()};
   }else{
    if(!selected){setError(t('请选择物品'));return;}
    receipt={...details,mode,itemId:selected.id,itemVersion:selected.version,stockVersion:selected.stockVersion};
   }
  }
  submitting.current=true;setBusy(true);setError('');
  try{
   const result=await administrationPost<{item:{id:string;stockQuantity:number}}>('receive_it_stock',receipt);
   if(!Number.isSafeInteger(result.item?.stockQuantity))throw new Error();
   const displayUnit=receipt.mode==='existing'&&selected?localizeItem(selected).unit:localizeItem({unit}).unit;
   onSaved(receipt.quantity,result.item.stockQuantity,displayUnit);
  }catch(caught){
   if(isAuthorizationError(caught)){onAuthorizationLost();return;}
   if(!isKnownRejection(caught)){setRetry(receipt);setError(t('提交结果未确认，请原样重试。'));return;}
   setRetry(null);setError(errorMessage(caught));
   try{await onReload();}catch{setError(t('清单加载失败，请重试。'));}
  }finally{submitting.current=false;setBusy(false);}
 }
 return <AdministrationDialog open onClose={onClose} busy={busy} title={t('IT 物品入库')} closeLabel={t("关闭")} className="administration-it-stock-dialog"
  secondary={<Button disabled={busy} onClick={onClose}>{t("取消")}</Button>}
  primary={<Button type="submit" form={formId} loading={busy} variant="primary">{retry?t('原样重试'):t('确认入库')}</Button>}>
  <form id={formId} onSubmit={event=>void submit(event)}>
   <Field label={t('入库方式')}><ChoiceSelect aria-label={t('入库方式')} disabled={locked} value={mode} onValueChange={next=>{setMode(next==='new'?'new':'existing');setError('');}} options={[
    {value:'existing',label:t('已有物品补货'),disabled:!available.length},
    {value:'new',label:t('新增物品并入库')},
   ]} /></Field>
   {mode==='existing'?<Field label={t('选择物品')} required helper={selected?t('当前库存：{0} {1}',{'0':selected.stockQuantity===null?t('待维护'):formatNumber(selected.stockQuantity),'1':localizeItem(selected).unit}):undefined}>
    <ChoiceSelect aria-label={t('选择物品')} disabled={locked} value={itemId} placeholder={t('请选择物品')} onValueChange={setItemId} options={available.map(item=>{const display=localizeItem(item);return {value:item.id,label:[display.name,display.specification,display.unit].filter(Boolean).join(' · ')};})} />
   </Field>:<>
    <Field label={t('物品类型')}><ChoiceSelect aria-label={t('物品类型')} disabled={locked} value={itemType} onValueChange={type=>{if(isItStockItemType(type)){setItemType(type);setUnit(type==='memory'?'条':'台');}}} options={itStockItemTypes.map(type=>({value:type,label:t(supplyItemTypeLabels[type])}))} /></Field>
    <Field label={t('物品名称')} required><input disabled={locked} maxLength={100} value={name} onChange={event=>setName(event.target.value)}/></Field>
    <div className="administration-form-row"><Field label={t('规格')}><input disabled={locked} maxLength={120} value={specification} onChange={event=>setSpecification(event.target.value)}/></Field>
    <Field label={t('单位')} required><input disabled={locked} maxLength={12} value={unit} onChange={event=>setUnit(event.target.value)}/></Field></div>
   </>}
   <div className="administration-form-row administration-receipt-quantity-time"><Field label={t('入库数量')} required><input disabled={locked} type="number" min={1} max={MAX_STOCK} step={1} value={quantity} onChange={event=>setQuantity(event.target.value)}/></Field>
   <Field label={t('入库时间')} required><DateInput disabled={locked} type="datetime-local" min="2000-01-01T08:00" max={shanghaiInputNow()} value={time} onValueChange={setTime}/></Field></div>
   <Field label={t('备注（选填）')}><textarea disabled={locked} maxLength={300} rows={2} value={note} onChange={event=>setNote(event.target.value)}/></Field>
   {error&&<p className="administration-error" role="alert">{message(error)}</p>}
  </form>
 </AdministrationDialog>;
}
