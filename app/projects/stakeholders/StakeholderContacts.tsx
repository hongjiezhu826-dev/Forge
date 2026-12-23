import { DateInput } from "../../components/ui/DateInput";
import {ActionBar} from "../../components/ui/ActionBar";
import {useEffect,useRef,useState} from 'react';
import type {ProjectStakeholder,StakeholderContact,StakeholderContactsResponse} from '../../../lib/projects/stakeholders/types';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {DialogPresence,Dialog} from '../../components/ui/Dialog';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {errorMessage,isAborted,requestKey,stakeholderUrl,type StakeholderClient} from './api';

const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
export function StakeholderContacts({person,client,canManage,onChanged}:{person:ProjectStakeholder;client:StakeholderClient;canManage:boolean;onChanged:()=>Promise<unknown>}){
  const [items,setItems]=useState<StakeholderContact[]>([]),[cursor,setCursor]=useState<string|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[open,setOpen]=useState(false);
  const epoch=useRef(0);
  async function load(more=false){const generation=++epoch.current;setLoading(true);try{const result=await client.request<StakeholderContactsResponse>(stakeholderUrl('stakeholder-contacts',{projectId:person.projectId,stakeholderId:person.id,...(more&&cursor?{cursor}:{})}));if(generation===epoch.current){setItems(previous=>more?[...previous,...result.items.filter(item=>!previous.some(old=>old.id===item.id))]:result.items);setCursor(result.nextCursor);setError('');}}catch(reason){if(!isAborted(reason)&&generation===epoch.current)setError(errorMessage(reason));}finally{if(client.active&&generation===epoch.current)setLoading(false);}}
  useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(active){setItems([]);setCursor(null);void load();}});return ()=>{active=false;epoch.current++;};},[person.id,person.revision,client]); // eslint-disable-line react-hooks/exhaustive-deps
  return <section className="stakeholder-contacts"><header className="stakeholder-section-head"><div><h3>{person.name} · 接触记录</h3></div>{canManage&&<Button onClick={()=>setOpen(true)}>新增接触</Button>}</header>
    {error&&<InlineNotice tone="error">{error}<Button onClick={()=>void load()}>重试</Button></InlineNotice>}
    {!items.length&&!loading&&<p>暂无可查看的接触记录。</p>}
    <div className="stakeholder-record-list">{items.map(item=><article key={item.id}><header><strong>{item.contactDate} · {item.method}</strong><small>{item.actor} · {item.detailsVisibility==='managers'?'管理者可见':'项目成员可见'}</small></header><p>{item.summary}</p>{item.reaction&&<p>对方反应：{item.reaction}</p>}{item.power!==null&&<small>影响力 {item.power} · 支持度 {item.support}</small>}</article>)}</div>
    {loading&&<p role="status">正在载入接触记录…</p>}{cursor&&<Button disabled={loading} onClick={()=>void load(true)}>加载更多接触记录</Button>}
    <DialogPresence>{open&&canManage&&<ContactEditor open key={person.id} person={person} client={client} onClose={()=>setOpen(false)} onRefresh={onChanged} onSaved={async()=>{await onChanged();await load();}}/>}</DialogPresence>
  </section>;
}
function ContactEditor({person,client,onClose,onSaved,onRefresh,open=true,onExitComplete}:{open?:boolean;onExitComplete?:()=>void;person:ProjectStakeholder;client:StakeholderClient;onClose:()=>void;onSaved:()=>Promise<void>;onRefresh:()=>Promise<unknown>}){
  const [date,setDate]=useState(today),[method,setMethod]=useState('一对一沟通'),[summary,setSummary]=useState(''),[reaction,setReaction]=useState(''),[visibility,setVisibility]=useState<'managers'|'project'>('managers');
  const [updateScore,setUpdateScore]=useState(false),[power,setPower]=useState(person.power),[support,setSupport]=useState(person.support),[busy,setBusy]=useState(false),[error,setError]=useState('');
  return <Dialog motion="smooth" ariaLabel="新增接触记录" className="stakeholder-dialog" open={open} onExitComplete={onExitComplete} onClose={()=>{if(!busy)onClose();}} closeOnEscape={!busy} closeOnBackdrop={!busy}><h2>记录与{person.name}的接触</h2><form onSubmit={async event=>{event.preventDefault();setBusy(true);try{await client.request(stakeholderUrl('stakeholder-contacts'),{action:'create',projectId:person.projectId,stakeholderId:person.id,revision:person.revision,contactDate:date,method,summary,reaction,detailsVisibility:visibility,power:updateScore?power:null,support:updateScore?support:null,requestKey:requestKey()});await onSaved();onClose();}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}finally{if(client.active)setBusy(false);}}}>
    <div className="stakeholder-form-grid"><Field label="接触日期" required><DateInput type="date" max={today()} value={date} onValueChange={setDate}/></Field><Field label="沟通方式" required><input maxLength={100} value={method} onChange={event=>setMethod(event.target.value)}/></Field>
      <Field className="stakeholder-wide" label="接触摘要" required><textarea rows={3} maxLength={2000} value={summary} onChange={event=>setSummary(event.target.value)}/></Field>
      <Field className="stakeholder-wide" label="对方反应"><textarea rows={2} maxLength={1000} value={reaction} onChange={event=>setReaction(event.target.value)}/></Field>
      <Field label="接触内容可见范围"><ChoiceSelect aria-label="接触内容可见范围" value={visibility} onValueChange={next=>setVisibility(next as typeof visibility)} options={[{value:'managers',label:'仅项目管理者'},{value:'project',label:'共享给项目成员'}]} /></Field>
      <label className="stakeholder-check"><input type="checkbox" checked={updateScore} onChange={event=>setUpdateScore(event.target.checked)}/>同时更新评分</label>
      {updateScore&&<><Field label="影响力" required><input type="number" min={0} max={10} step={1} value={power} onChange={event=>setPower(Number(event.target.value))}/></Field><Field label="支持度" required><input type="number" min={0} max={10} step={1} value={support} onChange={event=>setSupport(Number(event.target.value))}/></Field></>}
    </div>{error&&<InlineNotice tone="error">{error} 当前输入已保留。<Button disabled={busy} onClick={async()=>{setBusy(true);try{await onRefresh();setError('版本已刷新，请核对当前评分后再保存。');}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}finally{if(client.active)setBusy(false);}}}>刷新版本</Button></InlineNotice>}
    <ActionBar className="stakeholder-dialog-actions" label="弹窗操作"><Button disabled={busy} onClick={onClose}>取消</Button><Button type="submit" variant="primary" loading={busy}>保存接触记录</Button></ActionBar>
  </form></Dialog>;
}
