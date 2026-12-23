"use client";
import {useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {OverlayOpenContext} from '../../../lib/client/AccessibleOverlay';
import type {DeliverableGroup,LensVersion} from '../../../lib/projects/diff/contracts';
import type {DiffResult,EvidenceBlock} from '../../../lib/projects/diff/types';
import {compareFiles} from '../../../lib/projects/diff/client';
import {tenantFetch as fetch} from '../../../lib/client/tenantFetch';
import {Button} from '../../components/ui/Button';
import {ChoiceSelect} from '../../components/ui/ChoiceSelect';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
export type ComparisonSelection={baseline:LensVersion;target:LensVersion;result:DiffResult;selectedBlocks:EvidenceBlock[]};
type Props={group:DeliverableGroup;readOnly:boolean;children?:(selection:ComparisonSelection,onAccessLost:()=>void)=>ReactNode};
export function LocalComparison(props:Props){return <ComparisonBody key={`${props.group.id}:${props.group.revision}`} {...props}/>;}
function ComparisonBody({group,readOnly,children}:Props){
  const overlayOpen=useContext(OverlayOpenContext);
  const [baselineId,setBaseline]=useState(group.versions.at(-2)?.id??'');
  const [targetId,setTarget]=useState(group.versions.at(-1)?.id??'');
  const [result,setResult]=useState<DiffResult|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [limit,setLimit]=useState(30);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [elapsed,setElapsed]=useState(0);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[overlayOpen]);
  useEffect(()=>{if(!busy||!overlayOpen)return;const start=Date.now();const timer=setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),1000);return()=>clearInterval(timer);},[busy,overlayOpen]);
  const baseline=group.versions.find(v=>v.id===baselineId),target=group.versions.find(v=>v.id===targetId);
  const valid=Boolean(baseline&&target&&baseline.visibleVersion<target.visibleVersion);
  function invalidate(){controller.current?.abort();controller.current=null;setBusy(false);setResult(null);setSelected([]);setError('');setStatus('');setLimit(30);}
  async function run(){
    if(busy||!valid||!baseline||!target)return;
    invalidate();const current=new AbortController();controller.current=current;setBusy(true);setElapsed(0);setStatus('正在下载两版原件');
    try{
      const files=await Promise.all([baseline,target].map(async(version)=>{
        const response=await fetch(`/api/project-hubs/deliverables?id=${encodeURIComponent(version.id)}`,{cache:'no-store',credentials:'same-origin',signal:current.signal});
        if(!response.ok)throw new Error(response.status===403||response.status===404?'原件访问权限已变化，请关闭后刷新交付列表。':'原件下载失败，请重试。');
        if(Number(response.headers.get('content-length'))>20*1024*1024)throw new Error('文件超过20MB对比限制。');
        const buffer=await response.arrayBuffer();if(buffer.byteLength>20*1024*1024)throw new Error('文件超过20MB对比限制。');
        return {name:version.sourceName,buffer};
      }));
      if(current.signal.aborted)return;
      const next=await compareFiles(files[0],files[1],{signal:current.signal,onProgress:p=>{if(!current.signal.aborted)setStatus(`${p.stage} · ${p.completed}/${p.total}`);}});
      if(current.signal.aborted||controller.current!==current)return;
      setResult(next);setStatus('本地对比完成');
    }catch(e){if(!current.signal.aborted)setError(e instanceof Error?e.message:'文件对比失败。');}
    finally{if(controller.current===current){controller.current=null;setBusy(false);}}
  }
  function cancel(){controller.current?.abort();controller.current=null;setBusy(false);setStatus('已取消对比，可以重新开始。');}
  const selectedBlocks=result?.blocks.filter(block=>block.before!==block.after&&selected.includes(block.id))??[];
  if(group.versions.length<2)return <section className="lens-local" aria-label="版本对比"><p className="lens-support">{group.versions.length===1?'当前仅 1 个版本，提交新版本后可对比。':'当前没有交付版本，提交文件后可在这里对比。'}</p>{group.versions[0]&&<p>当前版本：V{group.versions[0].visibleVersion} · {group.versions[0].sourceName}</p>}</section>;
  return <section className="lens-local" aria-label="版本对比">
    <div className="lens-version-selectors">
      <Field label="基准版本"><ChoiceSelect aria-label="基准版本" placeholder="选择基准版" value={baselineId} onValueChange={next=>{invalidate();setBaseline(next);}} options={[{value:'',label:'选择基准版'},...group.versions.map(v=>({value:v.id,label:`V${v.visibleVersion} · ${v.sourceName}`}))]} /></Field>
      <Field label="目标版本"><ChoiceSelect aria-label="目标版本" placeholder="选择目标版" value={targetId} onValueChange={next=>{invalidate();setTarget(next);}} options={[{value:'',label:'选择目标版'},...group.versions.map(v=>({value:v.id,label:`V${v.visibleVersion} · ${v.sourceName}`}))]} /></Field>
    </div>
    <div className="lens-controls"><Button disabled={!valid||busy} onClick={()=>void run()}>开始本地对比</Button>{busy&&<Button onClick={cancel}>取消对比</Button>}<span role="status">{status}{busy?` · ${elapsed}秒`:''}</span></div>
    {!valid&&<p className="lens-support">目标版本须晚于基准版本。</p>}
    {error&&<InlineNotice title="对比未完成">{error}</InlineNotice>}
    {result&&<>
      <p className="lens-support">共 {result.blocks.length} 处差异，已选 {selected.length} 处。</p>
      {result.coverage.extraction!=='complete'&&<InlineNotice title={result.coverage.extraction==='unsupported'?'无法提取可比较内容':'部分内容未覆盖'}>{result.coverage.omittedReasons.join('；')||'请结合原件人工检查。'}</InlineNotice>}
      {!result.blocks.length&&<p>未检测到文本、公式或数字格式差异。</p>}
      {result.blocks.length>0&&<div className="lens-diff-list">{result.blocks.slice(0,limit).map((block,index)=><article className="lens-diff-block" id={`lens-${block.id}`} key={block.id} tabIndex={-1}>
        <header><label><input type="checkbox" checked={selected.includes(block.id)} disabled={readOnly||block.before===block.after} onChange={e=>setSelected(ids=>e.target.checked?[...ids,block.id]:ids.filter(id=>id!==block.id))}/><span>差异 {index+1} · {{text:'文本','cell-value':'单元格值','cell-formula':'公式','number-format':'数字格式'}[block.kind]}</span></label><span>{block.before===block.after?'位置变化 · 人工检查':!block.before?'新增':!block.after?'删除':'修改'}</span></header>
        <div className="lens-diff-columns" data-changed={block.before !== block.after}>
          <section data-empty={!block.before || undefined}><h4>基准 · {block.oldLocation||'无'}</h4><pre>{block.before||'（无内容）'}</pre></section>
          <section data-empty={!block.after || undefined}><h4>目标 · {block.newLocation||'无'}</h4><pre>{block.after||'（无内容）'}</pre></section>
        </div>
      </article>)}</div>}
      {limit<result.blocks.length&&<Button onClick={()=>setLimit(n=>n+30)}>再显示30处（已显示{Math.min(limit,result.blocks.length)}/{result.blocks.length}）</Button>}
      {/* eslint-disable-next-line react-hooks/refs -- The render prop passes an access-loss event callback to the child; it does not invoke it during render. */}
      {baseline&&target&&children?.({baseline,target,result,selectedBlocks},()=>{invalidate();setError('原件访问状态已变化，请重新加载后对比。');})}
    </>}
  </section>;
}
