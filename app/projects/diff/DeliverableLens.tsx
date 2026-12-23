"use client";
import {useContext,useEffect,useRef,useState} from 'react';
import {useSiteMotion} from '../../components/ui/Motion';
import {transitionContent} from '../../../lib/client/contentTransitions';
import {OverlayOpenContext} from '../../../lib/client/AccessibleOverlay';
import {ScanSearch} from 'lucide-react';
import type {DeliverableGroup,DeliverableGroupsResponse} from '../../../lib/projects/diff/contracts';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {DialogPresence,ModalShell} from '../../components/ui/Dialog';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {Tab,Tabs} from '../../components/ui/Tabs';
import {CeramicCardSkeleton} from '../../components/ui/motion/primitives';
import {LocalComparison} from './LocalComparison';
import {AcceptanceChecklistPanel} from './AcceptanceChecklistPanel';
import {AcceptanceOpinions} from './AcceptanceOpinions';
import {ComparisonRuns} from './ComparisonRuns';
import {lensRequest,LensRequestError,useLensWrite} from './lens-client';
import './deliverable-lens.css';
type Task={id:string;task:string};
export function DeliverableLensEntry({projectId,tasks,readOnly}:{projectId:string;tasks:Task[];readOnly:boolean}){
  const [open,setOpen]=useState(false);
  return <><Button icon={<ScanSearch size={16} strokeWidth={1.8}/>} onClick={()=>setOpen(true)}>交付物透视镜</Button><DialogPresence>{open && <ModalShell title="交付物透视镜" className="deliverable-lens-dialog" open closeLabel="关闭透视镜" onClose={()=>setOpen(false)}><LensWorkspace key={projectId} projectId={projectId} tasks={tasks} readOnly={readOnly}/></ModalShell>}</DialogPresence></>;
}
function LensWorkspace({projectId,tasks,readOnly}:{projectId:string;tasks:Task[];readOnly:boolean}){
  const motion=useSiteMotion(),contentRef=useRef<HTMLDivElement>(null);
  const overlayOpen=useContext(OverlayOpenContext);
  const [data,setData]=useState<DeliverableGroupsResponse|null>(null);
  const [groupId,setGroup]=useState('');
  const [tab,setTab]=useState('compare');
  const [error,setError]=useState('');
  const url=`/api/project-hubs/deliverable-groups?projectId=${encodeURIComponent(projectId)}`;
  useEffect(()=>{if(!overlayOpen)return;const c=new AbortController();void lensRequest<DeliverableGroupsResponse>(url,{signal:c.signal,cache:'no-store'}).then(value=>{if(!c.signal.aborted)setData(value);}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'版本关系加载失败');});return()=>c.abort();},[url,overlayOpen]);
  const group=data?.groups.find(g=>g.id===groupId)||data?.groups[0];
  async function refresh(){try{setData(await lensRequest<DeliverableGroupsResponse>(url,{cache:'no-store'}));setError('');}catch(e){setData(null);setError(e instanceof Error?e.message:'版本关系加载失败');}}
  return <div className="deliverable-lens-content">
    {error&&<InlineNotice tone="error" title="版本关系状态">{error}</InlineNotice>}
    {!data&&!error&&<CeramicCardSkeleton label="正在加载版本关系…" />}
    {data&&<>
      {data.groups.length>0&&<Field label="交付名称"><ChoiceSelect aria-label="交付名称" placeholder="请选择交付" value={group?.id??''} onValueChange={next=>{setGroup(next);setTab('compare');}} options={data.groups.map(g=>{const taskName=tasks.find(t=>t.id===g.taskId)?.task||'历史任务';const latest=g.versions.at(-1);return {value:g.id,label:`${g.title}${g.title.trim()!==taskName.trim()?` · ${taskName}`:''}${latest?` · V${latest.visibleVersion}`:''}`};})} /></Field>}
      {group&&<><Tabs className="ui-tabs--underline" contentTransition={false} label="交付核对视图" value={tab} onValueChange={value=>transitionContent({kind:'tab',direction:['compare','opinions','checklist','history'].indexOf(value)>=['compare','opinions','checklist','history'].indexOf(tab)?1:-1,update:()=>setTab(value),region:()=>contentRef.current,enabled:motion.enabled&&motion.getInputMode()==='pointer',reducedMotion:motion.reducedMotion})}><Tab value="compare">版本对比</Tab><Tab value="opinions">验收意见</Tab><Tab value="checklist">验收清单</Tab><Tab value="history">核对记录</Tab></Tabs>
        <div ref={contentRef} data-motion-region="tab">{tab==='compare'?<LocalComparison key={`${group.id}:${group.revision}`} group={group} readOnly={readOnly}>{(selection,onAccessLost)=><ComparisonRuns projectId={projectId} group={group} selection={selection} readOnly={readOnly} onAccessLost={onAccessLost}/>}</LocalComparison>:tab==='opinions'?<AcceptanceOpinions key={group.id} group={group} readOnly={readOnly}/>:tab==='history'?<ComparisonRuns key={group.id} projectId={projectId} group={group} readOnly={readOnly}/>:<GroupChecklists key={group.id} group={group} readOnly={readOnly}/>}</div></>}
      {!data.groups.length&&<div className="lens-empty-state"><h3>尚无可对比的交付版本</h3>{data.ungrouped.length>0&&<p>请在下方确认历史文件的版本关系。</p>}</div>}
      {data.ungrouped.length>0&&<HistoricalGrouping data={data} projectId={projectId} tasks={tasks} readOnly={readOnly} onSaved={async id=>{await refresh();if(id)setGroup(id);}}/>}
    </>}
  </div>;
}
function GroupChecklists({group,readOnly}:{group:DeliverableGroup;readOnly:boolean}){
  const [id,setId]=useState(group.versions.at(-1)?.id??'');
  return <><Field label="清单所属版本"><ChoiceSelect aria-label="清单所属版本" value={id} onValueChange={setId} options={group.versions.map(v=>({value:v.id,label:`V${v.visibleVersion} · ${v.sourceName}`}))} /></Field>{id&&<AcceptanceChecklistPanel deliverableId={id} readOnly={readOnly}/>}</>;
}
function HistoricalGrouping({data,projectId,tasks,readOnly,onSaved}:{data:DeliverableGroupsResponse;projectId:string;tasks:Task[];readOnly:boolean;onSaved:(id?:string)=>Promise<void>}){
  const [taskId,setTaskId]=useState(data.ungrouped[0]?.taskId??'');
  const [title,setTitle]=useState('');const [ids,setIds]=useState<string[]>([]);const [confirmed,setConfirmed]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const write=useLensWrite();
  const writable=!readOnly&&data.capabilities.canManage;
  const files=data.ungrouped.filter(v=>v.taskId===taskId);
  async function save(){if(busy||!confirmed)return;setBusy(true);setError('');try{const value=await write<{group:DeliverableGroup}>('/api/project-hubs/deliverable-groups','POST',{projectId,taskId,title,deliverableIds:ids});setIds([]);setTitle('');setConfirmed(false);await onSaved(value.group.id);}catch(e){if(e instanceof LensRequestError&&e.status===409)await onSaved();setError(e instanceof Error?e.message:'归组失败');}finally{setBusy(false);}}
  return <section className="lens-grouping"><h3>待确认关系的历史文件</h3>
    <Field label="历史文件所属任务"><ChoiceSelect aria-label="历史文件所属任务" value={taskId} onValueChange={next=>{setTaskId(next);setIds([]);setConfirmed(false);}} options={[...new Set(data.ungrouped.map(v=>v.taskId))].map(id=>({value:id,label:tasks.find(t=>t.id===id)?.task||'历史任务'}))} /></Field>
    <div className="lens-check-items">{files.map(file=><label key={file.id}><input type="checkbox" disabled={!writable||busy} checked={ids.includes(file.id)} onChange={e=>{setConfirmed(false);setIds(list=>e.target.checked?[...list,file.id]:list.filter(id=>id!==file.id));}}/><span>{file.sourceName} · {new Date(file.createdAt).toLocaleString('zh-CN')}</span></label>)}</div>
    {writable?<><Field label="本项交付的名称"><input value={title} maxLength={120} onChange={e=>setTitle(e.target.value)} disabled={busy}/></Field><label className="lens-confirm"><input type="checkbox" checked={confirmed} disabled={!ids.length||busy} onChange={e=>setConfirmed(e.target.checked)}/><span>确认所选文件属于同一份交付，按提交时间归组</span></label><Button variant="primary" disabled={!ids.length||!title.trim()||!confirmed} loading={busy} onClick={()=>void save()}>确认历史版本关系</Button></>:<p>由项目管理者确认历史版本关系后即可对比。</p>}
    {error&&<InlineNotice title="归组未完成">{error}</InlineNotice>}
  </section>;
}
