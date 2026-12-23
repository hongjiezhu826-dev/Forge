import {useEffect,useState} from 'react';
import type {ProjectHub} from '../projectHubTypes';
import type {ProjectStakeholder} from '../../../lib/projects/stakeholders/types';
import {Button} from '../../components/ui/Button';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {errorMessage,isAborted,requestKey,stakeholderUrl,type StakeholderClient} from './api';

type Goal={stakeholderId:string;targetSupport:number;currentReason:string;revision:number;updatedAt:string};
/** The support level this relationship should reach, and the manager's read on why it sits where it does today. */
export function StakeholderGoal({project,person,client,canManage,onChanged}:{project:ProjectHub;person?:ProjectStakeholder;client:StakeholderClient;canManage:boolean;onChanged?:()=>void}){
 const [goal,setGoal]=useState<Goal|null>(null),[target,setTarget]=useState(5),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
 useEffect(()=>{
  let active=true;
  void Promise.resolve().then(()=>{
   if(!active)return;
   setGoal(null);setError('');setSaved('');
   if(!person)return;
   setTarget(Math.min(10,person.support+1));setReason('');
   return client.request<{goal:Goal|null}>(stakeholderUrl('stakeholder-goals',{projectId:project.id,stakeholderId:person.id}))
    .then(data=>{if(!active)return;setGoal(data.goal);if(data.goal){setTarget(data.goal.targetSupport);setReason(data.goal.currentReason);}})
    .catch(reason=>{if(active&&!isAborted(reason))setError(errorMessage(reason));});
  });
  return ()=>{active=false;};
 },[person?.id,person?.revision,project.id,project.version,client]); // eslint-disable-line react-hooks/exhaustive-deps -- reloads the selected person's goal
 async function save(){
  if(!person||busy)return;setBusy(true);setError('');setSaved('');
  try{
   const updated=await client.request<Goal|null>(stakeholderUrl('stakeholder-goals'),{action:'save',projectId:project.id,stakeholderId:person.id,targetSupport:target,currentReason:reason,revision:goal?.revision??0,requestKey:requestKey()});
   if(!updated)throw new Error('未能读取保存后的目标，请刷新后核对。');
   setGoal(updated);setTarget(updated.targetSupport);setReason(updated.currentReason);
   setSaved('目标已保存。重新生成策略后，会按这个目标给出分阶段路线。');onChanged?.();
  }catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}
  finally{setBusy(false);}
 }
 const gap=person?target-person.support:0;
 const comparison=gap>0?`还差 ${gap} 分`:gap<0?`超出 ${-gap} 分`:'已达成';
 return <section className="stakeholder-goal" aria-label="支持度目标">
  {!person?<p className="stakeholder-goal-hint">未选择干系人</p>:<>
   <div className="stakeholder-goal-grid">
    <div className="stakeholder-goal-scores">
     <dl>
      <dt>当前支持度</dt>
      <dd>{person.support} 分</dd>
     </dl>
     {canManage?<Field label="目标支持度">
      <input max={10} min={0} onChange={event=>setTarget(Math.max(0,Math.min(10,Number(event.target.value))))} type="number" value={target}/>
     </Field>:<dl>
      <dt>目标支持度</dt>
      <dd>{goal?`${goal.targetSupport} 分`:'未设置'}</dd>
     </dl>}
     <dl>
      <dt>目标差距</dt>
      <dd><output>{canManage||goal?comparison:'—'}</output></dd>
     </dl>
    </div>
    {canManage?<Field label="当前评分依据">
     <textarea maxLength={2000} onChange={event=>setReason(event.target.value)} placeholder="例如：他担心增加审批会拖慢交付。" rows={2} value={reason}/>
    </Field>:<dl>
     <dt>当前评分依据</dt>
     <dd>{goal?.currentReason||'未填写'}</dd>
    </dl>}
    {canManage&&<Button disabled={busy} onClick={()=>void save()}>{goal?'更新目标':'保存目标'}</Button>}
   </div>
   {error&&<InlineNotice tone="warning">{error}</InlineNotice>}
   {saved&&<InlineNotice tone="info">{saved}</InlineNotice>}
  </>}
 </section>;
}
