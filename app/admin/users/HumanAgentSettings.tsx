"use client";

import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {tenantFetch} from '../../../lib/client/tenantFetch';
import {Button} from '../../components/ui/Button';
import {PersonAvatar} from '../../components/ui/PersonAvatar';
import {SectionHeader} from '../../components/ui/SectionHeader';
import {CeramicCardSkeleton, MorphActionButton} from '../../components/ui/motion/primitives';

type Agent={open_id:string;name:string};
type Snapshot={initialized:boolean;version:number;agents:Agent[];candidates:Agent[]};

async function response<T>(result:Response):Promise<T>{
  const data=await result.json() as {error?:unknown};
  if(!result.ok)throw new Error(typeof data?.error==='string'?data.error:'操作未完成，请稍后重试。');
  return data as T;
}

export function HumanAgentSettings(){
  const [data,setData]=useState<Snapshot|null>(null),[selected,setSelected]=useState<string[]>([]);
  const [busy,setBusy]=useState(true),[fresh,setFresh]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const working=useRef(false),generation=useRef(0);
  const load=useCallback(async(current:number)=>{
    const next=await response<Snapshot>(await tenantFetch('/api/admin/hr-bot-agents',{cache:'no-store'}));
    if(current!==generation.current)return false;
    setData(next);setSelected(next.agents.map(agent=>agent.open_id));setFresh(true);return true;
  },[]);
  const refresh=useCallback(async()=>{
    if(working.current)return;
    const current=++generation.current;working.current=true;setBusy(true);setFresh(false);setError('');setNotice('');
    try{await load(current);}catch(caught){if(current===generation.current)setError(caught instanceof Error?caught.message:'客服设置加载失败。');}
    finally{if(current===generation.current){working.current=false;setBusy(false);}}
  },[load]);
  useEffect(()=>{const counter=generation,mutation=working;void refresh();return()=>{counter.current++;mutation.current=false;};},[refresh]);
  async function save(event:FormEvent){
    event.preventDefault();if(working.current||!fresh||!data?.initialized)return;
    const current=++generation.current;working.current=true;setBusy(true);setFresh(false);setError('');setNotice('');
    try{
      await response(await tenantFetch('/api/admin/hr-bot-agents',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:data.version,openIds:selected})}));
      if(current!==generation.current)return;
      try{if(await load(current))setNotice('客服设置已保存，机器人会自动同步。');}
      catch{if(current===generation.current)setError('已保存，但刷新失败，请刷新设置确认。');}
    }catch(caught){if(current===generation.current)setError(`${caught instanceof Error?caught.message:'保存失败。'} 请刷新设置后重试。`);}
    finally{if(current===generation.current){working.current=false;setBusy(false);}}
  }
  return <section className="account-settings-panel account-human-agent-settings" aria-label="HR问答客服设置" aria-busy={busy}>
    <SectionHeader title="HR问答客服" description="选择接收人工咨询的客服，最多 10 人。" actions={<Button disabled={busy} onClick={()=>void refresh()} size="small" variant="secondary">刷新客服名单</Button>} />
    {busy&&!data&&<CeramicCardSkeleton label="正在加载客服设置…" />}
    {data&&!data.initialized&&<p role="status">等待机器人连接后读取当前客服，请稍后刷新。</p>}
    {error&&<p className="account-administration-error" role="alert">{error}</p>}
    {notice&&<p className="account-administration-notice" role="status">{notice}</p>}
    <form onSubmit={save}>
      {data?.initialized&&<fieldset disabled={busy||!fresh} className="human-agent-settings__list"><legend>可选客服</legend>
        {data.candidates.map(person=><label key={person.open_id} className="human-agent-settings__person"><input checked={selected.includes(person.open_id)} disabled={!selected.includes(person.open_id)&&selected.length>=10} onChange={event=>{setSelected(current=>event.target.checked?[...current,person.open_id]:current.filter(id=>id!==person.open_id));setNotice('');}} type="checkbox"/><PersonAvatar name={person.name} size="sm" /><span>{person.name}</span></label>)}
        {!data.candidates.length&&<p>暂无可选人员。</p>}
      </fieldset>}
      <MorphActionButton aria-label="保存客服设置" className="account-settings-submit" disabled={busy||!fresh||!data?.initialized} phase={busy?'loading':notice?'success':error?'error':'idle'} loadingLabel="保存中…" successLabel="已保存" errorLabel="保存失败" type="submit" variant="primary">保存客服设置</MorphActionButton>
    </form>
  </section>;
}
