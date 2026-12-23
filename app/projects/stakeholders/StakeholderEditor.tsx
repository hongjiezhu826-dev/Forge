import {ActionBar} from "../../components/ui/ActionBar";
import {useRef,useState} from 'react';
import type {ProjectAccountOption} from '../projectHubTypes';
import type {ProjectStakeholder} from '../../../lib/projects/stakeholders/types';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {Dialog} from '../../components/ui/Dialog';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {errorMessage,isAborted,StakeholderRequestError} from './api';

export function StakeholderEditor({person,accounts,onClose,onSave,onRefresh,open=true,onExitComplete}:{open?:boolean;onExitComplete?:()=>void;person:ProjectStakeholder|null;accounts:ProjectAccountOption[];onClose:()=>void;onSave:(fields:Partial<ProjectStakeholder>)=>Promise<void>;onRefresh:()=>Promise<ProjectStakeholder|undefined>}){
  const [draft,setDraft]=useState(()=>({name:person?.name??'',orgRole:person?.orgRole??'',memberUsername:person?.memberUsername??null,power:person?.power??5,support:person?.support??5,positioned:person?.positioned??false,concern:person?.concern??'',detailsVisibility:person?.detailsVisibility??'managers',revision:person?.revision}));
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[server,setServer]=useState<ProjectStakeholder>();
  const [notice,setNotice]=useState('');
  const title=person?'编辑干系人':'新增干系人',nameRef=useRef<HTMLInputElement>(null);
  const set=<K extends keyof typeof draft>(key:K,value:typeof draft[K])=>setDraft(current=>({...current,[key]:value}));
  function close(){setError('');setNotice('');setConflict(false);setServer(undefined);onClose();}
  async function refresh(){setBusy(true);try{const latest=await onRefresh();if(latest){setServer(latest);set('revision',latest.revision);setConflict(false);setError('');setNotice('版本已刷新，当前输入已保留。请核对服务器内容后再保存。');}}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}finally{setBusy(false);}}
  return <Dialog motion="smooth" ariaLabel={title} className="stakeholder-dialog" initialFocusRef={nameRef} open={open} onExitComplete={onExitComplete} onClose={()=>{if(!busy)close();}} closeOnEscape={!busy} closeOnBackdrop={!busy}>
    <header><h2>{title}</h2><Button disabled={busy} onClick={close} variant="quiet" aria-label="关闭干系人编辑">关闭</Button></header>
    <form onSubmit={async event=>{event.preventDefault();setBusy(true);setError('');setNotice('');try{await onSave(draft);close();}catch(reason){if(!isAborted(reason)){setError(errorMessage(reason));setConflict(reason instanceof StakeholderRequestError&&reason.status===409);}}finally{setBusy(false);}}}>
      <div className="stakeholder-form-grid">
        <Field label="姓名" required><input ref={nameRef} maxLength={100} value={draft.name} onChange={event=>set('name',event.target.value)}/></Field>
        <Field label="角色 / 部门"><input maxLength={200} value={draft.orgRole} onChange={event=>set('orgRole',event.target.value)}/></Field>
        <Field label="关联账号"><ChoiceSelect aria-label="关联账号" placeholder="外部人员 / 不关联" value={draft.memberUsername??''} onValueChange={next=>{const username=next||null;const account=accounts.find(item=>item.username===username);setDraft(current=>({...current,memberUsername:username,name:current.name.trim()?current.name:(account?.displayName||account?.username||'').slice(0,100)}));}} options={[{value:'',label:'外部人员 / 不关联'},...(draft.memberUsername&&!accounts.some(item=>item.username===draft.memberUsername)?[{value:draft.memberUsername,label:'原账号已不可选',disabled:true}]:[]),...accounts.map(item=>({value:item.username,label:`${item.displayName} · ${item.username}`}))]} /></Field>
        <Field label="顾虑可见范围"><ChoiceSelect aria-label="顾虑可见范围" value={draft.detailsVisibility} onValueChange={next=>set('detailsVisibility',next as 'managers'|'project')} options={[{value:'managers',label:'仅项目管理者'},{value:'project',label:'共享给项目成员'}]} /></Field>
        <Field label="影响力" required><input type="number" min={0} max={10} step={1} value={draft.power} onChange={event=>{set('power',Number(event.target.value));set('positioned',true);}}/></Field>
        <Field label="支持度" required><input type="number" min={0} max={10} step={1} value={draft.support} onChange={event=>{set('support',Number(event.target.value));set('positioned',true);}}/></Field>
        <label className="stakeholder-check"><input type="checkbox" checked={draft.positioned} onChange={event=>set('positioned',event.target.checked)}/>评分已确认</label>
        <Field className="stakeholder-wide" label="主要顾虑"><textarea maxLength={2000} rows={4} value={draft.concern} onChange={event=>set('concern',event.target.value)}/></Field>
      </div>
      {error&&<InlineNotice tone={conflict?'warning':'error'}>{error}</InlineNotice>}
      {notice&&<InlineNotice tone="info">{notice}</InlineNotice>}
      {server&&<p>服务器内容：{server.name} · 影响力 {server.power} / 支持度 {server.support}</p>}
      <ActionBar className="stakeholder-dialog-actions" label="弹窗操作">{conflict&&<Button disabled={busy} onClick={()=>void refresh()}>刷新版本</Button>}<Button disabled={busy} onClick={close}>取消</Button><Button type="submit" variant="primary" loading={busy}>保存</Button></ActionBar>
    </form>
  </Dialog>;
}
