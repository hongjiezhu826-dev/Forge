"use client";
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Button} from '../components/ui/Button';
import {ModalShell} from '../components/ui/Dialog';
import {Field} from '../components/ui/Field';
import {ActionBar} from '../components/ui/ActionBar';
import {InlineNotice} from '../components/ui/InlineNotice';
import {tenantFetch} from '../../lib/client/tenantFetch';
import './collaboration.css';

type Data={comments:Array<{id:string;author:string;content:string;mentionsJson:string;createdAt:string}>;members:Array<{username:string}>;subscriptions:string[];settings:{enabled:boolean;days:number[];overdue:boolean;revision:number};groupSync?:{pending:number;failed:number;lastSuccessAt:string|null};groupBindings?:Array<{chatId:string;enabled:boolean;notificationsEnabled:boolean;revision:number}>;groupWebhook:{configured:boolean;url:string;enabled:boolean};canManage:boolean;canComment:boolean;readOnly:boolean};
export async function collaborationRequest<T>(projectId:string,input?:Record<string,unknown>,signal?:AbortSignal,query=''):Promise<T>{
 const r=await tenantFetch(`/api/project-hubs/collaboration?projectId=${encodeURIComponent(projectId)}${query}`,input?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,projectId}),signal}:{signal,cache:'no-store'});
 const data=await r.json() as T&{error?:string};if(!r.ok)throw new Error(data.error??'操作未完成');return data;
}
export function ProjectCollaboration({projectId,target,onClose,open=true,onExitComplete}:{open?:boolean;onExitComplete?:()=>void;projectId:string;target?:{type:'task'|'milestone';id:string;title:string};onClose:()=>void}){
 const loaded=useRef(false);
 const unbindTrigger=useRef<HTMLButtonElement>(null),cancelUnbind=useRef<HTMLButtonElement>(null);
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[content,setContent]=useState(''),[mentions,setMentions]=useState<string[]>([]),[key,setKey]=useState(()=>crypto.randomUUID());
 const [unbinding,setUnbinding]=useState<NonNullable<Data['groupBindings']>[number]>();
 const [unbindError,setUnbindError]=useState('');
 const [days,setDays]=useState('2,1,0'),[events,setEvents]=useState<string[]>([]),[enabled,setEnabled]=useState(true),[overdue,setOverdue]=useState(true),[saved,setSaved]=useState('');
 const [webhookUrl,setWebhookUrl]=useState(''),[webhookSecret,setWebhookSecret]=useState(''),[webhookEnabled,setWebhookEnabled]=useState(true);
 const query=target?`&targetType=${target.type}&targetId=${encodeURIComponent(target.id)}`:'';
 useLayoutEffect(()=>{
  if(unbinding)cancelUnbind.current?.focus();
  else if(unbindTrigger.current){unbindTrigger.current.focus();unbindTrigger.current=null;}
 },[unbinding]);
 useEffect(()=>{if(!open||loaded.current)return;const c=new AbortController();void collaborationRequest<Data>(projectId,undefined,c.signal,query).then(d=>{if(c.signal.aborted)return;loaded.current=true;setData(d);setDays(d.settings.days.join(','));setEvents(d.subscriptions);setEnabled(d.settings.enabled);setOverdue(d.settings.overdue);setWebhookUrl(d.groupWebhook.url);setWebhookEnabled(d.groupWebhook.enabled);}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[projectId,query,open]);
 async function save(action:'comment'|'settings'|'subscription'|'groupwebhook'){
  if(busy||!data)return;setBusy(true);setError('');setSaved('');
  try{
   const input=action==='comment'?{action,targetType:target?.type,targetId:target?.id,content,mentions,requestKey:key}:action==='settings'?{action,days:days.split(/[,，]/).filter(s=>s.trim()).map(Number),enabled,overdue,revision:data.settings.revision}:action==='groupwebhook'?{action,url:webhookUrl,secret:webhookSecret,enabled:webhookEnabled}:{action,events};
   await collaborationRequest(projectId,input);
   if(action==='comment'){setContent('');setMentions([]);setKey(crypto.randomUUID());}
   const fresh=await collaborationRequest<Data>(projectId,undefined,undefined,query);setData(fresh);setSaved(action==='comment'?'评论已发布':'设置已保存');
  }catch(e){setError(e instanceof Error?e.message:'保存失败');}finally{setBusy(false);}
 }
 async function unbind(){
  if(busy||!unbinding||!data?.canManage||data.readOnly)return;
  const {chatId,revision}=unbinding;
  setBusy(true);setUnbindError('');setSaved('');
  try{
   await collaborationRequest(projectId,{action:'groupunbind',chatId,revision});
  }catch(e){setUnbindError(e instanceof Error?e.message:'解绑失败');setBusy(false);return;}
  setData({...data,groupBindings:data.groupBindings?.map(binding=>binding.chatId===chatId?{...binding,enabled:false}:binding)});
  setUnbinding(undefined);
  setSaved('已解除应用群绑定，群指令和应用群通知已停止。');
  try{setData(await collaborationRequest<Data>(projectId,undefined,undefined,query));setError('');}
  catch(e){setError(e instanceof Error?e.message:'绑定状态读取失败');}
  finally{setBusy(false);}
 }
 return <ModalShell open={open} onExitComplete={onExitComplete} ariaLabel={unbinding?undefined:target?'项目讨论':undefined}
  title={unbinding?'解除飞书群绑定？':target?target.title:'提醒与订阅'} size={unbinding?'sm':'md'} className="project-collaboration-dialog" busy={busy}
  onClose={unbinding?()=>setUnbinding(undefined):onClose}
  secondary={unbinding&&<Button ref={cancelUnbind} disabled={busy} onClick={()=>setUnbinding(undefined)}>取消</Button>}
  primary={unbinding
    ? <Button variant="danger" loading={busy} onClick={()=>void unbind()}>解除群绑定</Button>
    : target&&data?.canComment&&!data.readOnly&&<Button variant="primary" disabled={!content.trim()} loading={busy} onClick={()=>void save('comment')}>发布评论</Button>}>
  {unbinding&&<><p>群 {unbinding.chatId} 将停止接收该项目的应用群通知，也无法再使用项目群指令。</p>{unbindError&&<InlineNotice tone="error">{unbindError}</InlineNotice>}</>}
  <div hidden={Boolean(unbinding)}>
  {error&&<InlineNotice tone="error">{error}</InlineNotice>}{saved&&<InlineNotice tone="success">{saved}</InlineNotice>}
  {!data?<p>正在载入…</p>:target?<>
   <div className="project-discussion-list">{data.comments.length?data.comments.map(c=><article key={c.id}><small>{c.author} · {new Date(c.createdAt).toLocaleString('zh-CN')}</small><p>{c.content}</p>{JSON.parse(c.mentionsJson).length>0&&<small>@ {JSON.parse(c.mentionsJson).join('、')}</small>}</article>):<p>暂无讨论。</p>}</div>
   {data.readOnly?<p>已归档项目仅供查阅。</p>:data.canComment?<>
    <Field label="发表评论"><textarea rows={4} maxLength={4000} value={content} disabled={busy} onChange={e=>{setContent(e.target.value);setKey(crypto.randomUUID());}}/></Field>
    <fieldset className="project-mention-options"><legend>@ 项目成员</legend>{data.members.map(m=><label key={m.username}><input type="checkbox" checked={mentions.includes(m.username)} disabled={busy} onChange={e=>{setMentions(old=>e.target.checked?[...old,m.username]:old.filter(n=>n!==m.username));setKey(crypto.randomUUID());}}/>{m.username}</label>)}</fieldset>
   </>:<p>当前角色可查阅讨论。</p>}
  </>:<>
   <section><h3>动态订阅</h3><div className="project-mention-options">{[['member','成员变更'],['submission','交付提交'],['acceptance','验收结果']].map(([value,label])=><label key={value}><input type="checkbox" disabled={busy} checked={events.includes(value)} onChange={e=>setEvents(old=>e.target.checked?[...old,value]:old.filter(v=>v!==value))}/>{label}</label>)}</div><ActionBar label="订阅操作"><Button variant="primary" disabled={busy} onClick={()=>void save('subscription')}>保存订阅</Button></ActionBar></section>
   {data.canManage&&!data.readOnly&&<section><h3>任务自动催办</h3><label className="project-check-option"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>启用站内提醒</label><Field label="截止前提醒天数" helper="用逗号分隔；0 表示截止当天，可填写 0～30。"><input value={days} disabled={busy} onChange={e=>setDays(e.target.value)}/></Field><label className="project-check-option"><input type="checkbox" checked={overdue} disabled={busy} onChange={e=>setOverdue(e.target.checked)}/>逾期后每天提醒</label><ActionBar label="催办设置"><Button variant="primary" disabled={busy} onClick={()=>void save('settings')}>保存催办设置</Button></ActionBar></section>}
   <section><h3>飞书项目群</h3>{data.groupSync&&<p>等待发送 {data.groupSync.pending} · 发送失败 {data.groupSync.failed}{data.groupSync.lastSuccessAt&&<> · 最近送达 {new Date(data.groupSync.lastSuccessAt).toLocaleString("zh-CN",{hour12:false})}</>}{data.groupSync.failed>0&&<>。请核对群绑定与机器人权限。</>}</p>}{data.groupBindings?.length?data.groupBindings.map(binding=><div key={binding.chatId}><p>{binding.chatId} · {binding.enabled?(binding.notificationsEnabled?'群指令与项目动态已绑定':'仅群指令已绑定，在群内重发绑定指令可启用项目动态'):'已解绑'}</p>{binding.enabled&&data.canManage&&!data.readOnly&&<Button variant="danger" disabled={busy} onClick={event=>{unbindTrigger.current=event.currentTarget;setUnbindError('');setUnbinding(binding);}}>解除群绑定</Button>}</div>):<p>尚未绑定应用群。</p>}<p>在群内向 FORGE 发送「绑定项目 项目名」即可绑定。</p></section>
   {data.canManage&&!data.readOnly&&<section><h3>项目专属 Webhook（兼容）</h3><Field label="项目群机器人 Webhook"><input value={webhookUrl} disabled={busy} onChange={e=>setWebhookUrl(e.target.value)} placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/…"/></Field><Field label="签名密钥（可选）"><input value={webhookSecret} disabled={busy} onChange={e=>setWebhookSecret(e.target.value)}/></Field><label className="project-check-option"><input type="checkbox" checked={webhookEnabled} disabled={busy} onChange={e=>setWebhookEnabled(e.target.checked)}/>启用兼容群通知</label><ActionBar label="群通知设置"><Button variant="primary" disabled={busy} onClick={()=>void save('groupwebhook')}>保存群通知</Button></ActionBar></section>}
  </>}
  </div>
 </ModalShell>;
}
