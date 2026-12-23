'use client';
import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {Bot,ChevronDown,X} from 'lucide-react';
import {Button,ButtonLink,IconButton} from '../components/ui/Button';
import {dismissAiRequest,syncSamePathWorkspaceReturn,type AiRequestActivity} from '../../lib/client/aiRequestActivity';
import {AiDockFrame,useAiDockContent} from './AiDockMotion';

export function AiRequestDock({activity,activities,onSelect,onShowRuns}:{activity:AiRequestActivity;activities:readonly AiRequestActivity[];onSelect:(id:string)=>void;onShowRuns?:()=>void}){
 const [expanded,setExpanded]=useState(true),[now,setNow]=useState(Date.now);
 const {state:contentState,rendered:contentRendered,toggleProps,toggleRef,frameRef,contentRef,contentProps}=useAiDockContent(expanded);
 useEffect(()=>{if(activity.status!=='running')return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[activity.status,activity.id]);
 const status=activity.statusLabel??{running:'正在处理',succeeded:'已完成',failed:'未完成',stopped:'已停止等待'}[activity.status];
 return createPortal(<AiDockFrame frameRef={frameRef} expanded={expanded} contentState={contentState} status={activity.status}>
  <header className="ai-run-dock__header"><span className="ai-run-dock__mark" aria-hidden="true"><Bot size={18}/></span><button {...toggleProps} ref={toggleRef} type="button" className="ai-run-dock__identity" onClick={()=>setExpanded(!expanded)}><span>AI RUN</span><b>{activity.label}</b></button><span className="ai-run-dock__status">{status}</span><IconButton {...toggleProps} label={expanded?'收起 AI 运行浮窗':'展开 AI 运行浮窗'} size="small" tooltip={false} onClick={()=>setExpanded(!expanded)}><ChevronDown aria-hidden="true" size={17} className="ai-run-dock__chevron"/></IconButton></header>
  {contentRendered&&<div {...contentProps} ref={contentRef} className="ai-run-dock__content">
   {activities.length>1&&<nav className="ai-run-dock__runs" aria-label="当前 AI 请求">{activities.map((item,index)=><div className="ai-run-dock__run" key={item.id} data-current={String(item.id===activity.id)}><button type="button" className="ai-run-dock__run-select" onClick={()=>onSelect(item.id)}><span>{index+1}</span><b>{item.label}</b><small>{{running:'处理中',succeeded:'已完成',failed:'未完成',stopped:'已停止等待'}[item.status]}</small></button></div>)}</nav>}
   <div className="ai-run-dock__state"><p role="status">{activity.status==='running'?`正在处理 · 已用 ${Math.max(0,Math.floor((now-activity.startedAt)/1000))} 秒`:activity.message}</p>{activity.status!=='running'&&<IconButton label="关闭本次 AI 提示" size="small" tooltip={false} onClick={()=>dismissAiRequest(activity.id)}><X size={17}/></IconButton>}</div>
   {activity.errorMessage&&<p role="alert">{activity.errorMessage}</p>}
   <div className="ai-run-dock__actions"><ButtonLink href={activity.sourcePath} onClick={(event)=>syncSamePathWorkspaceReturn(event,activity.sourcePath)} variant="secondary" size="small">返回业务页面</ButtonLink>{activity.stop&&<Button disabled={activity.stopping} size="small" onClick={activity.stop}>{activity.stopping?'取消中…':activity.stopLabel??'停止等待'}</Button>}{onShowRuns&&<Button size="small" onClick={onShowRuns}>查看其他 AI 任务</Button>}</div>
  </div>}
 </AiDockFrame>,document.body);
}
