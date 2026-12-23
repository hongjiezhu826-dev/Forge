'use client';
import {tenantFetch} from '../../lib/client/tenantFetch';

/** HTTP failure that still carries the authoritative status code for recovery decisions. */
export class AdministrationRequestError extends Error{
 readonly status:number;
 readonly code:string;
 constructor(message:string,status:number,code=''){super(message);this.name='AdministrationRequestError';this.status=status;this.code=code;}
}
export function isAbortError(error:unknown){return error instanceof DOMException?error.name==='AbortError':error instanceof Error&&error.name==='AbortError';}
export function isAuthorizationError(error:unknown){return error instanceof AdministrationRequestError&&(error.status===401||error.status===403);}
/** True when the server definitely rejected the request; false means the outcome may be unknown. */
export function isKnownRejection(error:unknown){return error instanceof AdministrationRequestError&&error.status>=400&&error.status<500&&error.status!==408&&error.status!==429;}
export function errorMessage(error:unknown,fallback='操作未完成，请稍后重试。'){return error instanceof Error&&error.message?error.message:fallback;}
async function readJson<T>(response:Response):Promise<T>{
 let payload:Record<string,unknown>|null=null;
 try{payload=await response.json() as Record<string,unknown>;}catch{payload=null;}
 if(!response.ok){
  const message=typeof payload?.error==='string'?payload.error:typeof payload?.message==='string'?payload.message:'操作未完成，请稍后重试。';
  throw new AdministrationRequestError(message,response.status,typeof payload?.code==='string'?payload.code:'');
 }
 return (payload??{}) as T;
}
export async function administrationGet<T>(path:string,init?:RequestInit):Promise<T>{
 return readJson<T>(await tenantFetch(path,{cache:'no-store',...init}));
}
export async function administrationPost<T>(action:string,input:unknown,warehouseId?:'cn'|'th'):Promise<T>{
 return readJson<T>(await tenantFetch('/api/administration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,input,...(warehouseId?{warehouseId}:{})})}));
}
