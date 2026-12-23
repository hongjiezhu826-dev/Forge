import {useEffect,useId,useRef,useState} from 'react';
import type {CommunicationPlan} from '../../../lib/projects/stakeholders/communication';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {DialogPresence,FormDialog} from '../../components/ui/Dialog';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {errorMessage,isAborted,requestKey,stakeholderUrl,type StakeholderClient} from './api';
import type {StakeholderTaskContext} from './StakeholderTaskDialog';

export async function matrixWorkbook(rows:CommunicationPlan[]){
  const XLSX=await import('xlsx');
  const values=[['姓名','象限','频率','渠道','沟通内容','负责人','复核状态'],...rows.map(row=>[row.name,row.quadrant,row.frequency,row.channel,row.content,row.assignee,row.needsReview?'待复核':'已确认'])];
  const sheet=XLSX.utils.aoa_to_sheet(values);
  for(const [key,cell] of Object.entries(sheet)){if(!key.startsWith('!')){cell.t='s';cell.v=String(cell.v??'');delete cell.f;}}
  sheet['!cols']=[{wch:20},{wch:14},{wch:16},{wch:18},{wch:60},{wch:20},{wch:12}];
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'沟通矩阵');return XLSX.write(book,{type:'array',bookType:'xlsx'}) as ArrayBuffer;
}
export function StakeholderPlans({projectId,client,canManage,refreshKey}:{projectId:string;client:StakeholderClient;canManage:boolean;refreshKey:string}){
  const [rows,setRows]=useState<CommunicationPlan[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[editing,setEditing]=useState<CommunicationPlan|null>(null),[assignees,setAssignees]=useState<StakeholderTaskContext['assignees']>([]);
  const epoch=useRef(0);
  const formId=useId();
  const [formError,setFormError]=useState('');
  const [versionNotice,setVersionNotice]=useState('');
  async function load(){const generation=++epoch.current;try{const result=await client.request<{items:CommunicationPlan[]}>(stakeholderUrl('stakeholder-plans',{projectId}));if(generation===epoch.current){setRows(result.items);setError('');}}catch(reason){if(generation===epoch.current&&!isAborted(reason))setError(errorMessage(reason));}}
  useEffect(()=>{let active=true;void Promise.resolve().then(()=>{if(active)void load();});return ()=>{active=false;epoch.current++;};},[projectId,client,refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  async function edit(row:CommunicationPlan){setError('');setFormError('');setVersionNotice('');setBusy(true);try{const data=await client.request<StakeholderTaskContext>(stakeholderUrl('stakeholder-tasks',{projectId,stakeholderId:row.stakeholderId}));setAssignees(data.assignees);setEditing({...row,sourceScoreRevision:row.currentScoreRevision});}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}finally{if(client.active)setBusy(false);}}

  async function savePlan(plan:CommunicationPlan){
    if(busy)return;
    setBusy(true);setFormError('');setVersionNotice('');
    try{
      await client.request(stakeholderUrl('stakeholder-plans'),{action:'save',projectId,stakeholderId:plan.stakeholderId,revision:plan.revision,sourceScoreRevision:plan.sourceScoreRevision,frequency:plan.frequency,channel:plan.channel,content:plan.content,assignee:plan.assignee,requestKey:requestKey()});
      setEditing(null);
      await load();
    }catch(reason){if(!isAborted(reason))setFormError(errorMessage(reason));}
    finally{if(client.active)setBusy(false);}
  }
  async function refreshPlan(plan:CommunicationPlan){
    if(busy)return;
    setBusy(true);setFormError('');setVersionNotice('');
    try{
      const current=await client.request<{items:CommunicationPlan[]}>(stakeholderUrl('stakeholder-plans',{projectId}));
      const row=current.items.find(item=>item.stakeholderId===plan.stakeholderId);
      if(!row)throw new Error('当前沟通计划已不可用。');
      setEditing({...plan,revision:row.revision,sourceScoreRevision:row.currentScoreRevision});
      setRows(current.items);
      setVersionNotice('版本已刷新，当前输入已保留。请核对评分后重新确认。');
    }catch(reason){if(!isAborted(reason))setFormError(errorMessage(reason));}
    finally{if(client.active)setBusy(false);}
  }
  return <section className="stakeholder-plans"><header className="stakeholder-section-head"><div><h3>沟通矩阵</h3></div><Button disabled={busy||!rows.some(row=>row.saved)} onClick={async()=>{setBusy(true);try{const saved=await client.request<{items:CommunicationPlan[]}>(stakeholderUrl('stakeholder-plans',{projectId,savedOnly:'true'}));const bytes=await matrixWorkbook(saved.items);if(!client.active)return;const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='沟通矩阵.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(reason){if(!isAborted(reason))setError(errorMessage(reason));}finally{if(client.active)setBusy(false);}}}>导出已保存矩阵</Button></header>
    {error&&<InlineNotice tone="error">{error}<Button onClick={()=>void load()}>刷新矩阵</Button></InlineNotice>}
    <div className="stakeholder-table-wrap"><table><thead><tr><th>干系人</th><th>象限</th><th>频率 / 渠道</th><th>沟通内容</th><th>负责人</th><th>状态</th>{canManage&&<th>操作</th>}</tr></thead><tbody>{rows.map(row=><tr key={row.stakeholderId}><th scope="row">{row.name}</th><td>{row.quadrant}</td><td>{row.frequency}<br/>{row.channel}</td><td>{row.content}</td><td>{row.assignee||'待确认'}</td><td>{!row.saved?'候选':row.needsReview?'待复核':'已确认'}</td>{canManage&&<td><Button variant="quiet" disabled={busy} aria-label={`编辑${row.name}的沟通计划`} onClick={()=>void edit(row)}>{row.saved?'编辑':'确认'}</Button></td>}</tr>)}</tbody></table></div>
    {!rows.length&&<p>暂无沟通计划</p>}
    <DialogPresence>{editing&&canManage&&<FormDialog open size="md" title={`${editing.name} · 沟通计划`} busy={busy} onClose={()=>setEditing(null)}
      formId={formId} submitLabel="确认并保存" onSubmit={event=>{event.preventDefault();void savePlan(editing);}}>
      <div className="stakeholder-form-grid">
        {(['frequency','channel'] as const).map(key=><Field key={key} label={key==='frequency'?'频率':'渠道'} required><input maxLength={100} value={editing[key]} disabled={busy} onChange={event=>setEditing({...editing,[key]:event.target.value})}/></Field>)}
        <Field label="负责人" required><ChoiceSelect aria-label="负责人" placeholder="选择负责人" value={editing.assignee} disabled={busy} onValueChange={next=>setEditing({...editing,assignee:next})} options={[{value:'',label:'选择负责人'},...assignees.map(item=>({value:item.username,label:`${item.displayName} · ${item.username}`}))]} /></Field>
        <Field className="stakeholder-wide" label="沟通内容" required><textarea rows={4} maxLength={2000} value={editing.content} disabled={busy} onChange={event=>setEditing({...editing,content:event.target.value})}/></Field>
      </div>
      {versionNotice&&<InlineNotice tone="info">{versionNotice}</InlineNotice>}
      {formError&&<InlineNotice tone="error">{formError} 当前输入已保留。<Button disabled={busy} onClick={()=>void refreshPlan(editing)}>刷新版本</Button></InlineNotice>}
    </FormDialog>}</DialogPresence>
  </section>;
}
