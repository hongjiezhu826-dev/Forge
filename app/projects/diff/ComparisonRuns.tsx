"use client";
import {useCallback,useContext,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {OverlayOpenContext} from '../../../lib/client/AccessibleOverlay';
import type {AcceptanceCommentsResponse,DeliverableGroup,DeliverableGroupsResponse} from '../../../lib/projects/diff/contracts';
import type {ComparisonDetail,ComparisonView} from '../../../lib/projects/diff/comparison-contracts';
import type {EvidenceBlock,Verdict} from '../../../lib/projects/diff/types';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {ActionBar} from '../../components/ui/ActionBar';
import {Disclosure} from '../../components/ui/Disclosure';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {lensRequest,LensRequestError,useLensWrite} from './lens-client';
import type {ComparisonSelection} from './LocalComparison';
const verdicts:Record<Verdict,string>={closed:'已闭环',partial:'部分闭环',no_matching_change:'未发现对应改动',insufficient:'证据不足'};
const states={queued:'等待执行',running:'正在核对',completed:'核对完成',failed:'核对失败',canceled:'已取消'};
export function OverrideForm({initialVerdict,busy,error,onSave,onCancel}:{initialVerdict:Verdict;busy:boolean;error:string;onSave:(verdict:Verdict,reason:string)=>Promise<void>;onCancel:()=>void}){
 const [verdict,setVerdict]=useState(initialVerdict),[reason,setReason]=useState('');
 return <><h3>人工确认结论</h3><Field label="人工结论"><ChoiceSelect aria-label="人工结论" value={verdict} disabled={busy} onValueChange={next=>setVerdict(next as Verdict)} options={Object.entries(verdicts).map(([key,label])=>({value:key,label}))} /></Field><Field label="改判理由"><textarea maxLength={500} rows={4} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></Field>{error&&<InlineNotice tone="error" title="保存状态">{error}</InlineNotice>}<ActionBar surface="footer" secondary={<Button disabled={busy} onClick={onCancel}>取消改判</Button>} primary={<Button variant="primary" disabled={!reason.trim()} loading={busy} onClick={()=>void onSave(verdict,reason.trim())}>保存人工结论</Button>}/></>;
}
export function ComparisonRuns({group,projectId,selection,readOnly,onAccessLost}:{group:DeliverableGroup;projectId?:string;selection?:ComparisonSelection;readOnly:boolean;onAccessLost?:()=>void}){
 const overlayOpen=useContext(OverlayOpenContext);
 const [freshGroup,setFreshGroup]=useState(group),[accessLost,setAccessLost]=useState(false),[refreshTick,setRefreshTick]=useState(0);
 const [comments,setComments]=useState<AcceptanceCommentsResponse|null>(null),[selectedComments,setSelectedComments]=useState<string[]>([]);
 const [runs,setRuns]=useState<ComparisonView[]>([]),[id,setId]=useState(''),[detail,setDetail]=useState<ComparisonDetail|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[overrideError,setOverrideError]=useState(''),[overrideId,setOverrideId]=useState(''),[evidence,setEvidence]=useState<EvidenceBlock|null>(null),[elapsed,setElapsed]=useState(0);
 const [refreshNotice,setRefreshNotice]=useState('');
 const returnFocus=useRef<HTMLButtonElement>(null),viewRef=useRef<HTMLDivElement>(null);
 const mounted=useRef(true),currentId=useRef(id);currentId.current=id; // eslint-disable-line react-hooks/refs -- asynchronous responses must not overwrite another selected run.
 const accessLostCallback=useRef(onAccessLost);
 useEffect(()=>{accessLostCallback.current=onAccessLost;},[onAccessLost]);
 const write=useLensWrite();
 const deny=useCallback((error:unknown)=>{
  if(!(error instanceof LensRequestError)||![401,403,404].includes(error.status))return false;
  currentId.current='';setId('');setDetail(null);setRuns([]);setComments(null);setSelectedComments([]);setEvidence(null);setOverrideId('');setAccessLost(true);accessLostCallback.current?.();return true;
 },[]);
 useEffect(()=>{mounted.current=overlayOpen;return()=>{mounted.current=false;};},[overlayOpen]);
 useEffect(()=>{if(!overlayOpen)return;const updated=(event:Event)=>{if((event as CustomEvent<{sourceId:string}>).detail?.sourceId===currentId.current)setRefreshTick(value=>value+1);};window.addEventListener('forge:project-ai-updated',updated);return()=>window.removeEventListener('forge:project-ai-updated',updated);},[overlayOpen]);
 const sourceId=selection?.baseline.id;
 useEffect(()=>{if(!sourceId||!overlayOpen)return;const c=new AbortController();void lensRequest<AcceptanceCommentsResponse>(`/api/project-hubs/acceptance-comments?deliverableId=${encodeURIComponent(sourceId)}`,{signal:c.signal,cache:'no-store'}).then(v=>{if(!c.signal.aborted)setComments(v);}).catch(e=>{if(!c.signal.aborted){deny(e);setError(e instanceof Error?e.message:'意见加载失败');}});return()=>c.abort();},[sourceId,deny,overlayOpen]);
 const historyUrl=`/api/project-hubs/deliverable-comparisons?groupId=${encodeURIComponent(group.id)}`;
 const attempt=detail?.run.attempt;
 useEffect(()=>{if(!overlayOpen)return;const c=new AbortController();void lensRequest<{runs:ComparisonView[]}>(historyUrl,{signal:c.signal,cache:'no-store'}).then(v=>{if(!c.signal.aborted){setRuns(items=>[...items.filter(r=>!v.runs.some(next=>next.id===r.id)),...v.runs]);if(!currentId.current){currentId.current=v.runs[0]?.id??'';setId(currentId.current);}}}).catch(e=>{if(!c.signal.aborted){deny(e);setError(e instanceof Error?e.message:'历史核对加载失败');}});return()=>c.abort();},[historyUrl,deny,overlayOpen]);
 const load=useCallback(async(runId:string,signal?:AbortSignal)=>{
  let value:ComparisonDetail;
  try{value=await lensRequest<ComparisonDetail>(`/api/project-hubs/deliverable-comparisons?id=${encodeURIComponent(runId)}`,{signal,cache:'no-store'});}catch(e){if(mounted.current&&!signal?.aborted&&currentId.current===runId)deny(e);throw e;}
  if(mounted.current&&!signal?.aborted&&currentId.current===runId){setDetail(value);setRuns(items=>items.map(run=>run.id===runId?value.run:run));}return value;
 },[deny]);
 useEffect(()=>{
  if(!id||!overlayOpen)return;const c=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;let failures=0;
  const poll=async()=>{try{const value=await load(id,c.signal);failures=0;if(!c.signal.aborted){setError('');if(['queued','running'].includes(value.run.status))timer=setTimeout(()=>void poll(),2000);}}catch(e){if(c.signal.aborted)return;const denied=e instanceof LensRequestError&&[401,403,404].includes(e.status);setError(e instanceof Error?e.message:'核对记录读取失败');if(!denied&&++failures<=5)timer=setTimeout(()=>void poll(),Math.min(30000,5000*failures));}};
  void poll();return()=>{c.abort();clearTimeout(timer);};
 },[id,attempt,refreshTick,load,overlayOpen]);
 const running=detail&&['queued','running'].includes(detail.run.status);
 useEffect(()=>{if(!running||!detail||!overlayOpen)return;const start=Date.parse(detail.run.createdAt);const tick=()=>setElapsed(Math.max(0,Math.floor((Date.now()-start)/1000)));tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);},[running,detail,overlayOpen]);
 const eligible=comments?.comments.filter(c=>{const v=group.versions.find(v=>v.id===c.sourceDeliverableId);return v&&selection&&v.visibleVersion<=selection.baseline.visibleVersion;})??[];
 const chosen=eligible.filter(c=>selectedComments.includes(c.id));
 const blocks=selection?.selectedBlocks??[];
 const chars=blocks.reduce((n,b)=>n+b.before.length+b.after.length,0)+chosen.reduce((n,c)=>n+c.content.length,0);
 const issue=!selection?'':!selection.result.blocks.length?'未检测到可核对差异，验收意见保持待确认。':(selection.result.blocks.every(b=>b.kind==='number-format')||(blocks.length>0&&blocks.every(b=>b.kind==='number-format')))?'本次只有数字格式变化，请人工确认。':selection.result.coverage.extraction==='unsupported'?'当前文件没有可提取的证据，请查看原件人工核对。':!chosen.length?(eligible.length?'请选择本批验收意见。':'请先在验收意见页记录基准版或更早版本的意见。'):!blocks.length?'请在上方勾选本批差异片段。':chosen.length>20||blocks.length>100||chars>40000?'本批超过20条意见、100处差异或40000字符限制，请减少选择后分批核对。':'';
 async function execute(runId:string){try{await lensRequest('/api/project-hubs/deliverable-comparisons/execute',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:runId})});if(mounted.current&&currentId.current===runId)await load(runId);}catch(e){if(mounted.current&&currentId.current===runId){deny(e);setError(e instanceof Error?e.message:'核对执行失败，可刷新记录查看状态。');}}}
 async function refreshInputs(){
  if(!projectId||!selection)throw new Error('请关闭透视镜后重新加载版本关系。');
  const [groups,opinions]=await Promise.all([lensRequest<DeliverableGroupsResponse>(`/api/project-hubs/deliverable-groups?projectId=${encodeURIComponent(projectId)}`),lensRequest<AcceptanceCommentsResponse>(`/api/project-hubs/acceptance-comments?deliverableId=${encodeURIComponent(selection.baseline.id)}`)]);
  const next=groups.groups.find(g=>g.id===group.id);
  if(!next||![selection.baseline.id,selection.target.id].every(id=>next.versions.some(v=>v.id===id)))throw new LensRequestError('原件访问权限或版本关系已变化，请重新选择。',403);
  setFreshGroup(next);setComments(opinions);setError('');setRefreshNotice('版本或意见已更新，已保留本地结果与选择，请复核后再次提交。');
 }
 async function create(){
  if(!selection||issue||busy||accessLost)return;setBusy(true);setError('');setRefreshNotice('');try{
   const value=await write<{run:ComparisonView}>('/api/project-hubs/deliverable-comparisons','POST',{groupId:group.id,baselineId:selection.baseline.id,targetId:selection.target.id,groupRevision:freshGroup.revision,commentRevisions:chosen.map(c=>({id:c.id,revision:c.revision})),blocks,coverage:{...selection.result.coverage,submittedBlockIds:blocks.map(b=>b.id)},baselineSha256:selection.result.baselineSha256,targetSha256:selection.result.targetSha256,parserVersion:selection.result.parserVersion,diffVersion:selection.result.diffVersion});
   if(!mounted.current)return;setRuns(items=>[value.run,...items.filter(r=>r.id!==value.run.id)]);setDetail(null);currentId.current=value.run.id;setId(value.run.id);void execute(value.run.id);
  }catch(e){if(mounted.current){deny(e);setError(e instanceof Error?e.message:'核对创建失败');if(e instanceof LensRequestError&&e.status===409)try{await refreshInputs();}catch(refreshError){deny(refreshError);setError(refreshError instanceof Error?refreshError.message:'版本信息刷新失败');}}}finally{if(mounted.current)setBusy(false);}
 }
 async function act(action:'cancel'|'retry'){
  if(!detail||busy)return;setBusy(true);setError('');const runId=detail.run.id;
  try{const value=await write<{run:ComparisonView}>('/api/project-hubs/deliverable-comparisons','PATCH',{id:runId,action,revision:detail.run.revision});await load(runId);if(action==='retry')void execute(value.run.id);}
  catch(e){deny(e);if(e instanceof LensRequestError&&e.status===409)await load(runId).catch(()=>{});setError(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}
 }
 const override=detail?.checks.find(c=>c.id===overrideId);
 const subviewOpen=Boolean(override||evidence);
 useLayoutEffect(()=>{
  if(subviewOpen)viewRef.current?.focus();
  else if(returnFocus.current){returnFocus.current.focus();returnFocus.current=null;}
 },[subviewOpen]);
 async function saveOverride(verdict:Verdict,reason:string){if(!detail||!override||busy)return;setBusy(true);setOverrideError('');try{await write('/api/project-hubs/acceptance-checks','PATCH',{id:override.id,revision:override.revision,verdict,reason});await load(detail.run.id);setOverrideId('');}catch(e){if(deny(e))setError(e instanceof Error?e.message:'访问已失效');if(e instanceof LensRequestError&&e.status===409)await load(detail.run.id).catch(()=>{});setOverrideError(e instanceof Error?e.message:'结论保存失败');}finally{setBusy(false);}}
 function versionLabel(id:string){const version=freshGroup.versions.find(v=>v.id===id);return version?`V${version.visibleVersion} · ${version.sourceName}`:'当前版本列表未包含该原件';}
 const savedBlocks=detail?.blocks??[];
 return <section className="lens-ai" aria-label="AI核对与人工结论">
  <div className="lens-ai-overview" hidden={subviewOpen}>
  <h3>AI核对与人工结论</h3>
  {selection&&!accessLost&&<>
   <div className="lens-check-items">{eligible.map(c=><label key={c.id}><input type="checkbox" disabled={readOnly||busy} checked={selectedComments.includes(c.id)} onChange={e=>setSelectedComments(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/><span>{c.content}</span></label>)}</div>
   <p className="lens-support">本批 {chosen.length}/20 条意见 · {blocks.length}/100 处差异 · {chars}/40000 字符</p>
   {issue&&<p>{issue}</p>}
   <Button variant="primary" disabled={readOnly||!comments?.capabilities.canDecide||!selection.target.canDecide||Boolean(issue)} loading={busy} onClick={()=>void create()}>让FORGE核对所选意见</Button>
  </>}
  {error&&<InlineNotice tone="error" title="核对状态">{error}</InlineNotice>}
  {refreshNotice&&<InlineNotice tone="info">{refreshNotice}</InlineNotice>}
  {runs.length>0&&<Field label="历史核对记录"><ChoiceSelect aria-label="历史核对记录" disabled={busy} value={id} onValueChange={next=>{setDetail(null);setId(next);setError('');}} options={runs.map(run=>({value:run.id,label:`${new Date(run.createdAt).toLocaleString('zh-CN')} · ${states[run.status]} · 第${run.attempt}次`}))} /></Field>}
  {!runs.length&&!selection&&<p>尚无核对记录。</p>}
  {detail&&<>
   <p>本次核对：{versionLabel(detail.run.baselineId)} → {versionLabel(detail.run.targetId)}</p>
   <p className="lens-support">已提交 {detail.run.coverage.submittedBlockIds.length}/{detail.run.coverage.totalBlocks} 处差异 · {{complete:'文本提取完整',partial:'部分内容已提取',unsupported:'内容未提取'}[detail.run.coverage.extraction]}{detail.run.coverage.omittedReasons.length?` · ${detail.run.coverage.omittedReasons.join('；')}`:''}</p>
   <div className="lens-controls"><span role="status">{states[detail.run.status]} · {detail.run.phase}{detail.run.progress!==null?` ${detail.run.progress}%`:""}{running?` · 已用${elapsed}秒`:''}</span>{!readOnly&&detail.capabilities.canCancel&&<Button variant="danger" disabled={busy} onClick={()=>void act('cancel')}>取消核对</Button>}{!readOnly&&detail.capabilities.canRetry&&<Button loading={busy} onClick={()=>void act('retry')}>重试未完成项</Button>}{!readOnly&&detail.capabilities.canExecute&&<Button disabled={busy} onClick={()=>void execute(detail.run.id)}>启动核对</Button>}<Button disabled={busy} onClick={()=>setRefreshTick(n=>n+1)}>刷新记录</Button></div>
   {detail.run.error&&<InlineNotice title="本次核对未完成">{detail.run.error}</InlineNotice>}
   {detail.checks.map(check=><article className="lens-ai-check" key={check.id}><p><b>{check.commentContent}</b></p><p>AI建议：{check.aiVerdict?verdicts[check.aiVerdict]:check.status==='failed'?'未完成':'等待核对'}{check.aiReason?` · ${check.aiReason}`:''}</p><p>人工结论：{check.finalVerdict?verdicts[check.finalVerdict]:'尚未确认'}</p>{check.error&&<p>{check.error}</p>}<div className="lens-controls">{check.evidence.map((e,index)=><Button key={`${e.blockId}:${index}`} className="lens-evidence-link" variant="quiet" onClick={event=>{const block=savedBlocks.find(b=>b.id===e.blockId);if(block){returnFocus.current=event.currentTarget;setEvidence(block);}else setError('本条证据片段暂不可用，请刷新记录。');}}>查看证据：{e.quote}</Button>)}{!readOnly&&detail.capabilities.canDecide&&<Button onClick={event=>{returnFocus.current=event.currentTarget;setOverrideError('');setOverrideId(check.id);}}>人工确认或改判</Button>}</div></article>)}
   {detail.events.length>0&&<Disclosure label="人工结论变更记录"><ul>{detail.events.map(event=><li key={event.id}>{new Date(event.createdAt).toLocaleString('zh-CN')} · {event.actorLabel} · {verdicts[event.verdict]} · {event.reason}</li>)}</ul></Disclosure>}
  </>}
  </div>
  {subviewOpen&&<div ref={viewRef} tabIndex={-1}>
   {override&&<OverrideForm key={override.id} initialVerdict={override.finalVerdict??override.aiVerdict??'insufficient'} busy={busy} error={overrideError} onSave={saveOverride} onCancel={()=>setOverrideId('')}/>}
   {evidence&&<><Button variant="quiet" onClick={()=>setEvidence(null)}>返回核对记录</Button><h3>核对时的证据片段</h3><p>{evidence.oldLocation} → {evidence.newLocation}</p>
     <div className="lens-diff-columns" data-changed={evidence.before !== evidence.after}>
       <section data-empty={!evidence.before || undefined}><h4>基准版</h4><pre>{evidence.before||'（无内容）'}</pre></section>
       <section data-empty={!evidence.after || undefined}><h4>目标版</h4><pre>{evidence.after||'（无内容）'}</pre></section>
     </div>
   </>}
  </div>}
 </section>;
}
