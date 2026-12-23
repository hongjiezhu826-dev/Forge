import {strictObject} from './batchContracts';
import {mutationUuid} from './stockContracts';
export type StocktakeStatus='counting'|'submitted'|'canceled';
export type StocktakeLine={itemId:string;itemName:string;specification:string;unit:string;bookQuantity:number|null;bookVersion:number;currentQuantity:number|null;currentVersion:number;countedQuantity:number|null;note:string;difference:number|null};
export type StocktakeView={id:string;status:StocktakeStatus;note:string;actorName:string;createdAt:string;updatedAt:string;submittedAt:string;submittedBy:string;lines:StocktakeLine[];recorded:number;differences:number;differenceQuantity:number};
export type CreateStocktakeInput={id:string;note:string};
export type StocktakeCount={itemId:string;countedQuantity:number|null;note:string};
export type StocktakeCountsInput={id:string;stocktakeId:string;counts:StocktakeCount[]};
export type SubmitStocktakeInput={id:string;stocktakeId:string};
export const MAX_STOCKTAKE_ITEMS=500;
export const MAX_STOCKTAKE_COUNTS=120;
function counted(value:unknown,label:string){
 if(value===null)return null;
 if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>99999999)throw new TypeError(`${label}须为 0 至 99999999 的整数，留空表示未盘点。`);
 return value as number;
}
export function parseCreateStocktake(input:unknown):CreateStocktakeInput{
 const row=strictObject(input,['id','note']);
 if(typeof row.note!=='string'||row.note.length>300)throw new TypeError('盘点说明不能超过 300 字。');
 return {id:mutationUuid(row.id),note:row.note.trim()};
}
export function parseStocktakeCounts(input:unknown):StocktakeCountsInput{
 const row=strictObject(input,['id','stocktakeId','counts']);
 if(!Array.isArray(row.counts)||row.counts.length<1||row.counts.length>MAX_STOCKTAKE_COUNTS)throw new TypeError(`每次最多保存 ${MAX_STOCKTAKE_COUNTS} 条实盘数。`);
 const counts=row.counts.map(raw=>{const line=strictObject(raw,['itemId','countedQuantity','note']);return {itemId:typeof line.itemId==='string'?line.itemId:'',countedQuantity:counted(line.countedQuantity,'实盘数'),note:typeof line.note==='string'?line.note.trim():''};});
 if(counts.some(line=>!line.itemId||line.itemId.length>80))throw new TypeError('盘点物品无效。');
 if(new Set(counts.map(line=>line.itemId)).size!==counts.length)throw new TypeError('同一物品只能填写一次实盘数。');
 if(counts.some(line=>line.note.length>200))throw new TypeError('盘点备注不能超过 200 字。');
 return {id:mutationUuid(row.id),stocktakeId:typeof row.stocktakeId==='string'?row.stocktakeId:'',counts};
}
export function parseSubmitStocktake(input:unknown):SubmitStocktakeInput{
 const row=strictObject(input,['id','stocktakeId']);
 if(typeof row.stocktakeId!=='string'||!row.stocktakeId||row.stocktakeId.length>80)throw new TypeError('盘点单编号无效。');
 return {id:mutationUuid(row.id),stocktakeId:row.stocktakeId};
}
