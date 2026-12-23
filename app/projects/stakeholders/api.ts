import {fetchForgeJson} from '../../ai/forgeApiClient';
import type {StakeholderStrategy} from '../../../lib/projects/stakeholders/strategy';

export class StakeholderRequestError extends Error{
  constructor(message:string,readonly status:number){super(message);}
}
export function stakeholderUrl(resource:string,params:Record<string,string|undefined>={}){
  const query=new URLSearchParams();for(const [key,value] of Object.entries(params))if(value!==undefined)query.set(key,value);
  return `/api/project-hubs/${resource}${query.size?'?'+query.toString():''}`;
}
export const requestKey=()=>crypto.randomUUID();
export const errorMessage=(error:unknown)=>error instanceof Error?error.message:'请求未完成，请重试。';
export const isAborted=(error:unknown)=>error instanceof Error&&error.name==='AbortError';

async function request<T>(path:string,body?:unknown,method='POST',signal?:AbortSignal){
  const {response,data}=await fetchForgeJson<T&{error?:string}>(path,body===undefined?{signal}:{method,signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok)throw new StakeholderRequestError(data.error||'请求未完成，请重试。',response.status);
  return data as T;
}
export function createStakeholderClient(onAccessLost:()=>void){
  const controllers=new Map<AbortController,string>(),receipts=new Map<string,string>();let active=true;
  return {
    get active(){return active;},
    activate(){active=true;},
    abortRequests(path:string){for(const [controller,target] of controllers)if(target===path)controller.abort();},
    dispose(){active=false;for(const controller of controllers.keys())controller.abort();controllers.clear();},
    async request<T>(path:string,body?:unknown,method='POST'){
      if(!active)throw new DOMException('请求已取消','AbortError');
      const controller=new AbortController();controllers.set(controller,path);
      let fingerprint:string|undefined;
      if(body&&typeof body==='object'&&'requestKey' in body){const {requestKey:provided,...payload}=body;fingerprint=JSON.stringify([path,method,payload]);const key=receipts.get(fingerprint)??String(provided);receipts.set(fingerprint,key);body={...payload,requestKey:key};}
      try{
        const data=await request<T>(path,body,method,controller.signal);
        if(!active||controller.signal.aborted)throw new DOMException('请求已取消','AbortError');if(fingerprint)receipts.delete(fingerprint);return data;
      }catch(error){if(active&&error instanceof StakeholderRequestError&&[401,403,404].includes(error.status))onAccessLost();throw error;}
      finally{controllers.delete(controller);}
    },
  };
}
export type StakeholderClient=ReturnType<typeof createStakeholderClient>;

/** Cancellation stays independent of the view's aborted provider request. */
export async function cancelStakeholderStrategy(projectId:string,runId:string){
  for(let attempt=0;attempt<2;attempt++){
    const current=await request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies',{projectId,runId}));
    if(!current.capabilities.canCancel)return current;
    try{return await request<StakeholderStrategy>(stakeholderUrl('stakeholder-strategies'),{action:'cancel',projectId,runId,revision:current.revision,requestKey:requestKey()},'PATCH');}
    catch(error){if(!(error instanceof StakeholderRequestError)||error.status!==409||attempt===1)throw error;}
  }
  throw new Error('取消未完成，请刷新运行状态。');
}
