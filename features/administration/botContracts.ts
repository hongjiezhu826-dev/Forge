import { parseClaim, type SupplyClaim } from './contracts';
import {parseBatchClaim,type SupplyBatchClaim} from './batchContracts';
import {parsePurchaseInput,type PurchaseInput} from './purchaseContracts';
import type {SupplyLocale} from './locale';

export type SupplyBotActor={openId:string;employeeNo:string;name:string;unionId?:string;verifiedAt?:number;locale?:SupplyLocale;warehouseId?:'cn'|'th'};
export const SUPPLY_CARD_ACTIONS=['supply-acknowledge','supply-reject-open','supply-reject-submit','supply-fulfill-all','supply-fulfill-submit'] as const;
export type SupplyCardAction=typeof SUPPLY_CARD_ACTIONS[number];
export type SupplyCardInput={requestId:string;deliveryId:string};
export type SupplyCardRequest={actor:SupplyBotActor} & (
  | {action:'supply-acknowledge'|'supply-reject-open'|'supply-fulfill-all';input:SupplyCardInput}
  | {action:'supply-reject-submit';input:SupplyCardInput & {reason:string}}
  | {action:'supply-fulfill-submit';input:SupplyCardInput & {lineId:string;quantity:number}}
);
export type SupplyLookupKind='claim'|'purchase';
export type SupplyBotLookup=({action:'status';pendingPage?:number;recordId?:string}|{action:'handler'})&{actor:SupplyBotActor;query:string;kind?:SupplyLookupKind};
export function isSupplyCardAction(value:unknown):value is SupplyCardAction{return typeof value==='string'&&(SUPPLY_CARD_ACTIONS as readonly string[]).includes(value);}
export type SupplyBotRequest={action:'catalog';actor:SupplyBotActor;query:string}|{action:'claim';actor:SupplyBotActor;input:SupplyClaim}|{action:'claim_batch';actor:SupplyBotActor;input:SupplyBatchClaim};
function object(value:unknown,keys:string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw new TypeError('请求格式无效。');
 return value as Record<string,unknown>;
}
export function parseSupplyBotActor(value:unknown):SupplyBotActor{
 const actor=object(value,['openId','employeeNo','name','unionId','verifiedAt','locale','warehouseId']);
 if(typeof actor.openId!=='string'||!/^ou_[A-Za-z0-9_-]{1,128}$/.test(actor.openId))throw new TypeError('员工身份无效。');
 const directory=actor.unionId!==undefined||actor.verifiedAt!==undefined;
 if(directory&&(typeof actor.unionId!=='string'||!/^on_[A-Za-z0-9_-]{1,128}$/.test(actor.unionId)||!Number.isSafeInteger(actor.verifiedAt)))throw new TypeError('员工身份无效。');
 for(const key of ['employeeNo','name'] as const){const v=actor[key];if(typeof v!=='string'||(!v&&!(directory&&key==='employeeNo'))||v.length>120||v!==v.trim()||/[\u0000-\u001f\u007f]/u.test(v))throw new TypeError('员工身份无效。');}
 return {openId:actor.openId,employeeNo:actor.employeeNo as string,name:actor.name as string,...(directory?{unionId:actor.unionId as string,verifiedAt:actor.verifiedAt as number}:{}),...preferences(actor)};
}
function preferences(actor:Record<string,unknown>):Pick<SupplyBotActor,'locale'|'warehouseId'>{
 if(actor.locale!==undefined&&actor.locale!=='zh'&&actor.locale!=='th'&&actor.locale!=='vi')throw new TypeError('语言无效。');
 if(actor.warehouseId!==undefined&&actor.warehouseId!=='cn'&&actor.warehouseId!=='th')throw new TypeError('物资库无效。');
 return {...(actor.locale!==undefined?{locale:actor.locale as SupplyLocale}:{}),...(actor.warehouseId!==undefined?{warehouseId:actor.warehouseId as 'cn'|'th'}:{})};
}
export function parseSupplyBotRequest(value:unknown):SupplyBotRequest|SupplyBotLookup|SupplyCardRequest|{action:'purchase_request';actor:SupplyBotActor;input:PurchaseInput}{
 const body=object(value,['action','actor','query','input','kind','pendingPage','recordId']);
 const recordId=body.recordId;
 if(recordId!==undefined&&(body.action!=='status'||!body.kind||body.pendingPage!==undefined||body.query||
    typeof recordId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(recordId)))throw new TypeError('原单编号或查询范围无效。');
 const pendingPage=body.pendingPage;
 if(pendingPage!==undefined&&(body.action!=='status'||typeof pendingPage!=='number'||pendingPage<1||
    !Number.isSafeInteger(pendingPage)||!Number.isSafeInteger((pendingPage-1)*5)))throw new TypeError('未完成物资页码无效。');
 if(body.action==='status'||body.action==='handler'){
  if(body.input!==undefined||(body.kind!==undefined&&body.kind!=='claim'&&body.kind!=='purchase'))throw new TypeError('查询条件无效。');
  if(body.query!==undefined&&(typeof body.query!=='string'||body.query.length>80||/[\u0000-\u001f\u007f]/u.test(body.query)))throw new TypeError('查询内容无效。');
  return {action:body.action,actor:parseSupplyBotActor(body.actor),query:typeof body.query==='string'?body.query.trim():'',...(body.kind?{kind:body.kind}:{}),...(pendingPage!==undefined?{pendingPage}:{}),...(recordId?{recordId}:{})};
 }
 if(body.kind!==undefined)throw new TypeError('请求格式无效。');
 if(isSupplyCardAction(body.action)){
  if(body.query!==undefined)throw new TypeError('查询无效。');
  const actor=object(body.actor,['openId','locale']);
  if(typeof actor.openId!=='string'||!/^ou_[A-Za-z0-9_-]{1,128}$/.test(actor.openId))throw new TypeError('操作人身份无效。');
  const fields=['requestId','deliveryId'];
  if(body.action==='supply-reject-submit')fields.push('reason');
  if(body.action==='supply-fulfill-submit')fields.push('lineId','quantity');
  const input=object(body.input,fields);
  const id=(value:unknown)=>{if(typeof value!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(value))throw new TypeError('领用单或通知编号无效。');return value;};
  const base={requestId:id(input.requestId),deliveryId:id(input.deliveryId)};
  const operator={openId:actor.openId,employeeNo:'',name:'',...preferences(actor)};
  if(body.action==='supply-reject-submit'){
   const reason=input.reason;
   if(typeof reason!=='string'||!reason.trim()||reason.trim().length>300)throw new TypeError('请填写拒绝原因，最多 300 个字符。');
   return {action:body.action,actor:operator,input:{...base,reason:reason.trim()}};
  }
  if(body.action==='supply-fulfill-submit'){
   if(typeof input.quantity!=='number'||!Number.isSafeInteger(input.quantity)||input.quantity<0)throw new TypeError('请填写实际发放数量。');
   return {action:body.action,actor:operator,input:{...base,lineId:id(input.lineId),quantity:input.quantity}};
  }
  return {action:body.action,actor:operator,input:base};
 }
 const actor=parseSupplyBotActor(body.actor);
 if(body.action==='purchase_request'&&body.query===undefined)return {action:'purchase_request',actor,input:parsePurchaseInput(body.input)};
 if(body.action==='catalog'){
  if(body.input!==undefined||body.query!==undefined&&(typeof body.query!=='string'||body.query.length>80))throw new TypeError('查询无效。');
  return {action:'catalog',actor,query:typeof body.query==='string'?body.query.trim():''};
 }
 if(body.action==='claim'&&body.query===undefined){object(body.input,['id','itemId','itemVersion','quantity','note']);return {action:'claim',actor,input:parseClaim(body.input)};}
 if(body.action==='claim_batch'&&body.query===undefined)return {action:'claim_batch',actor,input:parseBatchClaim(body.input)};
 throw new TypeError('请求操作无效。');
}
