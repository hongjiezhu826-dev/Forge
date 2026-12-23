import {useEffect,useRef,useState} from 'react';
import type {ProjectHub} from '../projectHubTypes';
import type {ProjectStakeholder} from '../../../lib/projects/stakeholders/types';
import type {StakeholderStrategy} from '../../../lib/projects/stakeholders/strategy';
import type {StakeholderTaskResult} from '../../../db/projectStakeholderTasks';
import {Button} from '../../components/ui/Button';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {Disclosure} from '../../components/ui/Disclosure';
import {ActionBar} from '../../components/ui/ActionBar';
import {DialogPresence,ModalShell} from '../../components/ui/Dialog';
import {Menu,MenuItem} from '../../components/ui/Menu';
import {StakeholderGoal} from './StakeholderGoal';
import {StakeholderTaskDialog,type StakeholderTaskContext} from './StakeholderTaskDialog';
import {cancelStakeholderStrategy,errorMessage,isAborted,requestKey,stakeholderUrl,type StakeholderClient} from './api';

type RunPage={runs:StakeholderStrategy[];nextCursor:string|null};
type Progress={name:string;completed:number;total:number;stage:string;started:number};
type ActiveWork={runId?:string;stop:boolean;cancellation?:Promise<void>};
const statusName={queued:'等待执行',running:'正在生成',completed:'已完成',failed:'失败',canceled:'已取消'};
export function StakeholderStrategies({project,person,client,currentUsername,canManage,onTaskCreated,onProjectConflict,onRunningChange}:{project:ProjectHub;person?:ProjectStakeholder;client:StakeholderClient;currentUsername:string;canManage:boolean;onTaskCreated:(result:StakeholderTaskResult)=>void;onProjectConflict:()=>void;onRunningChange?:(running:boolean)=>void}){
  const [linkedTasks,setLinkedTasks]=useState<StakeholderTaskResult[]>([]);
  const [runs,setRuns]=useState<StakeholderStrategy[]>([]),[cursor,setCursor]=useState<string|null>(null),[error,setError]=useState(''),[progress,setProgress]=useState<Progress>(),[elapsed,setElapsed]=useState(0),[canceling,setCanceling]=useState(false),[taskRun,setTaskRun]=useState<StakeholderStrategy>();
  const [changing,setChanging]=useState('');
  const [removing,setRemoving]=useState<StakeholderStrategy>();
  const [removeError,setRemoveError]=useState('');
  const [runNotice,setRunNotice]=useState('');
  const mounted=useRef(false),selected=useRef(person?.id),epoch=useRef(0),active=useRef<ActiveWork|null>(null);
  useEffect(()=>{selected.current=person?.id;},[person?.id]);
  useEffect(()=>{
    const canceled=(event:Event)=>{const detail=(event as CustomEvent<{projectId:string;sourceId:string}>).detail;const work=active.current;if(detail?.projectId===project.id&&work?.runId===detail.sourceId){work.stop=true;client.abortRequests(stakeholderUrl('stakeholder-strategies/execute'));if(mounted.current)setRunNotice('已停止当前生成，已有结果保留。');}};
    window.addEventListener('forge:project-ai-canceled',canceled);return()=>window.removeEventListener('forge:project-ai-canceled',canceled);
  },[project.id,client]);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;const work=active.current;if(work){work.stop=true;if(work.runId)void cancelStakeholderStrategy(project.id,work.runId).catch(()=>{});}};},[project.id]);
  const alive=()=>mounted.current&&client.active;
  function put(run:StakeholderStrategy){epoch.current++;if(alive()&&selected.current===run.stakeholderId)setRuns(old=>old.some(item=>item.runId===run.runId&&item.revision>run.revision)?old:[run,...old.filter(item=>item.runId!==run.runId)].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b.runId.localeCompare(a.runId)));}
  async function load(more=false){
    if(!person||selected.current!==person.id)return;const generation=++epoch.current;
    try{const [result,context]=await Promise.all([client.request<RunPage>(stakeholderUrl('stakeholder-strategies',{projectId:project.id,stakeholderId:person.id,...(more&&cursor?{cursor}:{})})),client.request<StakeholderTaskContext>(stakeholderUrl('stakeholder-tasks',{projectId:project.id,stakeholderId:person.id}))]);if(alive()&&generation===epoch.current){setRuns(old=>more?[...old,...result.runs.filter(item=>!old.some(entry=>entry.runId===item.runId))]:result.runs);setLinkedTasks(context.tasks??[]);setCursor(result.nextCursor);setError('');}}
    catch(reason){if(alive()&&generation===epoch.current&&!isAborted(reason))setError(errorMessage(reason));}
  }
  useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(active){setRuns([]);setLinkedTasks([]);setCursor(null);setTaskRun(undefined);void load();}});return ()=>{active=false;epoch.current++;};},[person?.id,person?.revision,project.version,client]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{const updated=(event:Event)=>{if((event as CustomEvent<{projectId:string}>).detail?.projectId===project.id)void load();};window.addEventListener('forge:project-ai-updated',updated);return()=>window.removeEventListener('forge:project-ai-updated',updated);},[project.id,person?.id,client]); // eslint-disable-line react-hooks/exhaustive-deps -- loads the selected stakeholder on an external dock action.
  useEffect(()=>{if(!progress)return;const tick=()=>setElapsed(Math.floor((Date.now()-progress.started)/1000));tick();const timer=setInterval(tick,1000);return ()=>clearInterval(timer);},[progress]);
  useEffect(()=>{onRunningChange?.(Boolean(progress));return ()=>onRunningChange?.(false);},[Boolean(progress)]); // eslint-disable-line react-hooks/exhaustive-deps

  async function generate(target:ProjectStakeholder,retry?:StakeholderStrategy){
    if(active.current)return;
    const work:ActiveWork={stop:false};active.current=work;setError('');setRunNotice('');const started=Date.now();
    try{
      if(work.stop||!alive())return;setProgress({name:target.name,completed:0,total:1,stage:'等待执行',started});
      try{
        let run=await client.request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies'),retry?{action:'retry',projectId:project.id,runId:retry.runId,revision:retry.revision,requestKey:requestKey()}:{action:'create',projectId:project.id,stakeholderId:target.id,revision:target.revision,requestKey:requestKey()},retry?'PATCH':'POST');
        work.runId=run.runId;epoch.current++;put(run);
        if(work.stop||!alive()){await cancelStakeholderStrategy(project.id,run.runId);return;}
        setProgress({name:target.name,completed:0,total:1,stage:'正在生成',started});
        let polling=false;
        const timer=setInterval(()=>{if(polling||work.stop||!alive())return;polling=true;void client.request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies',{projectId:project.id,runId:run.runId})).then(current=>{if(alive()&&work.runId===current.runId){put(current);setProgress({name:target.name,completed:0,total:1,stage:statusName[current.status],started});}}).catch(()=>{}).finally(()=>{polling=false;});},2000);
        try{run=await client.request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies/execute'),{action:'execute',projectId:project.id,runId:run.runId,revision:run.revision,requestKey:requestKey()});put(run);}
        finally{clearInterval(timer);}
      }catch(reason){if(alive()&&!isAborted(reason)){setError(errorMessage(reason));}}
      finally{work.runId=undefined;}
    }finally{await work.cancellation;active.current=null;if(alive()){setProgress(undefined);setCanceling(false);await load();}}
  }
  async function update(run:StakeholderStrategy,action:'visibility'|'cancel'){
    setChanging(run.runId);setError('');
    try{const next=action==='cancel'?await cancelStakeholderStrategy(project.id,run.runId):await client.request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies'),{action,projectId:project.id,runId:run.runId,revision:run.revision,detailsVisibility:run.detailsVisibility==='managers'?'project':'managers',requestKey:requestKey()},'PATCH');put(next);}
    catch(reason){if(alive()&&!isAborted(reason))setError(errorMessage(reason));}
    finally{if(alive())setChanging('');}
  }
  /** Asked from the card: only opens the confirmation, never deletes on the first click. */
  function remove(run:StakeholderStrategy){ if(!changing){setRemoveError('');setRemoving(run);} }
  async function confirmRemove(run:StakeholderStrategy){
    if(changing)return;
    setChanging(run.runId);setRemoveError('');
    // PATCH is required here: the client defaults to POST, and POST is the create branch.
    try{await client.request<{runId:string}>(stakeholderUrl('stakeholder-strategies'),{action:'delete',projectId:project.id,runId:run.runId,revision:run.revision},'PATCH');setRemoving(undefined);await load();}
    catch(reason){if(alive()&&!isAborted(reason))setRemoveError(errorMessage(reason));}
    finally{if(alive())setChanging('');}
  }
  async function executeQueued(run:StakeholderStrategy){
    if(active.current)return;const work:ActiveWork={runId:run.runId,stop:false};active.current=work;setRunNotice('');setProgress({name:person?.name??'当前干系人',completed:0,total:1,stage:'正在生成',started:Date.now()});
    try{put(await client.request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies/execute'),{action:'execute',projectId:project.id,runId:run.runId,revision:run.revision,requestKey:requestKey()}));}
    catch(reason){if(alive()&&!isAborted(reason))setError(errorMessage(reason));}
    finally{await work.cancellation;active.current=null;if(alive())setProgress(undefined);}
  }
  const visibleRuns=runs.filter(run=>run.stakeholderId===person?.id);
  return <>
    <Disclosure className="stakeholder-strategies" actionId="stakeholder-strategy-panel" defaultExpanded
      label={<span className="stakeholder-strategy-heading">沟通建议{person&&<span> · {person.name}</span>}</span>}
      actions={canManage&&<Button variant="primary" disabled={!person||Boolean(progress)} onClick={()=>person&&void generate(person)}>生成当前策略</Button>}>
    <StakeholderGoal canManage={canManage} client={client} onChanged={()=>void load()} person={person} project={project}/>
    {progress&&<div className="stakeholder-run-progress" role="status"><strong>{progress.name} · {progress.stage}</strong><span>已处理 {progress.completed} / {progress.total} · 耗时 {elapsed} 秒</span></div>}
    {error&&<InlineNotice tone="warning">{error}</InlineNotice>}
    {runNotice&&<InlineNotice tone="info">{runNotice}</InlineNotice>}
    {visibleRuns[0]?<StrategyResult tasks={linkedTasks} run={visibleRuns[0]} canManage={canManage} person={person} progress={progress} canceling={canceling} changing={changing} update={update} generate={generate} executeQueued={executeQueued} remove={remove} setTaskRun={setTaskRun}/>:!progress&&!error&&<p className="stakeholder-strategy-empty">暂无可查看的策略。</p>}
    {(visibleRuns.length>1||cursor)&&<Disclosure label={`历史策略 · 已加载 ${visibleRuns.length} 条`}>{visibleRuns.slice(1).map(run=><StrategyResult tasks={linkedTasks} key={run.runId} run={run} canManage={canManage} person={person} progress={progress} canceling={canceling} changing={changing} update={update} generate={generate} executeQueued={executeQueued} remove={remove} setTaskRun={setTaskRun}/>)}{cursor&&<Button onClick={()=>void load(true)}>加载更早策略</Button>}</Disclosure>}
    <DialogPresence>{taskRun&&person&&taskRun.stakeholderId===person.id&&canManage&&<StakeholderTaskDialog open key={taskRun.runId} project={project} person={person} run={taskRun} client={client} currentUsername={currentUsername} onClose={()=>setTaskRun(undefined)} onCreated={result=>{setLinkedTasks(old=>[...old.filter(item=>item.taskId!==result.taskId),result]);onTaskCreated(result);}} onProjectConflict={onProjectConflict}/>}</DialogPresence>
    </Disclosure>
    <DialogPresence>{removing&&canManage&&<ModalShell open size="sm" title="删除沟通建议" busy={Boolean(changing)} onClose={()=>setRemoving(undefined)}
      secondary={<Button disabled={Boolean(changing)} onClick={()=>setRemoving(undefined)}>取消</Button>}
      primary={<Button loading={changing===removing.runId} variant="danger" onClick={()=>void confirmRemove(removing)}>确认删除</Button>}>
      <p>确认删除该建议？删除后无法恢复。</p>
      {removeError&&<InlineNotice tone="error">{removeError}</InlineNotice>}
    </ModalShell>}</DialogPresence>
  </>;
}

function StrategyResult({tasks,run,canManage,person,progress,canceling,changing,update,generate,executeQueued,remove,setTaskRun}:{tasks:StakeholderTaskResult[];run:StakeholderStrategy;canManage:boolean;person?:ProjectStakeholder;progress?:Progress;canceling:boolean;changing:string;update:(run:StakeholderStrategy,action:"visibility"|"cancel")=>Promise<void>;generate:(person:ProjectStakeholder,run?:StakeholderStrategy)=>Promise<void>;executeQueued:(run:StakeholderStrategy)=>Promise<void>;remove:(run:StakeholderStrategy)=>void;setTaskRun:(run:StakeholderStrategy)=>void}){
 const canRemove=canManage&&!['queued','running'].includes(run.status);
 const canRetry=canManage&&person&&run.capabilities.canRetry;
 const canExecute=canManage&&person&&run.capabilities.canExecute;
 return <article className="stakeholder-strategy-result" key={run.runId}>
    <header className="stakeholder-strategy-meta"><span>{statusName[run.status]} · {new Date(run.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</span><span>{run.detailsVisibility==='managers'?'仅管理者可见':'项目成员可见'} · 第 {run.attempt} 次生成{run.result&&` · 风险${{low:'低',medium:'中',high:'高'}[run.result.riskLevel]}`}</span></header>
    {!run.inputFreshness.fresh&&<p>输入已有变化，此策略待更新。</p>}{run.error&&<InlineNotice tone="error">{run.error}</InlineNotice>}
    {run.result&&<div className="stakeholder-strategy-content"><div className="stakeholder-strategy-priorities"><section><h4>沟通重点</h4><p>{run.result.communicationFocus}</p></section><section><h4>一周内第一步</h4><p>{run.result.firstStep}</p></section></div>{run.result.milestones?.length?<section className="stakeholder-strategy-milestones"><h4>提升路线</h4><ol>{run.result.milestones.map((step,index)=><li key={index}><b>{step.from} → {step.to}</b><span>{step.focus}</span><p>{step.action}</p></li>)}</ol></section>:null}<Disclosure actionId={`strategy-suggestions-${run.runId}`} defaultExpanded label={`沟通方式 · ${run.result.strategies.length} 条`}><section className="stakeholder-strategy-suggestions"><ol>{run.result.strategies.map((item,index)=><li key={index}><span aria-hidden="true">{String(index+1).padStart(2,'0')}</span><p>{item}</p></li>)}</ol></section></Disclosure><Disclosure actionId={`strategy-avoid-${run.runId}`} label="避免做法"><section className="stakeholder-strategy-avoid"><p>{run.result.avoid}</p></section></Disclosure></div>}
    {tasks.filter(item=>item.strategyId===run.runId).map(item=><p key={item.taskId}>项目任务：{item.task.task} · {item.task.status==="done"?"已落地":item.task.status==="blocked"?"受阻":item.task.status==="doing"?"进行中":"待开始"}</p>)}
    <ActionBar className="stakeholder-strategy-actions" surface="inline" label="策略操作"
      overflow={(run.capabilities.canCancel||canRetry||canExecute||run.capabilities.canShare||canRemove)&&<Menu portal label="更多策略操作">
        {run.capabilities.canCancel&&<MenuItem tone="danger" disabled={changing===run.runId||canceling} onSelect={()=>void update(run,'cancel')}>取消此运行</MenuItem>}
        {canRetry&&<MenuItem disabled={Boolean(progress)} onSelect={()=>void generate(person,run)}>重试此策略</MenuItem>}
        {canExecute&&<MenuItem disabled={Boolean(progress)} onSelect={()=>void executeQueued(run)}>继续执行</MenuItem>}
        {run.capabilities.canShare&&<MenuItem disabled={changing===run.runId} onSelect={()=>void update(run,'visibility')}>{run.detailsVisibility==='managers'?'共享给项目成员':'设为仅管理者可见'}</MenuItem>}
        {canRemove&&<MenuItem disabled={changing===run.runId} onSelect={()=>remove(run)} tone="danger">删除此策略</MenuItem>}
      </Menu>}
      secondary={canManage&&run.status==='completed'&&<Button disabled={!run.inputFreshness.fresh||Boolean(progress)} onClick={()=>setTaskRun(run)}>转为项目任务</Button>}
    />
  </article>;}
