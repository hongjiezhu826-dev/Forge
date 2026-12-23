import {encodeAiRunRef} from '../../features/ai/runTypes';
import {tenantStorageKey} from './tenantStorage';

export type AiRequestActivity={id:string;scope:string;label:string;sourcePath:string;startedAt:number;status:'running'|'succeeded'|'failed'|'stopped';message:string;stop?:()=>void;stopLabel?:string;stopping?:boolean;statusLabel?:string;errorMessage?:string;onDismiss?:()=>void};
export const AI_RUN_REGISTER_EVENT='forge:ai-run-register';
const listeners=new Set<()=>void>();
const empty:readonly AiRequestActivity[]=[];
let activities:readonly AiRequestActivity[]=empty;
export const subscribeAiRequests=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
export const getAiRequests=()=>activities;
export const getServerAiRequests=()=>empty;
function publish(next:readonly AiRequestActivity[]){activities=next;listeners.forEach(listener=>listener());}
export function dismissAiRequest(id:string){activities.find(item=>item.id===id)?.onDismiss?.();publish(activities.filter(item=>item.id!==id));}
export function upsertAiRequest(activity:AiRequestActivity){publish(activities.some(item=>item.id===activity.id)?activities.map(item=>item.id===activity.id?activity:item):[...activities,activity]);}

// Only AI commands belong here. Polling, editing and file downloads never open the dock.
export function aiRequestLabel(path:string,method:string,body:unknown):string|null {
 const value=typeof body==='string'?(()=>{try{return JSON.parse(body) as Record<string,unknown>;}catch{return {};}})():{};
 if(method==='PATCH'){
  if(path==='/api/project-hubs/deliverables'&&value.action==='review')return '交付物检查';
  if(value.action==='retry'&&path==='/api/project-hubs/stakeholder-strategies')return '干系人沟通策略';
  if(value.action==='retry'&&path==='/api/project-hubs/deliverable-comparisons')return '交付物版本核对';
  return null;
 }
 if(method!=='POST')return null;
 if(path==='/api/personal-assessment')return ['followup','question'].includes(String(value.action))?'测评访谈提问':null;
 if(path==='/api/ceiling-assessment'){
  if(value.action==='lock_scenario')return '生成前提反转题';
  if(value.action==='followup')return '潜能上限补充追问';
  return null;
 }
 if(path==='/api/project-hubs/stakeholder-assist')return value.action==='interview'?'访谈辅助':value.action==='rehearsal'?'角色演练':value.action==='summary'?'演练小结':null;
 const labels:Record<string,string>={
  '/api/forge-context-qa':'结果追问','/api/knowledge/candidates':'知识提取',
  '/api/forge-specialist':'专家分析','/api/forge-ai':'工作台分析','/api/forge-thinker':'快速分析',
  '/api/forge-rookie':'新人教练','/api/qualification/generate':'任职资格分析',
  '/api/project-hubs/forge':'项目助手','/api/project-hubs/stakeholder-strategies':'干系人沟通策略',
  '/api/project-hubs/deliverable-comparisons':'交付物版本核对',
 };
 if(path==='/api/recruitment-os')return ['analyze','extract_document'].includes(String(value.action))?'招聘分析':null;
 return labels[path]??null;
}
function centralKey(payload:unknown):string|null {
 if(!payload||typeof payload!=='object')return null;
 const record=payload as Record<string,unknown>;
 const run=record.run&&typeof record.run==='object'?record.run as Record<string,unknown>:record;
 if(typeof run.runKey==='string'&&run.runKey.startsWith('ar1.'))return run.runKey;
 const ref=run.centralRunRef as {id?:unknown;store?:unknown}|undefined;
 if(ref&&typeof ref.id==='string'&&(ref.store==='generic'||ref.store==='recruitment'))return encodeAiRunRef({id:ref.id,store:ref.store});
 return null;
}
const POPSTATE_WORKSPACE_PATHS=new Set([
 '/recruitment','/probation','/qualification','/talent-map','/operations','/admin/employees',
]);
export function syncSamePathWorkspaceReturn(event:{defaultPrevented:boolean;button:number;metaKey:boolean;ctrlKey:boolean;shiftKey:boolean;altKey:boolean;preventDefault:()=>void},href:string){
 if(typeof window==='undefined'||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 const target=URL.parse(href,window.location.origin);
 if(!target||target.origin!==window.location.origin)return;
 const normalizedTarget=target.pathname.replace(/\/+$/u,'')||'/';
 const normalizedCurrent=window.location.pathname.replace(/\/+$/u,'')||'/';
 if(normalizedTarget!==normalizedCurrent||!POPSTATE_WORKSPACE_PATHS.has(normalizedTarget))return;
 event.preventDefault();
 const next=`${target.pathname}${target.search}${target.hash}`;
 const current=`${window.location.pathname}${window.location.search}${window.location.hash}`;
 if(next!==current)window.history.pushState(window.history.state,'',next);
 window.dispatchEvent(new PopStateEvent('popstate',{state:window.history.state}));
}
export function captureCurrentSourcePath():string{
 if(typeof window==='undefined')return '/';
 const url=URL.parse(`${window.location.pathname}${window.location.search}${window.location.hash}`,window.location.origin);
 if(!url||url.origin!==window.location.origin)return window.location.pathname||'/';
 url.searchParams.delete('runKey');
 return `${url.pathname}${url.search}${url.hash}`;
}
export async function fetchWithAiActivity(input:RequestInfo|URL,init:RequestInit|undefined,label:string):Promise<Response>{
 const scope=tenantStorageKey('ai-request'),id=crypto.randomUUID();
 const sourcePath=captureCurrentSourcePath();
 const controller=new AbortController();
 const callerSignal=init?.signal??(input instanceof Request?input.signal:undefined);
 const signal=callerSignal?AbortSignal.any([callerSignal,controller.signal]):controller.signal;
 let stopped=false;
 const update=(patch:Partial<AiRequestActivity>)=>publish(activities.map(item=>item.id===id?{...item,...patch}:item));
 const activity:AiRequestActivity={id,scope,label,sourcePath,startedAt:Date.now(),status:'running',message:'正在处理，结果会返回发起页面。'};
 // Stopping an HTTP wait cannot attest that a remote model has canceled.
 const legacy=['结果追问','知识提取','交付物检查','专家分析','访谈辅助','角色演练','演练小结','测评访谈提问','生成前提反转题','潜能上限补充追问'].includes(label);
 if(legacy)activity.stop=()=>{stopped=true;controller.abort();update({status:'stopped',message:'已停止等待；服务端可能仍在处理，稍后可回原页面查看。',stop:undefined});};
 publish([...activities.filter(item=>item.scope===scope&&item.status==='running'),activity]);
 try{
  const response=await fetch(input,{...init,signal});
  const payload:unknown=await response.clone().json().catch(()=>null);
  if(stopped)return response;
  const key=response.ok?centralKey(payload):null;
  if(key){
   // A real persisted task takes over from the brief registration indicator.
   if(scope===tenantStorageKey('ai-request'))window.dispatchEvent(new CustomEvent(AI_RUN_REGISTER_EVENT,{detail:{runKey:key,scope,sourcePath}}));
   dismissAiRequest(id);
  }else{
   const record=payload&&typeof payload==='object'?payload as Record<string,unknown>:{};
   const failed=!response.ok||!payload||typeof record.error==='string';
   update({status:failed?'failed':'succeeded',stop:undefined,message:failed?'请求未完成，请查看发起页面的错误提示。':record.extractionMode==='fallback'?'材料已保存，本次使用基础提取，未生成 AI 结果。':'处理完成，请回到发起页面查看和核对结果。'});
  }
  return response;
 }catch(error){if(!stopped)update({status:signal.aborted?'stopped':'failed',stop:undefined,message:signal.aborted?'请求已中断；服务端结果请回原页面确认。':'请求未完成，请回原页面重试。'});throw error;}
 finally{
  // Interview questions and errors are shown in the form itself. Keep the dock for users who left it.
  if(['测评访谈提问','生成前提反转题','潜能上限补充追问'].includes(label)&&sourcePath===captureCurrentSourcePath())dismissAiRequest(id);
 }
}
