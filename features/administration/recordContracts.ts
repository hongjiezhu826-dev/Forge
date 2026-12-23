import {strictObject} from './batchContracts';
import {parseClaim,type SupplyRecord} from './contracts';
import {mutationUuid} from './stockContracts';
export type SupplyRecordStatus='pending'|'fulfilled'|'rejected';
export type SupplyRecordFilter={q:string;from:string;to:string;status:SupplyRecordStatus|''};
export type SupplyRecordGroup={key:string;itemId:string;itemName:string;specification:string;unit:string;count:number;quantity:number;requestedQuantity?:number;issuedQuantity?:number;pendingQuantity?:number;returnedQuantity?:number;pendingCount:number;latestAt:string};
export type SupplyRecordGroups={groups:SupplyRecordGroup[];total:number;page:number;pageSize:25};
/** Issued quantity comes from the durable fulfillment receipt; pending requests have no result yet. */
export type SupplyRecordView=SupplyRecord&{fulfillmentNote?:string;issuedQuantity?:number|null;returnLedgerStatus?:string};
export type SupplyRecordDetails={records:SupplyRecordView[];total:number;page:number;pageSize:25};
export type SupplyFulfillment={id:string;quantity?:number;mutationId?:string};
export type SupplyVisibility={requestId:string;deleted:boolean;version:number;deletedAt:string;deletedBy:string};
export const recordFilterKeys=['q','from','to','status'] as const;
export const emptyRecordFilter:SupplyRecordFilter={q:'',from:'',to:'',status:''};
const recordFilterKeySet=new Set<string>(recordFilterKeys),recordDate=/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
function recordText(value:unknown,max:number,label:string):string{
 if(value===undefined)return '';if(typeof value!=='string')throw new TypeError(`${label}无效。`);const text=value.trim();if(text.length>max)throw new TypeError(`${label}最多 ${max} 个字符。`);return text;
}
function recordTime(value:unknown,label:string):string{
 const text=recordText(value,40,label);if(!text)return '';if(!recordDate.test(text)||!Number.isFinite(Date.parse(text)))throw new TypeError(`${label}无效。`);return text;
}
/** Strict filter contract shared by group counts, group details and exports. */
export function parseRecordFilter(input:unknown):SupplyRecordFilter{
 const row=strictObject(input,recordFilterKeys),q=recordText(row.q,80,'搜索内容'),from=recordTime(row.from,'开始时间'),to=recordTime(row.to,'结束时间'),status=row.status??'';
 if(status!==''&&status!=='pending'&&status!=='fulfilled'&&status!=='rejected')throw new TypeError('记录状态无效。');
 if(from&&to&&Date.parse(from)>Date.parse(to))throw new TypeError('开始时间不能晚于结束时间。');
 return {q,from,to,status:status as SupplyRecordStatus|''};
}
/** Records views also accept control parameters; every other query name is rejected. */
export function parseRecordFilterQuery(params:URLSearchParams):SupplyRecordFilter{
 for(const key of params.keys())if(!recordFilterKeySet.has(key)&&!['view','page','trash','key','warehouseId'].includes(key))throw new TypeError('筛选参数无效。');
 const input:Record<string,string>={};for(const key of recordFilterKeys)if(params.has(key))input[key]=params.get(key)!;
 return parseRecordFilter(input);
}
export function parseRecordPage(page:number){if(!Number.isSafeInteger(page)||page<1||page>100000)throw new TypeError('页码无效。');return page;}
export function parseRecordGroupKey(key:string):[string,string,string,string]{
 if(typeof key!=='string'||key.length>2000)throw new TypeError('记录分组无效。');let tuple:unknown;try{tuple=JSON.parse(key);}catch{throw new TypeError('记录分组无效。');}
 if(!Array.isArray(tuple)||tuple.length!==4||tuple.some((v,i)=>typeof v!=='string'||v.length>[80,100,120,12][i]))throw new TypeError('记录分组无效。');return tuple as [string,string,string,string];
}
export function parseVisibilityMutation(input:unknown):{id:string;requestId:string;version:number}{
 const row=strictObject(input,['id','requestId','version']);
 parseClaim({id:row.id,itemId:row.requestId,itemVersion:1,quantity:1,note:''});
 if(typeof row.requestId!=='string'||row.requestId!==row.requestId.trim()||!Number.isSafeInteger(row.version)||Number(row.version)<0||Number(row.version)>=Number.MAX_SAFE_INTEGER)throw new TypeError('记录版本无效。');
 return {id:row.id as string,requestId:row.requestId,version:row.version as number};
}
/** `fulfill` keeps the legacy plain id; an explicit zero ends the request without issuing stock. */
export function parseFulfillment(input:unknown):SupplyFulfillment{
 const row=typeof input==='string'?{id:input}:strictObject(input,['id','quantity','mutationId']);
 if(typeof row.id!=='string'||!row.id||row.id.length>80)throw new TypeError('领用单编号无效。');
 if(row.quantity!==undefined&&(!Number.isSafeInteger(row.quantity)||Number(row.quantity)<0||Number(row.quantity)>9999))throw new TypeError('本次发放数量须为 0 至 9999 的整数。');
 return {id:row.id,...(row.quantity!==undefined?{quantity:row.quantity as number}:{}),...(row.mutationId!==undefined?{mutationId:mutationUuid(row.mutationId)}:{})};
}
