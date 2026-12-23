"use client";
import {useContext,useEffect,useRef,useState} from 'react';
import {m} from 'motion/react';
import {OverlayOpenContext} from '../../../lib/client/AccessibleOverlay';
import type {AcceptanceChecklistResponse} from '../../../lib/projects/diff/contracts';
import {FORGE_SPRINGS} from '../../design-system/motionPresets';
import {fetchForgeJson} from '../../ai/forgeApiClient';
import {Button} from '../../components/ui/Button';
import {Field} from '../../components/ui/Field';
import {InlineNotice} from '../../components/ui/InlineNotice';
import {Disclosure} from '../../components/ui/Disclosure';
import {useSiteMotion} from '../../components/ui/Motion';
import {CeramicSkeleton,ForgeParticleLayer,OdometerNumber,fireForgeSparksFromElement,useForgeParticles} from '../../components/ui/motion/primitives';
import {lensRequest,LensRequestError,useLensWrite} from './lens-client';

export function AcceptanceChecklistPanel({deliverableId,readOnly}:{deliverableId:string;readOnly:boolean}) {
  return <ChecklistBody key={deliverableId} deliverableId={deliverableId} readOnly={readOnly}/>;
}
function ChecklistBody({deliverableId,readOnly}:{deliverableId:string;readOnly:boolean}) {
  const overlayOpen=useContext(OverlayOpenContext),initialized=useRef(false);
  const {reducedMotion}=useSiteMotion();
  const {particles,burst}=useForgeParticles('emerald');
  const [data,setData]=useState<AcceptanceChecklistResponse|null>(null);
  const [draft,setDraft]=useState('');
  const [checked,setChecked]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const write=useLensWrite();
  useEffect(()=>{
    if(!overlayOpen||initialized.current)return;
    const controller=new AbortController();
    void fetchForgeJson<AcceptanceChecklistResponse & {error?:string}>(`/api/project-hubs/acceptance-checklists?deliverableId=${encodeURIComponent(deliverableId)}`,{cache:'no-store',signal:controller.signal}).then(({response,data:value})=>{
      if(controller.signal.aborted)return;
      if(!response.ok)throw new Error(value.error||'验收清单加载失败');
      initialized.current=true;setData(value);setDraft(value.candidates.join('\n'));setChecked(value.checklist?.items.filter(i=>i.checked).map(i=>i.id)??[]);
    }).catch((e:unknown)=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'验收清单加载失败');});
    return ()=>controller.abort();
  },[deliverableId,overlayOpen]);
  const writable=!readOnly&&Boolean(data?.capabilities.canDecide);
  async function save(){
    if(!data||busy||!writable)return;
    setBusy(true);setError('');
    try {
      const value=await write<AcceptanceChecklistResponse>('/api/project-hubs/acceptance-checklists',data.checklist?'PATCH':'POST',data.checklist?{deliverableId,revision:data.checklist.revision,checkedIds:checked}:{deliverableId,standard:data.standard,contents:draft.split('\n').map(s=>s.trim()).filter(Boolean)});
      setData(value);setChecked(value.checklist?.items.filter(i=>i.checked).map(i=>i.id)??[]);
    }catch(e){
      if(e instanceof LensRequestError&&e.status===409){
        try{setData(await lensRequest<AcceptanceChecklistResponse>(`/api/project-hubs/acceptance-checklists?deliverableId=${encodeURIComponent(deliverableId)}`,{cache:'no-store'}));}catch{setData(null);}
        setError('清单已变更，发生版本冲突。已刷新服务端记录并保留你的选择，请复核后再保存。');
      }else {if(e instanceof LensRequestError&&[401,403,404].includes(e.status))setData(null);setError(e instanceof Error?e.message:'清单保存失败');}
    }finally{setBusy(false);}
  }
  return <section className="lens-checklist" aria-label="本版验收清单">
    <h4>本版验收清单</h4>
    {error&&<InlineNotice title="清单状态">{error}</InlineNotice>}
    {!data&&!error&&<CeramicSkeleton variant="line" lines={3} label="正在加载验收清单…" />}
    {data?.checklist ? (() => {
      const total = data.checklist.items.length;
      const doneCount = data.checklist.items.filter(item => checked.includes(item.id)).length;
      const ratio = total > 0 ? doneCount / total : 0;
      const percent = Math.round(ratio * 100);
      return <>
        <p className="lens-support">依据：{data.checklist.standardSnapshot.text||'人工确认标准'}</p>
        {total > 0 && <div className="lens-checklist-meter forge-particles-anchor" aria-label="验收清单完成进度">
          <ForgeParticleLayer particles={particles} />
          <div className="lens-checklist-meter__head">
            <span>已核对 <OdometerNumber value={doneCount} /> / {total} 项</span>
            <strong><OdometerNumber value={percent} suffix="%" /></strong>
          </div>
          <div className="lens-checklist-meter__track" aria-hidden="true">
            <m.div
              className="lens-checklist-meter__fill"
              data-complete={percent === 100 || undefined}
              initial={false}
              animate={{ scaleX: ratio }}
              transition={reducedMotion ? { duration: 0 } : FORGE_SPRINGS.vivid}
            />
          </div>
        </div>}
        <div className="lens-check-items">{data.checklist.items.map(item => {
          const isChecked = checked.includes(item.id);
          return <label key={item.id} className="lens-check-item" data-checked={isChecked || undefined}>
            <input type="checkbox" disabled={!writable||busy} checked={isChecked} onChange={e => {
              const nextChecked = e.target.checked ? [...checked, item.id] : checked.filter(id => id !== item.id);
              setChecked(nextChecked);
              if (e.target.checked && nextChecked.length === total && total > 0) {
                burst({ tone: 'emerald', count: 10, spread: 44 });
                fireForgeSparksFromElement(e.currentTarget, { count: 14, palette: 'emerald' });
              }
            }}/>
            <span className="lens-check-item__text">{item.text}</span>
          </label>;
        })}</div>
        {writable&&<Button loading={busy} onClick={()=>void save()}>保存核对状态</Button>}
      </>;
    })() : data&&<>
      {writable ? <><p className="lens-support">依据：{data.standard.text||'任务尚未填写验收标准，可先编辑候选项。'}</p><Field label="验收候选项（每行一项）"><textarea rows={3} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy}/></Field><Button disabled={!draft.trim()} loading={busy} onClick={()=>void save()}>确认验收清单</Button></> : <p>尚未确认验收清单。</p>}
    </>}
    {Boolean(data?.acceptanceEvents.length)&&<Disclosure label="历次验收清单快照">{data!.acceptanceEvents.map(event=><article key={event.id}><p>{event.decidedBy} · {new Date(event.decidedAt).toLocaleString('zh-CN')} · {event.decision==='accepted'?'接收':'退回'}</p><ul>{event.checklist.items.map(item=><li key={item.id}>{item.checked?'已核对':'未核对'} · {item.text}</li>)}</ul></article>)}</Disclosure>}
  </section>;
}
