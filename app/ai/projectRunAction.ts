import {fetchForgeJson} from './forgeApiClient';
import {encodeAiRunRef,type AiRunRef,type AiRunView} from '../../features/ai/runTypes';

export function isProjectDomainRun(run:AiRunView){return ['project-stakeholder-strategy','project-deliverable-lens'].includes(run.surface);}
export function notifyProjectRunUpdate(run:AiRunView){window.dispatchEvent(new CustomEvent('forge:project-ai-updated',{detail:{projectId:run.projectId,sourceId:run.sourceId}}));}
export async function projectRunAction(run:AiRunView,action:'cancel'|'retry'):Promise<string>{
 const strategy=run.surface==='project-stakeholder-strategy';
 const endpoint=`/api/project-hubs/${strategy?'stakeholder-strategies':'deliverable-comparisons'}`;
 const query=strategy?`projectId=${encodeURIComponent(run.projectId)}&runId=${encodeURIComponent(run.sourceId)}`:`id=${encodeURIComponent(run.sourceId)}`;
 type DomainRun={revision:number;centralRunRef?:AiRunRef|null;capabilities:{canCancel:boolean;canRetry:boolean}};
 const latest=await fetchForgeJson<DomainRun&{run?:DomainRun;error?:string}>(`${endpoint}?${query}`);
 if(!latest.response.ok)throw new Error(latest.data.error||'当前任务不可访问。');
 const current=strategy?latest.data:latest.data.run;
 if(!current?.capabilities[action==='cancel'?'canCancel':'canRetry'])throw new Error('任务状态或权限已变化，请回到业务页面刷新。');
 const result=await fetchForgeJson<DomainRun&{run?:DomainRun;error?:string}>(endpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,revision:current.revision,requestKey:crypto.randomUUID(),...(strategy?{projectId:run.projectId,runId:run.sourceId}:{id:run.sourceId})})});
 if(!result.response.ok)throw new Error(result.data.error||'AI 任务操作未完成。');
 if(action==='cancel')window.dispatchEvent(new CustomEvent('forge:project-ai-canceled',{detail:{projectId:run.projectId,sourceId:run.sourceId}}));
 notifyProjectRunUpdate(run);
 const updated=strategy?result.data:result.data.run;
 if(action==='retry'&&!updated?.centralRunRef)throw new Error('重试任务未返回运行编号，请刷新业务页面。');
 return updated?.centralRunRef?encodeAiRunRef(updated.centralRunRef):run.runKey;
}
