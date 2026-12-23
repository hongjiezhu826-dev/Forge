"use client";
import {useRef} from 'react';
import {fetchForgeJson} from '../../ai/forgeApiClient';
export class LensRequestError extends Error {constructor(message:string,readonly status:number){super(message);}}
export async function lensRequest<T>(url:string,init?:RequestInit):Promise<T>{
  const {response,data}=await fetchForgeJson<T & {error?:string}>(url,init);
  if(!response.ok)throw new LensRequestError(data.error||'操作未完成，请重试。',response.status);
  return data;
}
/** Keep a transport retry tied to the same logical write until its input changes. */
export function useLensWrite(){
  const pending=useRef<{digest:string;key:string}|null>(null);
  return async <T,>(url:string,method:string,input:object)=>{
    const digest=JSON.stringify({url,method,input});
    if(pending.current?.digest!==digest)pending.current={digest,key:crypto.randomUUID()};
    const result=await lensRequest<T>(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,requestKey:pending.current.key})});
    pending.current=null;
    return result;
  };
}
