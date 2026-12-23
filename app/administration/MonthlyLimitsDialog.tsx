'use client';
import {localeTag} from '../../features/administration/locale';
import {useAdministrationLocale,useAdministrationApi,AdministrationDialog as Dialog} from './AdministrationLocale';
import {useCallback,useEffect,useId,useMemo,useRef,useState,type FormEvent} from 'react';
import {Button} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {Field} from '../components/ui/Field';
import {type MonthlyLimitScope,type MonthlyLimitsView} from '../../features/administration/limitContracts';
import {errorMessage,isAbortError} from './api';

function monthlyLimitPersonLabels(people:MonthlyLimitsView['people'],feishu:string,web:string){
 const names=new Map<string,number>(),contexts=new Map<string,number>();
 const entries=people.map(person=>{
  const channel=person.source==='feishu'?feishu:web,department=person.departmentName?.trim()??'';
  const key=JSON.stringify([person.name,channel,department]);
  names.set(person.name,(names.get(person.name)??0)+1);
  contexts.set(key,(contexts.get(key)??0)+1);
  return {id:person.userId,name:person.name,channel,department,key};
 });
 return new Map(entries.map(({id,name,channel,department,key})=>{
  if(names.get(name)===1)return [id,name];
  const suffix=contexts.get(key)===1?'':id.slice(-6);
  return [id,[name,channel,department,suffix].filter(Boolean).join(' · ')];
 }));
}

/**
 * Every save appends a new revision of the (scope, subject) cap, so the dialog always shows the
 * server's latest version and sends it back as the optimistic guard. 0 means "no cap".
 */
export function MonthlyLimitsDialog({onClose}:{onClose:()=>void}){
 const {t,locale,formatNumber,message}=useAdministrationLocale();
 const formId=useId();
 const {administrationGet,administrationPost}=useAdministrationApi();
 const [view,setView]=useState<MonthlyLimitsView|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [scope,setScope]=useState<MonthlyLimitScope>('person'),[subject,setSubject]=useState(''),[limit,setLimit]=useState(''),[saving,setSaving]=useState(false),[formError,setFormError]=useState('');
 const generation=useRef(0),mutation=useRef(false);
 const load=useCallback(async()=>{
  const token=++generation.current;setLoading(true);
  try{
   const next=await administrationGet<MonthlyLimitsView>('/api/administration?view=limits');
   if(token===generation.current){setView(next);setError('');}
  }catch(caught){if(token===generation.current&&!isAbortError(caught))setError(errorMessage(caught,t("限额加载失败，请重试。")));}
  finally{if(token===generation.current)setLoading(false);}
 },[administrationGet,t]);
 useEffect(()=>{let active=true;const lifetime=generation;void Promise.resolve().then(()=>{if(active)void load();});return()=>{active=false;lifetime.current++;};},[load]);
 const existing=view?.limits.find(row=>row.scope===scope&&row.subjectId===subject);
 const people=view?.people,departments=view?.departments;
 const personLabels=useMemo(()=>monthlyLimitPersonLabels(people??[],t('飞书领用'),t('网站')),[people,t]);
 const departmentLabels=useMemo(()=>new Map((departments??[]).map(department=>[department.departmentId,department.name])),[departments]);
 const options=scope==='person'?personLabels:departmentLabels;
 const save=async(event:FormEvent)=>{
  event.preventDefault();setFormError('');
  if(mutation.current||!view)return;
  const value=limit.trim();
  if(!/^\d+$/.test(value)||Number(value)>99999999){setFormError(t("每月限额须为 0 至 99999999 的整数，0 表示不限额。"));return;}
  if(!subject){setFormError(scope==='person'?t("请选择需要限额的成员。"):t("请选择需要限额的部门。"));return;}
  mutation.current=true;setSaving(true);
  try{
   await administrationPost('set_monthly_limit',{id:crypto.randomUUID(),scope,subjectId:subject,version:existing?.version??0,monthlyLimit:Number(value)});

   await load();
  }catch(caught){setFormError(errorMessage(caught,t("限额未保存，请重试。")));}
  finally{mutation.current=false;setSaving(false);}
 };
 const pick=(next:MonthlyLimitScope)=>{setScope(next);setSubject('');setLimit('');setFormError('');};
 const edit=(nextScope:MonthlyLimitScope,subjectId:string,value:number)=>{setScope(nextScope);setSubject(subjectId);setLimit(String(value));setFormError('');};
 return <Dialog open onClose={onClose} busy={saving} title={t("每月领用限额")} closeLabel={t("关闭限额设置")} className="administration-limits-dialog"
  secondary={<Button disabled={saving} onClick={onClose}>{t("关闭")}</Button>}
  primary={(!loading||view)&&<Button type="submit" form={formId} loading={saving} variant="primary">{t("保存限额")}</Button>}>

  {error&&<div className="administration-error" role="alert"><span>{message(error)}</span><Button size="small" disabled={loading} onClick={()=>void load()}>{t("重新加载限额")}</Button></div>}
  {loading&&!view?<p className="administration-hint" role="status">{t("正在加载限额…")}</p>:<>
   {view?.limits.length?<div className="administration-table-wrap administration-limits-table"><table>
    <thead><tr><th>{t("对象")}</th><th>{t("类型")}</th><th className="administration-stock-cell">{t("本月已领")}</th><th className="administration-stock-cell">{t("每月上限")}</th><th className="administration-action-cell">{t("操作")}</th></tr></thead>
    <tbody>{view.limits.map(row=><tr key={`${row.scope}:${row.subjectId}`}>
     <td><strong>{(row.scope==='person'?personLabels:departmentLabels).get(row.subjectId)??row.subjectName}</strong></td>
     <td data-label={t("类型")}>{row.scope==='person'?t("成员"):t("部门")}</td>
     <td className="administration-stock-cell" data-label={t("本月已领")}>{row.used.toLocaleString(localeTag(locale))}</td>
     <td className="administration-stock-cell" data-label={t("每月上限")}>{row.monthlyLimit>0?t('{0} 件',{0:formatNumber(row.monthlyLimit)}):t("不限额")}</td>
     <td className="administration-action-cell"><Button size="small" disabled={saving} onClick={()=>edit(row.scope,row.subjectId,row.monthlyLimit)}>{t("修改")}</Button></td>
    </tr>)}</tbody>
   </table></div>:<p className="administration-empty">{t("尚未设置任何限额，全员默认不限额。")}</p>}
   <form id={formId} onSubmit={e=>void save(e)} className="administration-stock-form">
    <h3>{existing?t("修改限额"):t("新增限额")}</h3>
    <div className="administration-form-row administration-limit-form">
     <Field label={t("限额对象")}><ChoiceSelect aria-label={t("限额对象")} value={scope} disabled={saving} onValueChange={next=>pick(next as MonthlyLimitScope)} options={[{value:'person',label:t("成员")},{value:'department',label:t("部门")}]} /></Field>
     <Field label={scope==='person'?t("成员"):t("部门")} required><ChoiceSelect aria-label={scope==='person'?t("成员"):t("部门")} value={subject} disabled={saving} placeholder={loading?t("正在加载…"):t("请选择")} onValueChange={next=>{setSubject(next);setLimit('');}} options={[{value:'',label:loading?t("正在加载…"):t("请选择")}, ...Array.from(options,([id,label])=>({value:id,label}))]} /></Field>
     <Field label={t("每月上限")} required><input type="number" min={0} max={99999999} step={1} value={limit} disabled={saving} onChange={event=>setLimit(event.target.value)}/></Field>
    </div>

    {formError&&<p className="administration-error" role="alert">{message(formError)}</p>}
   </form>
  </>}
 </Dialog>;
}
