'use client';
import Link from 'next/link';
import {createContext,useCallback,useContext,useEffect,useId,useMemo,useRef,useState,type Dispatch,type ReactNode,type SetStateAction} from 'react';
import {localeTag,localizeSupplyItem,localizeSupplyRecordItem,normalizeSupplyLocale,type SupplyLocale,type SupplyTranslatableItem} from '../../features/administration/locale';
import {administrationMessage,administrationText,type AdministrationTranslator} from '../../features/administration/uiMessages';
import type {SupplySnapshot} from '../../features/administration/contracts';
import {administrationGet,administrationPost} from './api';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import { BreadcrumbSeparator, PageShell } from '../components/ui/PageShell';
import {ModalShell} from '../components/ui/Dialog';
import type {ComponentProps} from 'react';

type WarehouseId='cn'|'th';
type Preference={locale:SupplyLocale;warehouseId:WarehouseId|null;warehouses?:{id:WarehouseId;name:string}[];requiresWarehouseSelection?:boolean};
type RecordItem=SupplyTranslatableItem&{itemId?:string};
type LocaleValue={
 locale:SupplyLocale;warehouseId:WarehouseId|null;t:AdministrationTranslator;message:(value:string)=>string;
 localizeItem:<T extends SupplyTranslatableItem>(item:T)=>T;localizeRecord:<T extends RecordItem>(record:T)=>T;
 formatDate:(value:string|Date,options?:Intl.DateTimeFormatOptions)=>string;formatNumber:(value:number,options?:Intl.NumberFormatOptions)=>string;
 data?:SupplySnapshot;setData:Dispatch<SetStateAction<SupplySnapshot>>;
 saving:boolean;loadingWarehouse:boolean;switchError:string;loadError:string;warehouses:{id:WarehouseId;name:string}[];
 changeLanguage:(locale:SupplyLocale)=>Promise<void>;changeWarehouse:(id:WarehouseId)=>Promise<void>;reloadWarehouse:()=>Promise<void>;
 switchBlocked:boolean;setSwitchLock:(key:string,blocked:boolean)=>void;
};
const date=(locale:SupplyLocale,value:string|Date,options?:Intl.DateTimeFormatOptions)=>{
 if(!value)return '—';
 const parsed=value instanceof Date?value:new Date(value);
 return Number.isNaN(parsed.getTime())?'—':parsed.toLocaleString(localeTag(locale),{timeZone:'Asia/Shanghai',calendar:'gregory',hour12:false,...options});
};
const defaults:LocaleValue={locale:'zh',warehouseId:'cn',t:(key,values)=>administrationText('zh',key,values),message:value=>administrationMessage('zh',value),localizeItem:item=>localizeSupplyItem(item,'zh'),localizeRecord:record=>localizeSupplyRecordItem(record,'zh'),formatDate:(value,options)=>date('zh',value,options),formatNumber:(value,options)=>value.toLocaleString('zh-CN',options),setData:()=>{},saving:false,loadingWarehouse:false,switchError:'',loadError:'',warehouses:[],changeLanguage:async()=>{},changeWarehouse:async()=>{},reloadWarehouse:async()=>{},switchBlocked:false,setSwitchLock:()=>{}};
const LocaleContext=createContext<LocaleValue>(defaults);

export function AdministrationLocaleProvider({initialData,children}:{initialData:SupplySnapshot;children:ReactNode}){
 const [data,setData]=useState(initialData),[locale,setLocale]=useState(()=>normalizeSupplyLocale(initialData.locale));
 const [warehouseId,setWarehouseId]=useState<WarehouseId|null>(initialData.warehouseId===undefined?'cn':initialData.warehouseId);
 const [warehouses,setWarehouses]=useState(initialData.warehouses??[{id:'cn' as const,name:'中国库'},{id:'th' as const,name:'泰国库'}]);
 const [saving,setSaving]=useState(false),[loadingWarehouse,setLoadingWarehouse]=useState(false),[switchError,setSwitchError]=useState(''),[loadError,setLoadError]=useState(''),[switchLocks,setSwitchLocks]=useState<Record<string,boolean>>({});
 const switchBlocked=Object.values(switchLocks).some(Boolean);
 const setSwitchLock=useCallback((key:string,blocked:boolean)=>setSwitchLocks(current=>Boolean(current[key])===blocked?current:{...current,[key]:blocked}),[]);
 const active=useRef(true),generation=useRef(0),pending=useRef<Preference|null>(null),lock=useRef(false);
 useEffect(()=>{active.current=true;const lifetime=generation;return()=>{active.current=false;lifetime.current++;};},[]);
 const t=useCallback<AdministrationTranslator>((key,values)=>administrationText(locale,key,values),[locale]);
 const message=useCallback((value:string)=>administrationMessage(locale,value),[locale]);
 const localizeItem=useCallback(<T extends SupplyTranslatableItem,>(item:T):T=>localizeSupplyItem(item,locale),[locale]);
 const localizeRecord=useCallback(<T extends RecordItem,>(record:T):T=>{
  const item=data.items.find(item=>item.id===record.itemId);
  const sameSnapshot=item&&(record.itemName??record.name)===item.name&&(record.specification===undefined||record.specification===item.specification)&&(record.unit===undefined||record.unit===item.unit);
  return localizeSupplyRecordItem(sameSnapshot?{...record,translations:record.translations??item.translations}:record,locale);
 },[data.items,locale]);
 const formatDate=useCallback((value:string|Date,options?:Intl.DateTimeFormatOptions)=>date(locale,value,options),[locale]);
 const formatNumber=useCallback((value:number,options?:Intl.NumberFormatOptions)=>value.toLocaleString(localeTag(locale),options),[locale]);
 const loadPreference=useCallback(async(preference:Preference)=>{
  const token=++generation.current;pending.current=preference;setLoadingWarehouse(true);setLoadError('');
  setLocale(preference.locale);if(preference.warehouses)setWarehouses(preference.warehouses);
  try{
   if(preference.warehouseId===null){
    setData(current=>({...current,locale:preference.locale,warehouseId:null,requiresWarehouseSelection:true,items:[],requests:[],canClaim:false}));
    setWarehouseId(null);pending.current=null;return;
   }
   const next=await administrationGet<SupplySnapshot>(`/api/administration?warehouseId=${preference.warehouseId}`);
   if(!active.current||token!==generation.current)return;
   if(!Array.isArray(next.items))throw new Error('物资库加载失败，请重试。');
   setData({...next,locale:preference.locale,warehouseId:preference.warehouseId});setWarehouseId(preference.warehouseId);pending.current=null;
  }catch{
   if(active.current&&token===generation.current)setLoadError('物资库加载失败，请重试。');
  }finally{if(active.current&&token===generation.current)setLoadingWarehouse(false);}
 },[]);
 const changeLanguage=useCallback(async(nextLocale:SupplyLocale)=>{
  if(lock.current||switchBlocked||nextLocale===locale)return;
  lock.current=true;setSaving(true);setSwitchError('');
  try{
   const result=await administrationPost<Partial<Preference>>('set_language',{locale:nextLocale});
   if(!active.current)return;
   const nextWarehouse=result.warehouseId===undefined?(nextLocale==='zh'?'cn':nextLocale==='th'?'th':warehouseId):result.warehouseId;
   await loadPreference({...result,locale:normalizeSupplyLocale(result.locale??nextLocale),warehouseId:nextWarehouse});
  }catch{if(active.current)setSwitchError('语言保存失败，请重试。');}
  finally{lock.current=false;if(active.current)setSaving(false);}
 },[locale,warehouseId,switchBlocked,loadPreference]);
 const changeWarehouse=useCallback(async(nextWarehouse:WarehouseId)=>{
  if(lock.current||switchBlocked||nextWarehouse===warehouseId&&!loadError)return;
  lock.current=true;setSaving(true);setSwitchError('');
  try{
   const result=await administrationPost<Partial<Preference>>('set_warehouse',{warehouseId:nextWarehouse});
   if(active.current)await loadPreference({...result,locale:normalizeSupplyLocale(result.locale??locale),warehouseId:result.warehouseId===undefined?nextWarehouse:result.warehouseId});
  }catch{if(active.current)setSwitchError('物资库选择未保存，请重试。');}
  finally{lock.current=false;if(active.current)setSaving(false);}
 },[warehouseId,locale,switchBlocked,loadError,loadPreference]);
 const reloadWarehouse=useCallback(async()=>{if(pending.current)await loadPreference(pending.current);},[loadPreference]);
 const value=useMemo<LocaleValue>(()=>({locale,warehouseId,t,message,localizeItem,localizeRecord,formatDate,formatNumber,data,setData,saving,loadingWarehouse,switchError,loadError,warehouses,changeLanguage,changeWarehouse,reloadWarehouse,switchBlocked,setSwitchLock}),[locale,warehouseId,t,message,localizeItem,localizeRecord,formatDate,formatNumber,data,saving,loadingWarehouse,switchError,loadError,warehouses,changeLanguage,changeWarehouse,reloadWarehouse,switchBlocked,setSwitchLock]);
 return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}
export function useAdministrationLocale(){return useContext(LocaleContext);}
export function useAdministrationSwitchLock(blocked:boolean){
 const id=useId(),{setSwitchLock}=useAdministrationLocale();
 useEffect(()=>{setSwitchLock(id,blocked);return()=>setSwitchLock(id,false);},[id,blocked,setSwitchLock]);
}
export function useAdministrationApi(){
 const {warehouseId,t}=useAdministrationLocale();
 const get=useCallback(<T,>(path:string,init?:RequestInit):Promise<T>=>{
  if(!warehouseId)return Promise.reject(new Error(t('请选择物资库')));
  const url=new URL(path,'https://forge.local');url.searchParams.set('warehouseId',warehouseId);
  return administrationGet<T>(url.pathname+url.search,init);
 },[warehouseId,t]);
 const post=useCallback(<T,>(action:string,input:unknown):Promise<T>=>{
  if(!warehouseId)return Promise.reject(new Error(t('请选择物资库')));
  return administrationPost<T>(action,input,warehouseId);
 },[warehouseId,t]);
 return {administrationGet:get,administrationPost:post};
}
export function AdministrationLanguageControl(){
 const {locale,warehouseId,t,saving,switchError,changeLanguage,changeWarehouse,warehouses,switchBlocked}=useAdministrationLocale();
 return <div className="administration-language-bar" lang={locale}>
  <label>{t('界面语言')}<ChoiceSelect compact aria-label={t('界面语言')} value={locale} disabled={saving||switchBlocked} onValueChange={next=>void changeLanguage(normalizeSupplyLocale(next))} options={[{value:'zh',label:'中文'},{value:'th',label:'ภาษาไทย'},{value:'vi',label:'Tiếng Việt'}]} /></label>
  <label>{t('物资库')}<ChoiceSelect compact aria-label={t('物资库')} value={warehouseId??''} placeholder={t('请选择物资库')} disabled={saving||switchBlocked} onValueChange={next=>{if(next)void changeWarehouse(next as WarehouseId);}} options={warehouses.map(warehouse=>({value:warehouse.id,label:t(warehouse.id==='cn'?'中国库':'泰国库')}))} /></label>
  {saving&&<span role="status">{t('正在保存语言…')}</span>}
  {switchError&&<p className="administration-error" role="alert">{t(switchError)}</p>}
 </div>;
}
export function AdministrationPageShell({children}:{children:ReactNode}){
 const {t}=useAdministrationLocale();
 return <PageShell title={t('行政')} density="compact" className="administration-shell"
  breadcrumbs={<><Link href="/today">{t('工作台')}</Link><BreadcrumbSeparator /><span aria-current="page">{t('行政')}</span></>}>
  {children}
 </PageShell>;
}
/** Context follows React portals; the explicit language also reaches screen-reader text within dialogs. */
export function AdministrationDialog({closeLabel,className,...props}:ComponentProps<typeof ModalShell>){
 const {locale,t}=useAdministrationLocale();
 useAdministrationSwitchLock(props.open);
 return <ModalShell {...props} lang={localeTag(locale)} closeLabel={closeLabel??t("关闭")} className={['administration-dialog',className].filter(Boolean).join(' ')}/>;
}
export function AdministrationWarehouseState(){
 const {warehouseId,loadingWarehouse,loadError,t,reloadWarehouse}=useAdministrationLocale();
 if(loadingWarehouse)return <p role="status" className="administration-hint">{t('正在加载物资库…')}</p>;
 if(loadError)return <div role="alert" className="administration-error"><span>{t(loadError)}</span><Button onClick={()=>void reloadWarehouse()}>{t('重新加载清单')}</Button></div>;
 return warehouseId===null?<p role="status" className="administration-hint">{t('越南库尚未接入，请选择本次使用的物资库。')}</p>:null;
}
