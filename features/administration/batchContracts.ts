import {parseClaim,type SupplyRecord} from './contracts';
export type SupplyBatchClaim={id:string;items:{itemId:string;itemVersion:number;quantity:number}[];note:string};
export type SupplyBatchRecord=SupplyRecord&{applicationId:string;items:SupplyRecord[]};
export type SupplyBatchResult={record:SupplyBatchRecord;remainingQuantities:{itemId:string;quantity:number|null}[]};
export function strictObject(value:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw new TypeError('请求格式无效。');return value as Record<string,unknown>;
}
export function parseBatchClaim(input:unknown):SupplyBatchClaim{
 const value=strictObject(input,['id','items','note']);
 if(!Array.isArray(value.items)||value.items.length<1||value.items.length>20)throw new TypeError('一次请选择 1 至 20 种物品。');
 const items=value.items.map(raw=>{const line=strictObject(raw,['itemId','itemVersion','quantity']);const parsed=parseClaim({...line,id:value.id,note:value.note});return {itemId:parsed.itemId,itemVersion:parsed.itemVersion,quantity:parsed.quantity};});
 if(new Set(items.map(row=>row.itemId)).size!==items.length)throw new TypeError('同一物品只能提交一行。');
 const first=parseClaim({...items[0],id:value.id,note:value.note});return {id:first.id,items,note:first.note};
}
