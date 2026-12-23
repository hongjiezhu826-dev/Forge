'use client';
import { DateInput } from "../components/ui/DateInput";
import {useAdministrationLocale,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useId,useRef,useState,type FormEvent} from 'react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {Field} from '../components/ui/Field';
import {shanghaiInputNow,inputArrival} from './StockHistoryDialog';
import {errorMessage} from './api';
import type {SupplyItem,SupplyItemTranslations} from '../../features/administration/contracts';
import {supplyItemTypes,supplyItemTypeLabels,type SupplyItemType} from '../../features/administration/routingContracts';
import type {SupplyLocale,SupplyItemTranslation} from '../../features/administration/locale';

export type NewItemPayload={mutationId:string;itemType?:SupplyItemType;name:string;specification:string;category:string;unit:string;enabled:boolean;stockQuantity:number;occurredAt:string;safetyStock?:number;translations?:SupplyItemTranslations};
export type EditItemPayload=Omit<NewItemPayload,'stockQuantity'|'safetyStock'>&Pick<SupplyItem,'id'|'version'|'stockVersion'|'stockQuantity'>;
export type ItemEditorPayload=NewItemPayload|EditItemPayload;
type FormState={itemType:SupplyItemType;name:string;specification:string;category:string;unit:string;stockQuantity:string;safetyStock:string;occurredAt:string;enabled:boolean};
const initialForm=():FormState=>({itemType:'office',name:'',specification:'',category:'',unit:'个',stockQuantity:'',safetyStock:'0',occurredAt:shanghaiInputNow(),enabled:true});

/** Existing-item edits retain the selected stock snapshot and revisions. Safety thresholds are create-only. */
export function ItemEditorDialog({item,busy,error,recoveryNotice,onClose,onSubmit,onReload}:{item?:SupplyItem|null;busy:boolean;error:string;recoveryNotice:string;onClose:()=>void;onSubmit:(payload:ItemEditorPayload)=>void;onReload:()=>void}){
 const {t,message,localizeItem}=useAdministrationLocale();
 const formId=useId();
 
 const mutationId=useRef(crypto.randomUUID()).current;
 const [form,setForm]=useState<FormState>(()=>({...initialForm(),...(item?{itemType:item.itemType??'office',name:item.name,specification:item.specification,category:item.category,unit:item.unit,enabled:item.enabled}:{})}));
 const [formError,setFormError]=useState('');
 const [translations,setTranslations]=useState<SupplyItemTranslations>(()=>item?.translations??{}),[translationsEdited,setTranslationsEdited]=useState(false);
 const title=item?t("编辑物品"):t("新增物品");
 function update<K extends keyof FormState>(key:K,value:FormState[K]){setForm(current=>({...current,[key]:value}));}
 const updateTranslation=(language:SupplyLocale,field:keyof SupplyItemTranslation,value:string)=>{
  setTranslationsEdited(true);setTranslations(current=>({...current,[language]:{...current[language],[field]:value}}));
 };
 const submit=(event:FormEvent)=>{
  event.preventDefault();setFormError('');
  if(!form.name.trim()){setFormError(t("请填写物品名称。"));return;}
  if(!form.unit.trim()){setFormError(t("请填写单位。"));return;}
  const cleaned:SupplyItemTranslations={};
  for(const language of ['zh','th','vi'] as const){
   const values=Object.fromEntries(Object.entries(translations[language]??{}).map(([field,value])=>[field,value.trim()]).filter(([,value])=>value));
   if(Object.keys(values).length)cleaned[language]=values;
  }
  const details={mutationId,itemType:form.itemType,name:form.name.trim(),specification:form.specification.trim(),category:form.category.trim(),unit:form.unit.trim(),enabled:form.enabled,...(translationsEdited?{translations:cleaned}:{})};
  let occurredAt:string;
  try{occurredAt=inputArrival(form.occurredAt);}
  catch(error){setFormError(errorMessage(error,t("请填写有效的入库时间。")));return;}
  if(item){
   onSubmit({...details,id:item.id,version:item.version,stockVersion:item.stockVersion,stockQuantity:item.stockQuantity,occurredAt});
   return;
  }
  if(!/^\d+$/.test(form.stockQuantity.trim())){setFormError(t("剩余量须为 0 至 99999999 的整数。"));return;}
  const stockQuantity=Number(form.stockQuantity.trim());
  if(stockQuantity>99999999){setFormError(t("剩余量须为 0 至 99999999 的整数。"));return;}
  const safety=form.safetyStock.trim();
  if(safety!==''&&(!/^\d+$/.test(safety)||Number(safety)>99999999)){setFormError(t("安全库存须为 0 至 99999999 的整数。"));return;}
  onSubmit({...details,stockQuantity,occurredAt,...(safety!==''?{safetyStock:Number(safety)}:{})});
 };
 return <Dialog open onClose={onClose} busy={busy} title={title} closeLabel={t("关闭{0}", {"0":title})}
  secondary={<Button disabled={busy} onClick={onClose}>{t("取消")}</Button>}
  primary={<Button type="submit" form={formId} loading={busy} variant="primary">{t("保存物品")}</Button>}>
  <form id={formId} onSubmit={submit}>
   <Field label={t("物品名称")} required><input maxLength={100} value={form.name} onChange={event=>update('name',event.target.value)}/></Field>
   <Field label={t("物品类型")}><ChoiceSelect aria-label={t("物品类型")} value={form.itemType} disabled={busy} onValueChange={next=>update('itemType',next as SupplyItemType)} options={supplyItemTypes.map(kind=>({value:kind,label:t(supplyItemTypeLabels[kind])}))} /></Field>
   <Field label={t("规格")}><input maxLength={120} placeholder={t("例如：黑色，0.5mm")} value={form.specification} onChange={event=>update('specification',event.target.value)}/></Field>
   <div className="administration-form-row"><Field label={t("分类")}><input maxLength={40} placeholder={t("例如：办公用品")} value={form.category} onChange={event=>update('category',event.target.value)}/></Field><Field label={t("单位")} required><input maxLength={12} value={form.unit} onChange={event=>update('unit',event.target.value)}/></Field></div>
   <details className="administration-translations"><summary>{t('译名（选填）')}</summary>
    {(['zh','th','vi'] as const).map(language=><section key={language}><h3>{t(language==='zh'?'中文':language==='th'?'泰语':'越南语')}</h3>
     {([['name','物品名称',200],['specification','规格',240],['category','分类',80],['unit','单位',40]] as const).map(([field,label,max])=><Field key={field} label={`${t(language==='zh'?'中文':language==='th'?'泰语':'越南语')} · ${t(label)}`}><input lang={language} maxLength={max} disabled={busy} value={translations[language]?.[field]??''} onChange={event=>updateTranslation(language,field,event.target.value)}/></Field>)}
    </section>)}
   </details>
   {!item&&<><div className="administration-form-row"><Field label={t("剩余量（{0}）", {"0":localizeItem({unit:form.unit}).unit||t('单位')})} required><input type="number" min={0} max={99999999} step={1} value={form.stockQuantity} onChange={event=>update('stockQuantity',event.target.value)}/></Field><Field label={t("安全库存")}><input type="number" min={0} max={99999999} step={1} value={form.safetyStock} onChange={event=>update('safetyStock',event.target.value)}/></Field></div>
   <Field label={t("入库时间")} required><DateInput type="datetime-local" min="2000-01-01T08:00" max={shanghaiInputNow()} value={form.occurredAt} onValueChange={dateValue => update('occurredAt',dateValue)}/></Field></>}
   <label className="administration-checkbox"><input type="checkbox" checked={form.enabled} onChange={event=>update('enabled',event.target.checked)}/>{t("允许领用")}</label>
   {formError&&<p className="administration-error" role="alert">{message(formError)}</p>}
   {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={busy} onClick={onReload}>{t("重新加载清单")}</Button></div>}
   {recoveryNotice&&<p className="administration-hint" role="status">{message(recoveryNotice)}</p>}
  </form>
 </Dialog>;
}
