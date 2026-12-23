'use client';
import { DateInput } from "../components/ui/DateInput";
import {useEffect,useId,useRef,useState} from 'react';
import {ChevronDown,Trash2} from 'lucide-react';
import type {ProjectAccountOption,ProjectHub} from './projectHubTypes';
import type {StakeholderTaskResult} from '../../db/projectStakeholderTasks';
import type {ProjectStakeholder,StakeholderListResponse,StakeholderHistoryResponse,StakeholderHistoryItem} from '../../lib/projects/stakeholders/types';
import {Disclosure} from '../components/ui/Disclosure';
import {Button,IconButton} from '../components/ui/Button';
import {CardButton} from '../components/ui/CardButton';
import {DialogPresence,FormDialog,ModalShell} from '../components/ui/Dialog';
import {Field} from '../components/ui/Field';
import {InlineNotice} from '../components/ui/InlineNotice';
import {PersonAvatar} from '../components/ui/PersonAvatar';
import {SectionHeader} from '../components/ui/SectionHeader';
import {Tabs,Tab} from '../components/ui/Tabs';
import {useSiteMotion} from '../components/ui/Motion';
import {transitionContent} from '../../lib/client/contentTransitions';
import {StakeholderEditor} from './stakeholders/StakeholderEditor';
import {StakeholderMap,stakeholderQuadrant} from './stakeholders/StakeholderMap';
import {StakeholderContacts} from './stakeholders/StakeholderContacts';
import {StakeholderPlans} from './stakeholders/StakeholderPlans';
import {StakeholderAssistTools} from './stakeholders/StakeholderAssistTools';
import {StakeholderStrategies} from './stakeholders/StakeholderStrategies';
import {createStakeholderClient,errorMessage,isAborted,requestKey,stakeholderUrl,type StakeholderClient} from './stakeholders/api';
import './stakeholders/stakeholders.css';

type Props={project:ProjectHub;currentUsername:string;accountOptions:ProjectAccountOption[];canManage:boolean;embedded?:boolean;active?:boolean;initialStakeholderId?:string;initialStakeholderView?:string;onTaskCreated:(result:StakeholderTaskResult)=>void;onProjectConflict:()=>void};
export function ProjectStakeholders(props:Props){
  const [retry,setRetry]=useState(0);
  return <StakeholderSession key={`${props.project.id}:${retry}`} {...props} onRetry={()=>setRetry(value=>value+1)}/>;
}
function StakeholderSession(props:Props&{onRetry:()=>void}){
  const [lost,setLost]=useState(false),[client]=useState(()=>createStakeholderClient(()=>setLost(true)));
  useEffect(()=>{client.activate();return ()=>client.dispose();},[client]);
  if(lost)return <InlineNotice tone="warning">访问权限或记录已发生变化，已清除当前详情。<Button onClick={props.onRetry}>重新读取干系人</Button></InlineNotice>;
  return <StakeholderWorkspace {...props} client={client}/>;
}
function StakeholderWorkspace({project,currentUsername,accountOptions,onTaskCreated,onProjectConflict,client,embedded=false,active=true,initialStakeholderId='',initialStakeholderView=''}:Props&{client:StakeholderClient}){
  const motion=useSiteMotion(),bodyRef=useRef<HTMLDivElement>(null);
  function selectPerson(id:string,source?:HTMLElement){
    if(id===selectedId)return;
    const region=()=>bodyRef.current?.querySelector<HTMLElement>('.stakeholder-detail')??bodyRef.current?.querySelector<HTMLElement>('.stakeholder-contact-panel')??null;
    transitionContent({kind:'detail',direction:1,update:()=>setSelectedId(id),region,enabled:motion.enabled&&motion.getInputMode()==='pointer',reducedMotion:motion.reducedMotion,source,title:source?.querySelector('strong')??null,targetTitle:()=>region()?.querySelector('h3')??null});
  }
  const [expanded,setExpanded]=useState(Boolean(initialStakeholderId)),[tab,setTab]=useState(initialStakeholderView==='contacts'?'contacts':'map');
  const panelVisible=embedded?active:expanded;
  const [data,setData]=useState<StakeholderListResponse>(),[selectedId,setSelectedId]=useState(initialStakeholderId);
  const [aiRunning,setAiRunning]=useState(false);
  const [error,setError]=useState(''),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[saved,setSaved]=useState('');
  const [editor,setEditor]=useState<ProjectStakeholder|null|undefined>(),[deleting,setDeleting]=useState<ProjectStakeholder>(),[settingsOpen,setSettingsOpen]=useState(false),[threshold,setThreshold]=useState(14),[historyDeleting,setHistoryDeleting]=useState<StakeholderHistoryItem>();
  const [deleteError,setDeleteError]=useState(''),[settingsError,setSettingsError]=useState(''),[historyDeleteError,setHistoryDeleteError]=useState('');
  const [settingsNotice,setSettingsNotice]=useState('');
  const settingsFormId=useId();
  const [history,setHistory]=useState<StakeholderHistoryItem[]>([]),[cursor,setCursor]=useState<string|null>(null),[historyError,setHistoryError]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const epoch=useRef(0),historyEpoch=useRef(0),mutation=useRef(false),receipt=useRef({payload:'',key:''});
  const people=data?.stakeholders??[],person=people.find(item=>item.id===selectedId),canManage=Boolean(data?.capabilities.canManage);
  async function load(reportError:(message:string)=>void=setError){
    const generation=++epoch.current;setLoading(true);
    try{const next=await client.request<StakeholderListResponse>(stakeholderUrl('stakeholders',{projectId:project.id}));if(generation===epoch.current){setData(next);setSelectedId(current=>next.stakeholders.some(item=>item.id===current)?current:next.stakeholders[0]?.id??'');setError('');if(!next.capabilities.canManage){setEditor(undefined);setDeleting(undefined);setSettingsOpen(false);}}return next;}
    catch(reason){if(!isAborted(reason)&&generation===epoch.current)reportError(errorMessage(reason));throw reason;}
    finally{if(client.active&&generation===epoch.current)setLoading(false);}
  }
  useEffect(()=>{let current=true;void Promise.resolve().then(()=>{if(current&&panelVisible&&!data)void load().catch(()=>{});});return ()=>{current=false;};},[panelVisible,data,client]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>()=>{epoch.current++;historyEpoch.current++;},[]);
  async function loadHistory(more=false){
    if(!person)return;const generation=++historyEpoch.current;
    try{const result=await client.request<StakeholderHistoryResponse>(stakeholderUrl('stakeholders',{projectId:project.id,view:'history',stakeholderId:person.id,...(more&&cursor?{cursor}:{})}));if(generation===historyEpoch.current){setHistory(old=>more?[...old,...result.items.filter(item=>!old.some(entry=>entry.id===item.id))]:result.items);setCursor(result.nextCursor);setHistoryError('');}}
    catch(reason){if(generation===historyEpoch.current&&!isAborted(reason))setHistoryError(errorMessage(reason));}
  }
  useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(active){setHistory([]);setCursor(null);void loadHistory();}});return ()=>{active=false;historyEpoch.current++;};},[person?.id,person?.revision,client]); // eslint-disable-line react-hooks/exhaustive-deps
  function keyFor(body:unknown){const payload=JSON.stringify(body);if(receipt.current.payload!==payload)receipt.current={payload,key:requestKey()};return receipt.current.key;}
  async function savePerson(fields:Partial<ProjectStakeholder>,existing?:ProjectStakeholder){
    if(mutation.current)throw new Error('上一项保存尚未完成。');mutation.current=true;setSaving(true);setError('');setSaved('');epoch.current++;
    const {revision,...values}=fields;
    const body=existing?{action:'update',projectId:project.id,id:existing.id,revision:revision??existing.revision,...values}:{action:'create',projectId:project.id,...values};
    try{const updated=await client.request<ProjectStakeholder>(stakeholderUrl('stakeholders'),{...body,requestKey:keyFor(body)},existing?'PATCH':'POST');setData(current=>current?{...current,stakeholders:current.stakeholders.some(item=>item.id===updated.id)?current.stakeholders.map(item=>item.id===updated.id&&item.revision<=updated.revision?updated:item):[...current.stakeholders,updated]}:current);setSelectedId(updated.id);setSaved('干系人记录已保存');receipt.current={payload:'',key:''};}
    finally{mutation.current=false;if(client.active){setSaving(false);setLoading(false);}}
  }
  function openDelete(person:ProjectStakeholder){
    setDeleteError('');
    setDeleting(person);
  }
  async function mutateDialog(work:()=>Promise<void>,reportError:(message:string)=>void){
    if(mutation.current)return;
    mutation.current=true;setSaving(true);reportError('');
    try{await work();}
    catch(reason){if(!isAborted(reason))reportError(errorMessage(reason));}
    finally{mutation.current=false;if(client.active)setSaving(false);}
  }
  async function deletePerson(person:ProjectStakeholder){
    await client.request(stakeholderUrl('stakeholders'),{action:'delete',projectId:project.id,id:person.id,revision:person.revision,requestKey:requestKey()},'DELETE');
    setDeleting(undefined);
    try{await load();}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}
  }
  async function saveSettings(){
    await client.request(stakeholderUrl('stakeholders'),{action:'settings',projectId:project.id,revision:data!.settings.revision,thresholdDays:threshold,requestKey:requestKey()},'PATCH');
    setSettingsOpen(false);
    try{await load();}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}
  }
  const visibleHistory=history.filter(item=>(!from||item.createdAt.slice(0,10)>=from)&&(!to||item.createdAt.slice(0,10)<=to));
  const assistTools=data&&<StakeholderAssistTools key={canManage?"assist-manage":"assist-read"} projectId={project.id} projectVersion={project.version} people={people} person={person} canManage={canManage} client={client} onRefresh={load}/>;
  const content=<>
    <div className="stakeholder-body" ref={bodyRef} data-motion-scope="stakeholders">
      <div className="stakeholder-toolbar"><span role="status">{saving?'正在保存…':loading?'正在读取…':saved||(people.length?`${people.length} 位干系人`:'')}</span><div><Button variant="quiet" disabled={saving||loading} onClick={()=>void load().catch(()=>{})}>刷新干系人</Button>{canManage&&<>{people.length>0&&<Button variant="quiet" onClick={()=>{setSettingsError('');setSettingsNotice('');setThreshold(data?.settings.thresholdDays??14);setSettingsOpen(true);}}>预警设置</Button>}<Button variant="primary" disabled={saving} onClick={()=>setEditor(null)}>新增干系人</Button></>}</div></div>
      {error&&<InlineNotice tone="error">{error}</InlineNotice>}
      <Tabs label="干系人工作区" value={tab} onValueChange={setTab}><Tab value="map">地图与评分</Tab><Tab value="contacts">接触台账</Tab><Tab value="plans">沟通矩阵</Tab></Tabs>
      <div data-motion-region="tab" style={{display:'grid',gap:'inherit',minWidth:0}}>{data&&!people.length&&!loading&&<div className="stakeholder-empty-state"><h3>尚未添加干系人</h3></div>}
      {people.length>0&&tab!=='plans'&&<div className="stakeholder-master-detail">
        {tab==='map'?<StakeholderMap people={people} selectedId={selectedId} history={visibleHistory} visible={panelVisible} editable={canManage} busy={saving} onSelect={selectPerson} onScore={async(id,power,support)=>{const current=people.find(item=>item.id===id);if(!current)return;try{await savePerson({power,support,positioned:true},current);}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}}}/>:<div className="stakeholder-contact-panel" data-motion-region="detail">{person?<StakeholderContacts key={`${person.id}:${canManage}`} person={person} client={client} canManage={canManage} onChanged={load}/>:<p>选择干系人后查看接触记录。</p>}</div>}
        <aside className="stakeholder-roster" aria-label="干系人名单">
          <h3>干系人名单</h3>
          {people.map(item=>{
            const quadrant=stakeholderQuadrant(item.power,item.support);
            return <div className="stakeholder-roster-row" key={item.id} data-selected={item.id===selectedId}>
              <CardButton className="stakeholder-person" aria-label={`选择 ${item.name}`} aria-pressed={item.id===selectedId}
                onClick={event=>selectPerson(item.id,event.currentTarget)}>
                <PersonAvatar name={item.name} size="sm"/>
                <span className="stakeholder-person-copy">
                  <strong>{item.name}</strong>
                  <span>{item.orgRole||'角色未填写'}</span>
                  <small>影响力 {item.power} · 支持度 {item.support}</small>
                  <span className="stakeholder-quadrant" data-quadrant={item.positioned?quadrant.tone:'routine'}>
                    {item.positioned?quadrant.label:'待定位'}
                  </span>
                </span>
              </CardButton>
              {canManage&&<IconButton className="stakeholder-card-delete" disabled={saving} label={`删除干系人 ${item.name}`}
                title="删除干系人" tooltip={false} tone="danger" onClick={()=>openDelete(item)}>
                <Trash2 aria-hidden="true" size={18} strokeWidth={1.8}/>
              </IconButton>}
            </div>;
          })}
        </aside>
      </div>}
      {people.length>0&&tab==='plans'&&<StakeholderPlans projectId={project.id} client={client} canManage={canManage} refreshKey={people.map(item=>`${item.id}:${item.revision}`).join(',')}/>}
      {person&&tab==='map'&&<section className="stakeholder-detail" data-motion-region="detail">
        <header className="stakeholder-section-head">
          <div>
            <h3>{person.name}</h3>
            <p>{person.orgRole||'角色未填写'} · {person.memberUsername||'未关联账号'} · {person.positioned?'评分已确认':'待定位'}</p>
          </div>
          {canManage&&<div className="stakeholder-actions">
            <Button disabled={saving} size="small" variant="quiet" onClick={()=>setEditor(person)}>编辑干系人</Button>
            <Button disabled={saving} size="small" variant="danger" onClick={()=>openDelete(person)}>删除干系人</Button>
          </div>}
        </header>
        {person.concern&&<div className="stakeholder-concern"><strong>主要顾虑</strong><p>{person.concern}</p></div>}
        <Disclosure className="stakeholder-score-history" actions={assistTools} label={`评分轨迹 · 已加载 ${history.length} 条`}><div className="stakeholder-history"><div className="stakeholder-form-grid"><Field label="开始日期"><DateInput type="date" value={from} onValueChange={setFrom}/></Field><Field label="结束日期"><DateInput type="date" value={to} onValueChange={setTo}/></Field></div>{historyError&&<InlineNotice tone="error">{historyError}<Button onClick={()=>void loadHistory()}>重试</Button></InlineNotice>}{visibleHistory.map(item=><p key={item.id}>{new Date(item.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} · {item.actor} · 影响力 {item.before.power} → {item.after.power}，支持度 {item.before.support} → {item.after.support} · {item.source==='ai_suggest'?'访谈建议采纳':item.source==='contact_log'?'接触记录':'手动调整'}{canManage&&<IconButton actionId={`delete-score-history-${item.id}`} disabled={saving} label="删除这条评分变化" onClick={()=>{setHistoryDeleteError('');setHistoryDeleting(item);}} tone="danger"><Trash2 size={15} strokeWidth={1.8}/></IconButton>}</p>)}{cursor&&<Button onClick={()=>void loadHistory(true)}>加载更早评分</Button>}</div></Disclosure>
      </section>}
      </div>
      {(!person||tab!=='map')&&assistTools}
      {data&&people.length>0&&<StakeholderStrategies key={canManage?'manage':'read'} project={project} person={person} client={client} currentUsername={currentUsername} canManage={canManage} onTaskCreated={onTaskCreated} onProjectConflict={onProjectConflict} onRunningChange={setAiRunning}/>}
    </div>
    <DialogPresence>{editor!==undefined&&canManage&&<StakeholderEditor open key={editor?.id??"new"} person={editor} accounts={accountOptions} onClose={()=>setEditor(undefined)} onSave={fields=>savePerson(fields,editor??undefined)} onRefresh={async()=>{const next=await load();return next.stakeholders.find(item=>item.id===editor?.id);}}/>}</DialogPresence>
    <DialogPresence>{deleting&&canManage&&<ModalShell open size="sm" title="删除干系人" busy={saving} onClose={()=>setDeleting(undefined)}
      secondary={<Button disabled={saving} onClick={()=>setDeleting(undefined)}>取消</Button>}
      primary={<Button loading={saving} variant="danger" onClick={()=>void mutateDialog(()=>deletePerson(deleting),setDeleteError)}>确认删除</Button>}>
      <p>将删除「{deleting.name}」的干系人记录，删除后评分、接触记录和沟通计划将不再显示。</p>
      {deleteError&&<InlineNotice tone="error">{deleteError}<Button disabled={saving} onClick={()=>void mutateDialog(async()=>{
        const next=await load(setDeleteError);
        setDeleting(next.stakeholders.find(item=>item.id===deleting.id));
      },setDeleteError)}>刷新记录</Button></InlineNotice>}
    </ModalShell>}</DialogPresence>
    <DialogPresence>{settingsOpen&&canManage&&<FormDialog open size="sm" title="失联预警" busy={saving} onClose={()=>setSettingsOpen(false)} formId={settingsFormId} submitLabel="保存设置" onSubmit={event=>{event.preventDefault();setSettingsNotice('');void mutateDialog(saveSettings,setSettingsError);}}>
      <Field label="连续未联系天数" required helper="影响力 ≥ 7 且支持度 ≤ 4 时触发沟通待办"><input type="number" min={1} max={365} value={threshold} onChange={event=>setThreshold(Number(event.target.value))}/></Field>
      {settingsError&&<InlineNotice tone="error">{settingsError}<Button disabled={saving} onClick={()=>void mutateDialog(async()=>{
        await load(setSettingsError);
        setSettingsNotice('版本已刷新，请核对设置后重新保存。');
      },setSettingsError)}>刷新版本</Button></InlineNotice>}
      {settingsNotice&&<InlineNotice tone="info">{settingsNotice}</InlineNotice>}
    </FormDialog>}</DialogPresence>
    <DialogPresence>{historyDeleting&&canManage&&<ModalShell open size="sm" title="删除这条评分变化？" busy={saving} onClose={()=>setHistoryDeleting(undefined)}
      secondary={<Button disabled={saving} onClick={()=>setHistoryDeleting(undefined)}>取消</Button>}
      primary={<Button loading={saving} variant="danger" onClick={()=>void mutateDialog(async()=>{
        await client.request(stakeholderUrl('stakeholders'),{action:'history-delete',projectId:project.id,stakeholderId:historyDeleting.stakeholderId,historyId:historyDeleting.id,requestKey:requestKey()},'PATCH');
        setHistoryDeleting(undefined);
        await loadHistory();
      },setHistoryDeleteError)}>确认删除</Button>}>
      <p>{historyDeleting.actor} 在 {new Date(historyDeleting.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} 记录了 影响力 {historyDeleting.before.power} → {historyDeleting.after.power}、支持度 {historyDeleting.before.support} → {historyDeleting.after.support}。删除后地图上的这条轨迹也会消失，且无法恢复。</p>
      {historyDeleteError&&<InlineNotice tone="error">{historyDeleteError}</InlineNotice>}
    </ModalShell>}</DialogPresence>
  </>;
  if(embedded)return <section className="project-unified-delivery stakeholder-disclosure project-embedded-panel"><SectionHeader className="project-execution-heading" title="干系人地图" actions={people.length>0?<span className="deliverables-summary-count">人数 <b>{people.length}</b></span>:undefined}/>{content}</section>;
  return <Disclosure className="project-unified-delivery stakeholder-disclosure" expanded={expanded} disabled={aiRunning} onExpandedChange={setExpanded} marker={<ChevronDown size={18}/>} label={<><span className="deliverables-summary-copy"><div><h2>干系人地图</h2></div></span><span className="deliverables-summary-count">人数 <b>{people.length}</b></span></>}>{content}</Disclosure>;
}
