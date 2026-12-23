'use client';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {tenantFetch} from '../../../lib/client/tenantFetch';
import type {SupplySnapshot} from '../../../features/administration/contracts';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {Field} from '../../components/ui/Field';
import {PersonAvatar} from '../../components/ui/PersonAvatar';
import {SectionHeader} from '../../components/ui/SectionHeader';
import {StatusTag} from '../../components/ui/StatusTag';
import {CeramicCardSkeleton, MorphActionButton} from '../../components/ui/motion/primitives';

async function response<T>(value:Response):Promise<T>{const data=await value.json() as {error?:unknown};if(!value.ok)throw new Error(typeof data.error==='string'?data.error:'操作未完成，请稍后重试。');return data as T;}
export function ItSupplySettings(){
 const warehouse='cn' as const;
 const [data,setData]=useState<SupplySnapshot|null>(null),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const generation=useRef(0),working=useRef(false);
 const load=useCallback(async()=>{
  const current=++generation.current;setBusy(true);setData(null);setSelected('');setError('');
  try{const next=await response<SupplySnapshot>(await tenantFetch(`/api/administration?warehouseId=${warehouse}`,{cache:'no-store'}));if(current===generation.current)setData(next);}
  catch(caught){if(current===generation.current)setError(caught instanceof Error?caught.message:'设置加载失败。');}
  finally{if(current===generation.current)setBusy(false);}
 },[]);
 useEffect(()=>{let active=true;const requestGeneration=generation;void Promise.resolve().then(()=>{if(active)void load();});return()=>{active=false;requestGeneration.current++;};},[load]);
 const handler=data?.handlers?.find(row=>row.kind==='it');
 const save=async(event:FormEvent)=>{
  event.preventDefault();if(working.current||busy||!data?.canConfigure||!selected||!handler)return;
  working.current=true;setBusy(true);setError('');setNotice('');
  try{await response(await tenantFetch('/api/administration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'recipient',warehouseId:warehouse,input:{handlerKind:'it',userId:selected,version:handler.settingsVersion}})}));await load();setNotice('已保存中国库 IT 处理人。');}
  catch(caught){setData(null);setError(caught instanceof Error?caught.message:'保存失败，请刷新后重试。');}
  finally{working.current=false;setBusy(false);}
 };
 return <section className="account-settings-panel" aria-label="IT 物资处理人设置" aria-busy={busy}>
  <SectionHeader title="IT 物资处理人" actions={<Button size="small" variant="secondary" disabled={busy} onClick={()=>void load()}>刷新</Button>}/>
  {busy && !data && <CeramicCardSkeleton label="正在加载 IT 物资处理人…" />}
  {handler && <div className="account-administration-current">
    <div className="account-settings-person">
      {handler.recipientName && <PersonAvatar name={handler.recipientName} size="sm" />}
      <span><small>当前处理人</small><strong>{handler.recipientName || '尚未设置'}</strong></span>
    </div>
    <div className="account-settings-badges">
      <StatusTag status="neutral">中国库</StatusTag>
      <StatusTag status={handler.notificationReady ? 'success' : 'neutral'}>飞书通知：{handler.notificationReady ? '已连接' : '未连接'}</StatusTag>
    </div>
  </div>}
  {data?.canConfigure&&handler&&<form onSubmit={event=>void save(event)}>
   <Field label="更换 IT 处理人"><ChoiceSelect aria-label="更换 IT 处理人" disabled={busy} placeholder="请选择同事" value={selected} onValueChange={setSelected} options={[{ value: "", label: "请选择同事" }, ...data.recipients.map(person => ({ value: person.userId, label: person.name }))]} /></Field>
   <MorphActionButton aria-label="保存 IT 处理人" className="account-settings-submit" type="submit" variant="primary" phase={busy?'loading':notice?'success':error?'error':'idle'} loadingLabel="保存中…" successLabel="已保存" errorLabel="保存失败" disabled={!selected||busy}>保存 IT 处理人</MorphActionButton>
  </form>}
  {error&&<p role="alert" className="account-administration-error">{error}</p>}{notice&&<p role="status" className="account-administration-notice">{notice}</p>}
 </section>;
}
