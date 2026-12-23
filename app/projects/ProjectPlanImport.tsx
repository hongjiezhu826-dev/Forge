'use client';
import { DateInput } from "../components/ui/DateInput";
import {useCallback,useImperativeHandle,useState,type Ref} from 'react';
import {ProjectImportProgress} from './ProjectImportProgress';
import {Sparkles,Trash2} from 'lucide-react';
import {AiSurfaceLifecycle} from '../ai/AiSurfaceLifecycle';
import {Button,IconButton} from '../components/ui/Button';
import {ChoiceSelect} from '../components/ui/ChoiceSelect';
import {DialogPresence,ModalShell} from '../components/ui/Dialog';
import {Field} from '../components/ui/Field';
import {InlineNotice} from '../components/ui/InlineNotice';
import {SectionHeader} from '../components/ui/SectionHeader';
import {useTransientToast} from '../components/ui/useTransientToast';
import {extractProjectMaterial,supportedMaterialExtensions} from '../workbench/materialReader';
import {appendImportedPlan,normalizeImportedPlan,reconcileImportedPlan} from '../../lib/projects/projectPlanImport';
import type {ProjectHub,ProjectAccountOption,ProjectDeliveryPlan} from './projectHubTypes';
import {ProjectSaveConflict} from './projectSaveConflict';
import './projectPlanImport.css';

export function ProjectPlanImport({project,accounts,disabled,onChange,openRef}:{openRef?:Ref<() => void>;project:ProjectHub;accounts:ProjectAccountOption[];disabled:boolean;onChange:(p:ProjectHub)=>Promise<void>|void}){
 const [saving,setSaving]=useState(false);
 const [cancelRequested,setCancelRequested]=useState(false);
 const [open,setOpen]=useState(false),[reading,setReading]=useState(false),[busy,setBusy]=useState(false),[cancel,setCancel]=useState(0);
 const handleBusy = useCallback((value:boolean)=>{setBusy(value);if(!value)setCancelRequested(false);},[]);
 const [material,setMaterial]=useState<{name:string;content:string}|null>(null),[plan,setPlan]=useState<ProjectDeliveryPlan|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState(''),[importId,setImportId]=useState('');
 const [conflictVersion,setConflictVersion]=useState<number|null>(null);
 const applied = Boolean(importId && (project.actions.some(action=>action.sourceId===importId) || project.milestones.some(milestone=>milestone.id.startsWith(`${importId}-m`))));
 useTransientToast(notice,'success',{key:`plan-import-${project.id}-notice`});
 async function read(file:File|undefined){if(!file)return;setReading(true);setError('');setConflictVersion(null);setMaterial(null);setPlan(null);try{const result=await extractProjectMaterial(file);if(result.content.includes('[内容较长，已截取前'))throw Error('文件文字超过单次识别范围，请拆分后导入，避免遗漏任务。');setMaterial({name:result.name,content:result.content});}catch(e){setError(e instanceof Error?e.message:'材料读取失败。');}finally{setReading(false);}}
 function change(kind:'milestones'|'actions',index:number,key:string,value:string){
  setPlan(current=>{
   if(!current)return current;
   if(kind==='actions'&&key==='task'){
    const previous=current.actions[index].task;
    return {...current,actions:current.actions.map((row,i)=>({...row,...(i===index?{task:value}:{}),dependsOn:row.dependsOn.map(name=>name===previous?value:name)}))};
   }
   return {...current,[kind]:current[kind].map((row,i)=>i===index?{...row,[key]:value}:row)};
  });
 }
 function remove(kind:'milestones'|'actions',index:number){
  setPlan(current=>{
   if(!current)return current;
   if(kind==='actions'){
    const removed=current.actions[index].task;
    return {...current,actions:current.actions.filter((_,i)=>i!==index).map(action=>({...action,dependsOn:action.dependsOn.filter(name=>name!==removed)}))};
   }
   const id=current.milestones[index].id;
   return {...current,milestones:current.milestones.filter((_,i)=>i!==index),actions:current.actions.map(a=>a.milestoneId===id?{...a,milestoneId:''}:a)};
  });
 }
 async function apply(){
  if(!plan||disabled||busy||saving)return;
  setSaving(true);setError('');
  try{
   const checked=normalizeImportedPlan(plan,accounts);
   const imported=appendImportedPlan(project,checked,importId);
   await onChange({...imported,version:conflictVersion??project.version});
   setConflictVersion(null);setPlan(null);setMaterial(null);setOpen(false);
   setNotice('里程碑与任务已批量写入。');
  }catch(e){
   if(e instanceof ProjectSaveConflict)setConflictVersion(e.currentVersion);
   else setError(e instanceof Error?e.message:'保存失败，识别结果已保留，请重试。');
  }finally{setSaving(false);}
 }
 function openImport() {
   if(applied) { setImportId(''); setPlan(null); setMaterial(null); }
   setError(''); setConflictVersion(null); setOpen(true);
 }
 useImperativeHandle(openRef, () => openImport);
 return <>
  {!openRef && <Button disabled={disabled} icon={<Sparkles size={16}/>} onClick={openImport}>AI 导入计划</Button>}
  <DialogPresence>{open&&!applied&&<ModalShell title="导入里程碑与项目任务" ariaLabel="AI 导入里程碑与任务" className="project-plan-import" closeOnBackdrop={false} busy={busy||reading||saving} onClose={()=>setOpen(false)} open
   secondary={busy?<Button disabled={cancelRequested} onClick={()=>{setCancelRequested(true);setCancel(n=>n+1);}}>{cancelRequested?"正在取消…":"取消 AI 识别"}</Button>:<Button disabled={reading||saving} onClick={()=>setOpen(false)}>稍后继续</Button>}
   primary={<Button disabled={!plan||busy||reading||disabled} loading={saving} onClick={()=>void apply()} variant="primary">{conflictVersion!==null?'按当前草稿重试保存':'确认并批量写入'}</Button>}>
   {error&&<InlineNotice tone="error">{error}</InlineNotice>}
   {conflictVersion!==null&&<InlineNotice tone="warning">项目已更新。重试会用当前草稿覆盖他人的更改，请先核对。</InlineNotice>}
   <div className="project-plan-import__upload"><Field label="项目计划文件" helper={reading?'正在读取材料…':material?.name??'支持 Excel、Word、PDF、PPT、HTML、CSV 等含文字的材料'}><input type="file" accept={supportedMaterialExtensions} disabled={busy||reading||saving} onChange={e=>void read(e.target.files?.[0])}/></Field></div>
   <AiSurfaceLifecycle key={material?.name??"empty"} endpoint="/api/project-hubs/forge" launchLabel="AI 识别并整理" onBusyChange={handleBusy} cancelSignal={cancel} preflight={{ready:!!material&&!reading&&!disabled,reason:'请先选择项目计划文件。'}} request={{mode:'delivery-import',project,material}} surface="project-partner" onResult={run=>{try{const output=run.outputSnapshot as {deliveryPlan?:unknown};setPlan(reconcileImportedPlan(output.deliveryPlan,material,accounts));setImportId(`plan-${crypto.randomUUID()}`);setNotice('识别完成，请核对里程碑、任务、日期和负责人。');}catch(e){setError(e instanceof Error?e.message:'识别结果不可用。');}}}/>
   {(reading||busy||plan)&&<ProjectImportProgress key={reading?'read':busy?'run':'draft'} stage={reading?'解析材料':cancelRequested?'正在取消':busy?'识别计划':'生成草稿完成'}/>}
   {plan&&<p>{plan.rationale}</p>}
   {plan&&<fieldset disabled={saving} className="project-plan-import__preview" aria-label="待写入的项目计划">
    {plan.assumptions.length>0&&<section className="project-plan-import__notes"><h3>待确认事项</h3><ul>{plan.assumptions.map((s,i)=><li key={i}>{s}</li>)}</ul></section>}
    {(['milestones','actions'] as const).map(kind=><section className="project-plan-import__group" key={kind}><SectionHeader title={kind==='milestones'?`里程碑 · ${plan.milestones.length}`:`项目任务 · ${plan.actions.length}`} headingLevel={3}/>{plan[kind].map((row,i)=><article className="project-plan-import__row" key={`${kind}-${i}`}>
      <Field label={kind==='milestones'?'里程碑名称':'任务名称'} required><input value={'title'in row?row.title:row.task} onChange={e=>change(kind,i,kind==='milestones'?'title':'task',e.target.value)}/></Field>
      <Field label="负责人"><ChoiceSelect aria-label="负责人" placeholder="待分配" value={row.owner} onValueChange={next=>change(kind,i,'owner',next)} options={[{value:'',label:'待分配'},...accounts.map(a=>({value:a.username,label:`${a.displayName} · ${a.username}`}))]} /></Field>
      <Field label="开始日期"><DateInput type="date" value={row.startDate} onValueChange={dateValue => change(kind,i,'startDate',dateValue)}/></Field>
      <Field label="完成日期"><DateInput type="date" value={row.dueDate} onValueChange={dateValue => change(kind,i,'dueDate',dateValue)}/></Field>
      <IconButton label={`移除${kind==='milestones'?'里程碑':'任务'} ${i+1}`} tone="danger" onClick={()=>remove(kind,i)}><Trash2 size={16}/></IconButton>
      <Field className="project-plan-import__deliverable" label="交付物"><input value={row.deliverable} onChange={e=>change(kind,i,'deliverable',e.target.value)}/></Field>
      {'milestoneId'in row&&<Field className="project-plan-import__milestone" label="关联里程碑"><ChoiceSelect aria-label="关联里程碑" placeholder="未关联" value={row.milestoneId} onValueChange={next=>change(kind,i,'milestoneId',next)} options={[{value:'',label:'未关联'},...plan.milestones.map(m=>({value:m.id,label:m.title}))]} /></Field>}
      {'dependsOn'in row&&<Field className="project-plan-import__dependencies" label="前置任务（多个名称用分号分隔）"><input value={row.dependsOn.join('；')} onChange={e=>{const names=e.target.value.split(/[;；]/).map(name=>name.trim()).filter(Boolean);setPlan(current=>current?{...current,actions:current.actions.map((action,index)=>index===i?{...action,dependsOn:names}:action)}:current);}}/></Field>}
    </article>)}</section>)}
   </fieldset>}
  </ModalShell>}</DialogPresence>
 </>;
}
