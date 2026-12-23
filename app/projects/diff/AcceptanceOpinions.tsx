"use client";
import {useContext,useEffect,useState} from 'react';
import {OverlayOpenContext} from '../../../lib/client/AccessibleOverlay';
import type {AcceptanceCommentsResponse,DeliverableGroup} from '../../../lib/projects/diff/contracts';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {ActionBar} from '../../components/ui/ActionBar';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {CeramicSkeleton} from '../../components/ui/motion/primitives';
import {lensRequest,LensRequestError,useLensWrite} from './lens-client';
export function AcceptanceOpinions({group,readOnly}:{group:DeliverableGroup;readOnly:boolean}){
  const [id,setId]=useState(group.versions.at(-2)?.id??group.versions[0]?.id??'');
  return <><Field label="提出意见的版本"><ChoiceSelect aria-label="提出意见的版本" value={id} onValueChange={setId} options={group.versions.map(v=>({value:v.id,label:`V${v.visibleVersion} · ${v.sourceName}`}))} /></Field>{id&&<OpinionsBody key={id} deliverableId={id} group={group} readOnly={readOnly}/>}</>;
}
function OpinionsBody({deliverableId,group,readOnly}:{deliverableId:string;group:DeliverableGroup;readOnly:boolean}){
  const overlayOpen=useContext(OverlayOpenContext);
  const [data,setData]=useState<AcceptanceCommentsResponse|null>(null);const [draft,setDraft]=useState('');const [importing,setImporting]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const write=useLensWrite();
  const url=`/api/project-hubs/acceptance-comments?deliverableId=${encodeURIComponent(deliverableId)}`;
  useEffect(()=>{if(!overlayOpen)return;const c=new AbortController();void lensRequest<AcceptanceCommentsResponse>(url,{signal:c.signal,cache:'no-store'}).then(v=>{if(!c.signal.aborted)setData(v);}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'意见加载失败');});return()=>c.abort();},[url,overlayOpen]);
  async function save(){if(!data||busy)return;setBusy(true);setError('');try{const next=await write<AcceptanceCommentsResponse>('/api/project-hubs/acceptance-comments','POST',{deliverableId,contents:draft.split('\n').map(s=>s.trim()).filter(Boolean),...(importing?{sourceFingerprint:data.importPreview.fingerprint}:{})});setData(next);setDraft('');setImporting(false);}catch(e){if(e instanceof LensRequestError&&[401,403,404].includes(e.status)){setData(null);setDraft('');setImporting(false);}if(e instanceof LensRequestError&&e.status===409){try{setData(await lensRequest<AcceptanceCommentsResponse>(url,{cache:'no-store'}));}catch{setData(null);}}setError(e instanceof Error?e.message:'意见保存失败');}finally{setBusy(false);}}
  const writable=!readOnly&&Boolean(data?.capabilities.canDecide);
  return <section className="lens-opinions" aria-label="验收意见">
    {error&&<InlineNotice tone="error" title="意见状态">{error}</InlineNotice>}
    {!data&&!error&&<CeramicSkeleton variant="line" lines={3} label="正在加载意见…" />}
    {data&&<>
      {data.comments.length?<ul>{data.comments.map(c=><li key={c.id}>V{group.versions.find(v=>v.id===c.sourceDeliverableId)?.visibleVersion} · {c.content}</li>)}</ul>:<p>暂无验收意见</p>}
      {writable&&<>
        {Boolean(data.importPreview.source.originalText)&&!data.importPreview.imported&&<Button disabled={busy} onClick={()=>{setDraft(data.importPreview.candidates.join('\n'));setImporting(true);}}>预览历史验收意见拆条</Button>}
        {importing&&<><p>原验收意见：{data.importPreview.source.originalText}</p></>}
        <Field label={importing?'待确认的历史意见（每行一项）':'新增验收意见（每行一项）'}><textarea rows={4} value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)}/></Field>
        <ActionBar surface="footer" secondary={importing&&<Button disabled={busy} onClick={()=>{setImporting(false);setDraft('');}}>取消导入</Button>} primary={<Button variant="primary" disabled={!draft.trim()} loading={busy} onClick={()=>void save()}>{importing?'确认导入意见':'保存验收意见'}</Button>}/>
      </>}
    </>}
  </section>;
}
