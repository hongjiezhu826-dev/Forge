import { DateInput } from "../../components/ui/DateInput";
import {ActionBar} from "../../components/ui/ActionBar";
import {useEffect,useRef,useState} from 'react';
import type {ProjectHub,ProjectMilestone} from '../projectHubTypes';
import type {ProjectStakeholder} from '../../../lib/projects/stakeholders/types';
import type {StakeholderStrategy} from '../../../lib/projects/stakeholders/strategy';
import type {StakeholderTaskResult} from '../../../db/projectStakeholderTasks';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {Dialog} from '../../components/ui/Dialog';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {errorMessage,isAborted,requestKey,stakeholderUrl,StakeholderRequestError,type StakeholderClient} from './api';

export type StakeholderTaskContext={projectVersion:number;milestones:ProjectMilestone[];assignees:{username:string;displayName:string}[];tasks:StakeholderTaskResult[]};
export function StakeholderTaskDialog({project,person,run,client,currentUsername,onClose,onCreated,onProjectConflict,open=true,onExitComplete}:{open?:boolean;onExitComplete?:()=>void;project:ProjectHub;person:ProjectStakeholder;run:StakeholderStrategy;client:StakeholderClient;currentUsername:string;onClose:()=>void;onCreated:(task:StakeholderTaskResult)=>void;onProjectConflict:()=>void}){
  const contextLoaded=useRef(false);
  const [context,setContext]=useState<StakeholderTaskContext>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
  const [title,setTitle]=useState(run.detailsVisibility==='project'?run.result?.strategies[0]??`与${person.name}沟通`:`与${person.name}沟通`),[detail,setDetail]=useState(run.detailsVisibility==='project'?run.result?.firstStep??'':''),[assignedTo,setAssignedTo]=useState(''),[milestoneId,setMilestoneId]=useState(''),[dueDate,setDueDate]=useState(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date(Date.now()+7*86400000)));
  const [key]=useState(requestKey);
  useEffect(()=>{if(!open||contextLoaded.current)return;let active=true;void client.request<StakeholderTaskContext>(stakeholderUrl('stakeholder-tasks',{projectId:project.id,stakeholderId:person.id})).then(data=>{if(active){contextLoaded.current=true;setContext(data);setAssignedTo(data.assignees.some(item=>item.username===currentUsername)?currentUsername:'');setMilestoneId(data.milestones.length===1?data.milestones[0].id:'');}}).catch(reason=>{if(active&&!isAborted(reason))setError(errorMessage(reason));});return ()=>{active=false;};},[client,project.id,person.id,currentUsername,open]);
  const versionConflict=conflict||Boolean(context&&context.projectVersion!==project.version);
  async function refreshOptions(){setBusy(true);try{const fresh=await client.request<StakeholderTaskContext>(stakeholderUrl('stakeholder-tasks',{projectId:project.id,stakeholderId:person.id}));setContext(fresh);setConflict(false);setError('');}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}finally{if(client.active)setBusy(false);}}
  return <Dialog motion="smooth" ariaLabel="策略转为项目任务" className="stakeholder-dialog" open={open} onExitComplete={onExitComplete} onClose={()=>{if(!busy)onClose();}} closeOnEscape={!busy} closeOnBackdrop={!busy}><h2>转为项目任务</h2>
    {!context&&!error&&<p role="status">正在读取已保存的里程碑与负责人…</p>}
    <form onSubmit={async event=>{event.preventDefault();if(!context||versionConflict)return;setBusy(true);setError('');try{const result=await client.request<StakeholderTaskResult>(stakeholderUrl('stakeholder-tasks'),{action:'create',projectId:project.id,stakeholderId:person.id,strategyId:run.runId,strategyRevision:run.revision,projectVersion:project.version,milestoneId,assignedTo,title,detail,dueDate,requestKey:key});onCreated(result);onClose();}catch(reason){if(!isAborted(reason)){setError(errorMessage(reason));setConflict(reason instanceof StakeholderRequestError&&reason.status===409);}}finally{if(client.active)setBusy(false);}}}>
      <div className="stakeholder-form-grid"><Field className="stakeholder-wide" label="任务标题" required><input maxLength={180} value={title} onChange={event=>setTitle(event.target.value)}/></Field>
        <Field label="负责人" required><ChoiceSelect aria-label="负责人" placeholder="选择负责人" value={assignedTo} onValueChange={setAssignedTo} options={[{value:'',label:'选择负责人'},...(context?.assignees.map(item=>({value:item.username,label:`${item.displayName} · ${item.username}`}))??[])]} /></Field>
        <Field label="所属里程碑" required helper={context&&!context.milestones.length?'请先保存项目里程碑。':undefined}><ChoiceSelect aria-label="所属里程碑" placeholder="选择已保存的里程碑" value={milestoneId} onValueChange={setMilestoneId} options={[{value:'',label:'选择已保存的里程碑'},...(context?.milestones.map(item=>({value:item.id,label:item.title}))??[])]} /></Field>
        <Field label="截止日期" required><DateInput type="date" value={dueDate} onValueChange={setDueDate}/></Field>
        <Field className="stakeholder-wide" label="任务内容 / 交付要求" required><textarea maxLength={2000} rows={4} value={detail} onChange={event=>setDetail(event.target.value)}/></Field>
      </div>{error&&<InlineNotice tone="error">{error}</InlineNotice>}{versionConflict&&<InlineNotice tone="warning">项目或策略已有新版本，当前输入已保留。核对项目版本后刷新任务选项，再确认保存。<Button disabled={busy} onClick={onProjectConflict}>核对项目版本</Button><Button disabled={busy} onClick={()=>void refreshOptions()}>刷新任务选项</Button></InlineNotice>}
      <ActionBar className="stakeholder-dialog-actions" label="弹窗操作"><Button disabled={busy} onClick={onClose}>取消</Button><Button type="submit" variant="primary" loading={busy} disabled={!context||versionConflict||!context.milestones.some(item=>item.id===milestoneId)}>确认创建任务</Button></ActionBar>
    </form>
  </Dialog>;
}
