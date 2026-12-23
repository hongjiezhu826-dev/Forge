import { FeishuError, tenantToken, type FeishuConfig } from './feishuClient';
export type TaskMember={id:string;type:string;role:string};
export type RemoteTask={guid:string;summary:string;description:string;completed_at:string;updated_at:string;members:TaskMember[];extra:string;due?:{timestamp:string;is_all_day:boolean};creator?:{id:string;type:string};custom_complete?:unknown};
export type TaskIo={create(config:FeishuConfig,payload:Record<string,unknown>):Promise<RemoteTask>;get(config:FeishuConfig,guid:string):Promise<RemoteTask>;patch(config:FeishuConfig,guid:string,payload:Record<string,unknown>):Promise<RemoteTask>;addMembers(config:FeishuConfig,guid:string,members:TaskMember[],clientToken?:string):Promise<RemoteTask>;removeMembers(config:FeishuConfig,guid:string,members:TaskMember[]):Promise<RemoteTask>;remove(config:FeishuConfig,guid:string):Promise<void>};
async function request(config:FeishuConfig,path:string,method:string,body?:unknown):Promise<RemoteTask> {
 const token=await tenantToken(config);let response:Response;
 try{response=await fetch('https://open.feishu.cn/open-apis/task/v2/tasks'+path+'?user_id_type=open_id',{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'manual',signal:AbortSignal.timeout(12000)});}catch{throw new FeishuError('NETWORK',true);}
 const data=await response.json().catch(()=>null) as {code?:number;data?:{task?:RemoteTask}}|null;
 if(!response.ok||!data||data.code){const retry=response.headers.get('Retry-After');throw new FeishuError(data?.code?`API_${data.code}`:`HTTP_${response.status}`,response.status===429||response.status>=500||data?.code===1470422,retry?Math.max(0,Number(retry)*1000||Date.parse(retry)-Date.now()):undefined);}
 if(method==='DELETE'||path.endsWith('_members'))return data.data?.task??({guid:path.split('/')[1]} as RemoteTask);
 if(!data.data?.task?.guid)throw new FeishuError('TASK_RESPONSE_INVALID',true);
 return data.data.task;
}
export const feishuTaskIo:TaskIo={
 create:(c,p)=>request(c,'','POST',p),get:(c,g)=>request(c,'/'+encodeURIComponent(g),'GET'),
 patch:(c,g,p)=>{if(!Array.isArray(p.update_fields)||!p.update_fields.length||p.update_fields.includes('members'))return Promise.reject(new Error('TASK_PATCH_INVALID'));return request(c,'/'+encodeURIComponent(g),'PATCH',p);},
 addMembers:(c,g,m,token)=>request(c,'/'+encodeURIComponent(g)+'/add_members','POST',{members:m,...token?{client_token:token}:{}}),
 removeMembers:(c,g,m)=>request(c,'/'+encodeURIComponent(g)+'/remove_members','POST',{members:m}),
 remove:async(c,g)=>{await request(c,'/'+encodeURIComponent(g),'DELETE');},
};
