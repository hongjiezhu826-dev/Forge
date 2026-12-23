'use client';
import {useCallback,useEffect,useState} from 'react';
import {tenantFetch} from '../../lib/client/tenantFetch';
import type {TaskCenterView} from '../../db/feishuTaskCenter';
import {Disclosure} from '../components/ui/Disclosure';
import {Button} from '../components/ui/Button';
import {Field} from '../components/ui/Field';
import {MorphActionButton} from '../components/ui/motion/primitives';
import './feishu-task-sync.css';
const labels:Record<string,string>={paused:'同步已暂停','not-enabled':'未选用',synced:'已同步',pending:'等待同步',candidate:'等待确认',create_unknown:'创建结果待核对',permission_blocked:'需要管理员恢复权限',remote_missing:'飞书任务已不存在',retire_pending:'等待清理原任务',retired:'已停止同步',reassign_pending:'正在更新负责人',conflict:'网站已有更新，请核对'};
const statuses:Record<string,string>={pending:'待处理',completed:'已完成',rejected:'已驳回',snoozed:'已搁置'};
export function FeishuTaskSync({isAdmin=false}:{isAdmin?:boolean}){
 const [data,setData]=useState<TaskCenterView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[guid,setGuid]=useState<Record<string,string>>({});
 const load=useCallback(async()=>{try{const response=await tenantFetch('/api/integrations/feishu/tasks',{cache:'no-store'});if(!response.ok)throw new Error('暂时无法读取任务状态，请检查飞书绑定。');setData(await response.json());setError('');}catch(e){setData(null);setError(e instanceof Error?e.message:'暂时无法读取任务状态。');}},[]);
 useEffect(()=>{const timer=setTimeout(()=>void load(),0);return()=>clearTimeout(timer);},[load]);
 async function act(body:Record<string,unknown>){if(busy)return;setBusy(true);setError('');try{const response=await tenantFetch('/api/integrations/feishu/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!response.ok)throw new Error('任务或权限已变更，请刷新后重试。');await load();}catch(e){const message=e instanceof Error?e.message:'暂时无法处理。';setError(message);throw new Error(message);}finally{setBusy(false);}}
 return <section className="feishu-task-sync" aria-label="飞书原生任务">
  {error&&<p role="alert">{error}</p>}
  {!data&&!error&&<p role="status">正在读取任务状态…</p>}
  {data&&<Disclosure label="飞书任务" defaultExpanded={data.items.length>0||data.candidates.length>0}>
   <div className="feishu-task-sync__actions">
    <p className="feishu-task-sync__mode">{data.mode==='off'?'同步已暂停':data.mode==='outbound'?'Forge 同步至飞书':'飞书变更待本人确认'}</p>
    <Button size="small" variant="quiet" disabled={busy} onClick={()=>void load()}>刷新任务状态</Button>
   </div>
   {data.candidates.length>0&&<ul className="feishu-task-sync__list">{data.candidates.map(c=><li key={c.id}>
    <strong>{c.title}</strong><p>{c.remoteDone?'飞书任务已完成，是否同步到网站？':'飞书任务已恢复，是否恢复网站待办？'} 网站当前状态：{statuses[c.siteStatus]??'待核对'}。</p>
    <div className="feishu-task-sync__actions"><Button disabled={busy||data.mode!=='confirm'} onClick={()=>void act({action:'confirm-status',candidateId:c.id,expectedVersion:c.siteVersion})}>{c.remoteDone?'同步完成到网站':'恢复网站待办'}</Button><Button variant="quiet" disabled={busy||data.mode==='off'} onClick={()=>void act({action:'keep-site',candidateId:c.id,linkId:c.linkId,expectedVersion:c.siteVersion})}>保留网站状态</Button></div>
   </li>)}</ul>}
   {data.items.length>0&&<ul className="feishu-task-sync__list">{data.items.map(item=><li key={item.taskId}>
    <div className="feishu-task-sync__item"><strong>{item.title}</strong><span>{labels[item.state]??'状态待核对'}</span></div>
    <div className="feishu-task-sync__actions">
     {item.canEnable&&<MorphActionButton size="small" disabled={busy} loadingLabel="同步中…" successLabel="已开启同步" errorLabel="同步失败" onAction={()=>act({action:'enable-task',taskId:item.taskId})}>同步此任务</MorphActionButton>}
     {item.remoteGuid&&data.mode!=='off'&&<Button size="small" variant="quiet" disabled={busy} onClick={()=>void act({action:'reconcile',linkId:item.linkId})}>核对状态</Button>}
     {item.remoteGuid&&['permission_blocked','pending','reassign_pending'].includes(item.state)&&data.mode!=='off'&&<Button size="small" disabled={busy} onClick={()=>void act({action:'retry-update',linkId:item.linkId})}>重试更新</Button>}
    </div>
    {isAdmin&&item.state==='create_unknown'&&<div className="feishu-task-sync__adopt"><Field label="现有飞书任务 GUID"><input value={guid[item.linkId]??''} onChange={event=>setGuid({...guid,[item.linkId]:event.target.value})} maxLength={100}/></Field><Button disabled={busy||data.mode==='off'||!guid[item.linkId]} onClick={()=>void act({action:'adopt-existing',linkId:item.linkId,guid:guid[item.linkId]})}>核对并接续</Button></div>}
   </li>)}</ul>}
  </Disclosure>}
  {!data&&error&&<Button variant="quiet" onClick={()=>void load()}>刷新任务状态</Button>}
 </section>;
}
