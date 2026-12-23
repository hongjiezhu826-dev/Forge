'use client';

import { DateInput } from "../../components/ui/DateInput";
import { ReadableText } from '../../components/ui/ReadableText';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, ArrowDownToLine, Check, ChevronRight, Clock3, MessageSquareText, RefreshCw, Search, Users } from 'lucide-react';
import { Pagination } from '../../components/ui/Pagination';
import { Button } from '../../components/ui/Button';
import { ChoiceSelect } from '../../components/ui/ChoiceSelect';
import { CardButton } from '../../components/ui/CardButton';
import { Drawer, DrawerSubView, OverlayBody, OverlayHeader } from '../../components/ui/Dialog';
import { fetchForgeJson } from '../../ai/forgeApiClient';
import { tenantFetch } from '../../../lib/client/tenantFetch';
import { OUTCOMES, REVIEWS, WORKFLOW_TYPES, workflowLabels, outcomeLabels, reviewLabels, deliveryLabels, type MonitorSnapshot, type MonitorRecord, type MonitorEmployeeGroup, type MonitorEmployeeRecords, type ReviewState } from '../../../features/hrBotMonitoring/contracts';
import './hr-bot.css';
const endpoint='/api/profile/hr-bot';
type Filters={q:string;employee:string;from:string;to:string;outcome:string;review:string;ticket:string;workflowType:string};
const blank:Filters={q:'',employee:'',from:'',to:'',outcome:'',review:'',ticket:'',workflowType:''};
function params(filters:Filters,page=1) {return new URLSearchParams({...filters,page:String(page)}).toString();}
async function readSnapshot(signal:AbortSignal,filters=blank,page=1) {
  const {response,data}=await fetchForgeJson<MonitorSnapshot&{error?:string}>(`${endpoint}?${params(filters,page)}`,{signal});
  if(!response.ok) throw new Error(data.error || '日志读取失败。');
  return data;
}
function when(value:string) {return new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});}
function elapsed(value:number|null){
  if(value===null)return '暂无';
  if(value<60)return value+' 秒';
  return value<3600?Number((value/60).toFixed(1))+' 分钟':Number((value/3600).toFixed(1))+' 小时';
}
function seconds(value:number) {return `${(value/1000).toFixed(1)} s`;}
function agentName(item:MonitorRecord) {return item.model.startsWith('人工 · ')?item.model.slice(5):'人工客服';}
function EmployeeGroupRow({group,filters,onOpen}:{group:MonitorEmployeeGroup;filters:Filters;onOpen:(item:MonitorRecord,identity:MonitorEmployeeGroup)=>void}) {
  const [expanded,setExpanded]=useState(false),[records,setRecords]=useState<MonitorEmployeeRecords|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const epoch=useRef(0),id=useId();
  useEffect(()=>()=>{epoch.current++;},[]);
  async function load(page=1) {
    const requestEpoch=++epoch.current;setLoading(true);setError('');
    try {
      const query=new URLSearchParams(params(filters,page));query.set('employeeKey',group.employeeKey);
      const {response,data:result}=await fetchForgeJson<MonitorEmployeeRecords&{error?:string}>(`${endpoint}?${query}`);
      if(!response.ok)throw new Error(result.error||'员工记录读取失败。');
      if(result.employeeKey!==group.employeeKey)throw new Error('员工记录不匹配，请重试。');
      if(epoch.current===requestEpoch)setRecords(result);
    }catch(e){if(epoch.current===requestEpoch)setError(e instanceof Error?e.message:'员工记录读取失败。');}
    finally{if(epoch.current===requestEpoch)setLoading(false);}
  }
  function toggle() {
    if(expanded){epoch.current++;setExpanded(false);setLoading(false);}
    else {setExpanded(true);void load();}
  }
  const name=group.employeeName||'姓名未匹配';
  const pages=Math.max(1,Math.ceil((records?.total||0)/(records?.pageSize||25)));
  return <section className="hr-monitor-employee">
    <CardButton className="hr-monitor-employee-toggle" type="button" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
      <span className="hr-monitor-employee-identity"><strong>{name}</strong><small>{group.department||'部门未匹配'}</small><small>{group.employeeKey}</small></span>
      <span className="hr-monitor-employee-time">最近 {when(group.lastOccurredAt)}</span>
      <span className="hr-monitor-employee-counts">{group.total} 条记录<small>异常 {group.exceptions} · 待处理 {group.pending}</small></span>
      <span className="hr-monitor-employee-action">{expanded?'收起':'展开'}<ChevronRight size={16} aria-hidden="true"/></span>
    </CardButton>
    {expanded&&<div id={id} className="hr-monitor-employee-body" aria-label={`${name}的记录`} aria-busy={loading}>
      {loading&&<p role="status">正在读取员工记录…</p>}
      {error&&<div><p role="alert" className="hr-monitor-error">{error}</p><Button type="button" onClick={()=>void load(records?.page||1)}>重新读取员工记录</Button></div>}
      {records&&!loading&&<><div className="hr-monitor-table-wrap"><table><thead><tr><th>时间 / 场景</th><th>问题与回答摘要</th><th>处理结果</th><th>耗时</th><th>复核</th></tr></thead><tbody>{records.items.map(item=><tr key={item.id}>
        <td><time dateTime={item.occurredAt}>{when(item.occurredAt)}</time><small>{item.chatType==='p2p'?'私聊':'群聊 @ 机器人'} · {workflowLabels[item.workflowType]}</small></td>
        <td className="hr-monitor-question"><Button variant="quiet" type="button" onClick={()=>onOpen(item,group)}>{item.question}</Button><p>{item.messageRole==='agent'?`${agentName(item)}：`:''}{item.answer||(item.handoffTicketId?'暂无转发内容':'未生成答复')}</p>{item.handoffTicketId&&<small>{item.handoffTicketId}</small>}</td>
        <td><span className={`hr-monitor-badge result-${item.outcome}`}>{outcomeLabels[item.outcome]}</span><small>{deliveryLabels[item.delivery]}</small></td>
        <td className="hr-monitor-duration">{seconds(item.durationMs)}</td><td><span className={`hr-monitor-review review-${item.reviewState}`}><i/>{reviewLabels[item.reviewState]}</span></td>
      </tr>)}</tbody></table></div>
      {!records.items.length&&<p>该员工当前没有符合筛选条件的记录。</p>}
      <div className="hr-monitor-group-pagination"><Pagination label={`${name}记录分页`} strings={{previous:`${name}记录上一页`,next:`${name}记录下一页`}} summary={`共 ${records.total} 条记录 · 每页 ${records.pageSize} 条`} page={records.page} pageCount={pages} disabled={loading} onPageChange={load}/></div></>}
    </div>}
  </section>;
}
export function HrBotMonitorPreview({ onClose, actions }: { onClose: () => void; actions?: ReactNode }) {
  const [snapshot,setSnapshot]=useState<MonitorSnapshot|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    readSnapshot(controller.signal).then(data=>{
      if(!controller.signal.aborted) setSnapshot(data);
    }).catch((reason:unknown)=>{
      if(!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '日志读取失败。');
    });
    return ()=>controller.abort();
  },[]);
  if(!snapshot) return <>
    <OverlayHeader title="HR 问答日志" deepLinkHref="/profile/hr-bot" onClose={onClose} actions={actions} />
    <OverlayBody>{error ? <p role="alert">日志预览失败：{error}</p> : <p role="status">正在读取问答日志…</p>}</OverlayBody>
  </>;
  return <HrBotMonitor initialData={snapshot} readOnly onClosePreview={onClose} previewActions={actions} />;
}

export function HrBotMonitor({ initialData, readOnly = false, onClosePreview, previewActions }: {
  initialData: MonitorSnapshot;
  readOnly?: boolean;
  onClosePreview?: () => void;
  previewActions?: ReactNode;
}) {
  const [generation,setGeneration]=useState(0);
  const [data,setData]=useState(initialData),[filters,setFilters]=useState(blank),[applied,setApplied]=useState(blank);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[exporting,setExporting]=useState(false);
  const [selected,setSelected]=useState<MonitorRecord|null>(null),[review,setReview]=useState<ReviewState>('unreviewed'),[note,setNote]=useState('');
  const [selectedIdentity,setSelectedIdentity]=useState<Pick<MonitorEmployeeGroup,'employeeKey'|'employeeName'|'department'>|null>(null);
  const [saving,setSaving]=useState(false),[loadingDetail,setLoadingDetail]=useState(false),[detailError,setDetailError]=useState('');
  const abort=useRef<AbortController|null>(null), detailRef=useRef<string|null>(null), detailEpoch=useRef(0);
  const detailTrigger=useRef<HTMLElement|null>(null);
  const drafts=useRef(new Map<string,{review:ReviewState;note:string}>());
  useEffect(()=>()=>{abort.current?.abort();detailEpoch.current++;},[]);
  useEffect(()=>{
    if(onClosePreview && !selected && detailTrigger.current){
      detailTrigger.current.focus({preventScroll:true});
      detailTrigger.current=null;
    }
  },[onClosePreview,selected]);
  async function load(next:Filters,page=1) {
    abort.current?.abort(); const controller=new AbortController(); abort.current=controller;
    setBusy(true);setError('');
    try {const result=await readSnapshot(controller.signal,next,page);
      if(!controller.signal.aborted) {setData(result);setGeneration(value=>value+1);setApplied({...next});}
    } catch(e) {if(!controller.signal.aborted) setError(e instanceof Error?e.message:'日志读取失败。');}
    finally {if(!controller.signal.aborted) setBusy(false);}
  }
  function open(item:MonitorRecord,identity:MonitorEmployeeGroup) {
    if(onClosePreview && document.activeElement instanceof HTMLElement) detailTrigger.current=document.activeElement;
    const draft=drafts.current.get(item.id);detailEpoch.current++;detailRef.current=item.id;setLoadingDetail(false);setSelected(item);setSelectedIdentity(identity);setReview(draft?.review||item.reviewState);setNote(draft?.note??item.reviewNote);setDetailError('');setNotice('');
  }
  function close() {if(saving)return;if(selected)drafts.current.set(selected.id,{review,note});detailEpoch.current++;detailRef.current=null;setLoadingDetail(false);setSelected(null);}
  async function latest() {
    if(!selected||loadingDetail||saving)return;
    const epoch=++detailEpoch.current;
    setLoadingDetail(true);setDetailError('');setNotice('');
    try {
      const {response,data:result}=await fetchForgeJson<{record:MonitorRecord;error?:string}>(`${endpoint}?id=${encodeURIComponent(selected.id)}`);
      if(!response.ok)throw new Error(result.error||'读取失败。');
      if(detailEpoch.current===epoch){setSelected(result.record);setNotice('已读取最新复核，保留了你的备注输入。核对后可重新保存。');}
    }catch(e){if(detailEpoch.current===epoch)setDetailError(e instanceof Error?e.message:'读取失败。');}
    finally{if(detailEpoch.current===epoch)setLoadingDetail(false);}
  }
  async function save(e:FormEvent) {
    e.preventDefault();if(!selected || saving || loadingDetail)return; const id=selected.id;
    setSaving(true);setDetailError('');
    try {const {response,data:result}=await fetchForgeJson<{record:MonitorRecord;error?:string}>(endpoint,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id,reviewState:review,reviewNote:note,expectedVersion:selected.version})});
      if(!response.ok) throw new Error((result.error || '复核未能保存。')+(response.status===409?' 当前输入已保留，请读取最新复核后核对。':''));
      drafts.current.delete(id);
      if(detailRef.current===id){setSelected(result.record);setNotice('复核已保存。');}
      await load(applied,data.page);
    } catch(e) {setDetailError(e instanceof Error?e.message:'复核未能保存。');} finally {setSaving(false);}
  }
  async function exportCsv() {
    setExporting(true);setError('');
    try {const response=await tenantFetch(`${endpoint}?${params(applied)}&export=csv`,{cache:'no-store'});
      if(!response.ok){const body=await response.json().catch(()=>({})) as {error?:string};throw new Error(response.status===413?'筛选结果超过 5,000 条，请缩小日期范围后导出。':body.error || '导出失败。');}
      const url=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=url;a.download='HR问答日志.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(e){setError(e instanceof Error?e.message:'导出失败。');}finally{setExporting(false);}
  }
  const m=data.metrics,maxTrend=Math.max(1,...data.trend.map(d=>d.total)), pages=Math.max(1,Math.ceil(data.totalEmployees/data.pageSize));
  const detailIdentity=selectedIdentity?.employeeKey===selected?.employeeKey?selectedIdentity:selected;
  const directory = <div className="hr-monitor">
    <section className="hr-monitor-intro"><div className={`hr-monitor-connection ${data.connection.lastReceivedAt?'has-data':''}`}><i/>{data.connection.lastReceivedAt?'已接收日志':data.connection.configured?'等待首条日志':'等待机器人接入'}{data.connection.lastReceivedAt&&<small>最近接收 {when(data.connection.lastReceivedAt)}</small>}</div></section>
    <div className="hr-monitor-metrics">
      {[{label:'使用记录',value:m.total,icon:MessageSquareText},{label:'使用员工',value:m.employees,icon:Users},{label:'回复送达',value:m.delivered,icon:Check},{label:'异常记录',value:m.exceptions,icon:Activity},{label:'待处理',value:m.pending,icon:Clock3}].map(({label,value,icon:Icon})=><div className="hr-monitor-metric" key={label}><span>{label}<Icon size={17} aria-hidden="true"/></span><strong>{value.toLocaleString()}</strong></div>)}
    </div>
    {data.trend.length>1&&<section className="hr-monitor-trend" aria-label="每日使用记录"><div><strong>使用趋势</strong></div><div className="hr-monitor-bars">{data.trend.map(day=><div key={day.date} title={`${day.date}：${day.total} 条，异常 ${day.exceptions} 条`}><span>{day.total}</span><i style={{height:Math.max(5,day.total/maxTrend*50)}}/><small>{day.date.slice(5)}</small></div>)}</div></section>}
    {!!data.topics?.length&&<details className="hr-monitor-breakdown">
      <summary>高频问题和知识缺口</summary>
      <p>{applied.from||'最早记录'} 至 {applied.to||'最近记录'} · 按当前筛选统计。同一员工私聊后 5 分钟内的下一条消息发起人工服务，计为转人工。待补知识由复核人标记。</p>
      <div className="hr-monitor-table-wrap"><table aria-label="咨询类型统计">
        <thead><tr>{['问题类型','咨询量','转人工','未答','系统失败','人工处理中','待补知识'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{data.topics.map(row=><tr key={row.label}>
          <th scope="row">{row.label}</th><td data-label="咨询量">{row.questions}</td>
          <td data-label="转人工">{row.transfers} · {Number((100*row.transfers/row.questions).toFixed(1))}%</td>
          <td data-label="未答">{row.unanswered}</td><td data-label="系统失败">{row.failures}</td><td data-label="人工处理中">{row.open}</td><td data-label="待补知识">{row.gaps}</td>
        </tr>)}</tbody>
      </table></div>
    </details>}
    {data.quality&&data.quality.received>0&&<details className="hr-monitor-breakdown">
      <summary>人工服务质量</summary>
      <p>{applied.from||'最早记录'} 至 {applied.to||'最近记录'} · 统计筛选命中的工单全程。重复询问按同单内重复的相同问题计算，超时和普通关闭不计入办结。</p>
      <dl className="hr-monitor-life">
        {[['受理工单',data.quality.received],['业务办结',data.quality.completed],['员工确认',data.quality.confirmed],
          ['确认已解决',data.quality.resolved],['还需帮助',data.quality.confirmed-data.quality.resolved],
          ['重复询问',data.quality.repeatQuestions],['平均办理用时',elapsed(data.quality.handlingSeconds)],
          ['办结至确认',elapsed(data.quality.confirmationSeconds)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </details>}
    <section className="hr-monitor-records">
      <header><div><h2>员工问答记录 <span>{data.totalEmployees} 人</span></h2></div><div className="hr-monitor-actions"><Button type="button" disabled={busy} onClick={()=>void load(applied,data.page)}><RefreshCw size={15}/>{busy?'刷新中':'刷新'}</Button><Button type="button" disabled={exporting||!data.total||busy} onClick={()=>void exportCsv()}><ArrowDownToLine size={15}/>{exporting?'正在导出':'导出筛选结果'}</Button></div></header>
      <form className="hr-monitor-filters" onSubmit={e=>{e.preventDefault();void load(filters);}}>
        <label className="hr-monitor-search"><span>搜索问答</span><div><Search size={16}/><input value={filters.q} maxLength={200} onChange={e=>setFilters({...filters,q:e.target.value})} placeholder="搜索问题或回答中的关键词"/></div></label>
        <label><span>员工 / 部门</span><input value={filters.employee} maxLength={128} onChange={e=>setFilters({...filters,employee:e.target.value})} placeholder="姓名、部门或飞书标识"/></label>
        <label><span>开始日期</span><DateInput type="date" value={filters.from} onValueChange={dateValue => setFilters({...filters,from:dateValue})}/></label>
        <label><span>结束日期</span><DateInput type="date" value={filters.to} onValueChange={dateValue => setFilters({...filters,to:dateValue})}/></label>
        <label><span>业务类型</span><ChoiceSelect compact aria-label="业务类型" placeholder="全部类型" value={filters.workflowType} onValueChange={next=>setFilters({...filters,workflowType:next})} options={[{value:'',label:'全部类型'},...WORKFLOW_TYPES.map(type=>({value:type,label:workflowLabels[type]}))]} /></label>
        <label><span>处理结果</span><ChoiceSelect compact aria-label="处理结果" placeholder="全部结果" value={filters.outcome} onValueChange={next=>setFilters({...filters,outcome:next})} options={[{value:'',label:'全部结果'},...OUTCOMES.map(o=>({value:o,label:outcomeLabels[o]}))]} /></label>
        <label><span>复核状态</span><ChoiceSelect compact aria-label="复核状态" placeholder="全部状态" value={filters.review} onValueChange={next=>setFilters({...filters,review:next})} options={[{value:'',label:'全部状态'},...REVIEWS.map(r=>({value:r,label:reviewLabels[r]}))]} /></label>
        <label><span>人工工单</span><input value={filters.ticket} maxLength={64} onChange={e=>setFilters({...filters,ticket:e.target.value})} placeholder="HR-工单号"/></label>
        <div className="hr-monitor-filter-actions"><Button variant="primary" className="hr-monitor-primary" type="submit" disabled={busy}>筛选</Button><Button type="button" onClick={()=>{setFilters({...blank});void load(blank);}}>重置</Button></div>
      </form>
      {error&&<p role="alert" className="hr-monitor-error">{error}</p>}
      <div className="hr-monitor-employee-groups" aria-busy={busy}>{data.employeeGroups.map(group=><EmployeeGroupRow key={`${generation}:${group.employeeKey}`} group={group} filters={applied} onOpen={open}/>)}</div>
      {!data.employeeGroups.length&&<div className="hr-monitor-empty"><MessageSquareText size={30}/><h3>{data.connection.lastReceivedAt?'没有符合筛选条件的记录':'暂时没有问答记录'}</h3></div>}
      <footer><Pagination label="员工记录分页" summary={`共 ${data.totalEmployees} 位员工 · ${data.total} 条记录 · 每页 ${data.pageSize} 人`} page={data.page} pageCount={pages} disabled={busy} onPageChange={next=>load(applied,next)}/></footer>
    </section>
  </div>;
  const employeeName = detailIdentity?.employeeName || '姓名未匹配';
  const detailTitle = detailIdentity?.department ? <>{employeeName} <small>{detailIdentity.department}</small></> : employeeName;
  const detailDescription = selected && [when(selected.occurredAt), selected.chatType==='p2p'?'私聊':'群聊', seconds(selected.durationMs)].join(' · ');
  const detail = selected && <div className="hr-monitor-detail-body editorial-prose">
        <div className="hr-monitor-detail-tags"><span className={`hr-monitor-badge result-${selected.outcome}`}>{outcomeLabels[selected.outcome]}</span><span>{deliveryLabels[selected.delivery]}</span><span>{selected.model||'未调用模型'}</span></div>
        {selected.serviceTimes&&<dl className="hr-monitor-life">
          <div><dt>机器人受理</dt><dd>{selected.serviceTimes.received?when(selected.serviceTimes.received):'未记录'}</dd></div>
          <div><dt>业务办结</dt><dd>{selected.serviceTimes.completed?when(selected.serviceTimes.completed):'未标记'}</dd></div>
          <div><dt>员工确认</dt><dd>{selected.serviceTimes.confirmed?when(selected.serviceTimes.confirmed):'未确认'}</dd></div>
        </dl>}
        {selected.handoffTicketId&&<div className="hr-monitor-handoff"><div><strong>{selected.handoffTicketId}</strong><small>当时状态：{selected.handoffState==='closed'?'已结束':'处理中'}</small></div><Button onClick={()=>{const next={...blank,ticket:selected.handoffTicketId!};close();setFilters(next);void load(next);}}>查看工单记录</Button></div>}
        <section className="hr-monitor-bubble question"><h3>{selected.messageRole==='agent'?'人工服务操作':selected.messageRole==='system'?'系统通知':'员工提问'}</h3><ReadableText text={selected.question} /></section><section className="hr-monitor-bubble answer"><h3>{selected.messageRole==='agent'?`${agentName(selected)}的处理记录`:selected.messageRole==='system'?'发送给员工的提醒':selected.handoffTicketId?'机器人中继反馈':'机器人回答'}</h3>{selected.answer ? <ReadableText text={selected.answer} /> : <p>没有生成可展示的答复。</p>}</section>
        {selected.truncated&&<p className="hr-monitor-error">此条内容超出采集长度上限，保存的正文已截断。</p>}
        {selected.policyEvidence&&<section className="hr-monitor-bubble">
          <h3>答复中可核对的原文</h3>
          {selected.policyEvidence.matches.length===0?<p>没有逐字匹配的原文。</p>:selected.policyEvidence.matches.map(item=>
            <div key={item.title+item.excerpt}><strong>{item.title}</strong><p>{item.excerpt}</p></div>)}
          <details><summary>检索重点</summary>
            {selected.policyEvidence.focus.length===0?<p>未记录重点片段。</p>:selected.policyEvidence.focus.map(item=>
              <div key={item.title+item.excerpt}><strong>{item.title}</strong><p>{item.excerpt}</p></div>)}
          </details>
        </section>}
        {selected.sourceTitles.length>0&&<details className="hr-monitor-sources"><summary>输入制度范围</summary>{selected.sourceTitles.map(s=><span key={s}>{s}</span>)}</details>}
        {readOnly ? <section className="hr-monitor-review-form"><h3>人工复核</h3><p>{reviewLabels[selected.reviewState]}</p>{selected.reviewNote && <ReadableText text={selected.reviewNote} />}</section> : <form className="hr-monitor-review-form" onSubmit={e=>void save(e)}><h3>人工复核</h3><label>复核状态<ChoiceSelect aria-label="复核状态" value={review} onValueChange={next=>setReview(next as ReviewState)} options={REVIEWS.map(r=>({value:r,label:reviewLabels[r]}))} /></label><label>处理备注<textarea rows={4} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} placeholder="记录需要核对的内容、处理结论或知识补充建议"/></label>
        {detailError&&<><p role="alert" className="hr-monitor-error">{detailError}</p><Button disabled={loadingDetail||saving} onClick={()=>void latest()}>读取最新复核，保留输入</Button></>}{notice&&<p role="status" className="hr-monitor-success">{notice}</p>}
        <div><small>{loadingDetail?'正在读取最新复核…':selected.reviewedAt?`${selected.reviewedBy} · ${when(selected.reviewedAt)}`:'尚未复核'}</small><Button loading={saving} disabled={loadingDetail} type="submit" variant="primary">{saving?'保存中…':'保存复核'}</Button></div></form>}
      </div>;
  if(onClosePreview) return <>
    <OverlayHeader hidden={Boolean(selected)} title="HR 问答日志" deepLinkHref="/profile/hr-bot" onClose={onClosePreview} actions={previewActions} />
    <OverlayBody hidden={Boolean(selected)}>{directory}</OverlayBody>
    {selected && <DrawerSubView title={detailTitle} description={detailDescription} className="hr-monitor-detail-view"
      onBack={close} onClose={onClosePreview}>{detail}</DrawerSubView>}
  </>;
  return <>
    {directory}
    <Drawer open={Boolean(selected)} onClose={close} ariaLabel="问答详情" className="hr-monitor-drawer" closeOnBackdrop={false} closeOnEscape={!saving}>
      <OverlayHeader title={detailTitle} description={detailDescription} onClose={close} closeLabel="关闭详情" closeDisabled={saving}/>
      <OverlayBody>{detail}</OverlayBody>
    </Drawer>
  </>;
}
