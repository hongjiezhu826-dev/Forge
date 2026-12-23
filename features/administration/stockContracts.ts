import type {DeliveryStatus,SupplyItem} from './contracts';
export type StockReference={id:string;itemId:string;itemVersion:number;stockVersion:number};
export type StockIn=StockReference&{quantity:number;occurredAt:string;note:string};
export type StockHistoryEntry={id:string;kind:'inbound'|'outbound'|'adjustment'|'archive';quantity:number;unit:string;occurredAt:string;operatorName:string;operatorUsername:string;claimantName:string;note:string;syncStatus:DeliveryStatus|'none'};
export type StockHistory={item:SupplyItem;entries:StockHistoryEntry[];total:number;page:number;pageSize:number};
export const MAX_STOCK=99999999;
export type SafetyStockChange=StockReference&{safetyVersion:number;safetyStock:number};
export function safetyQuantity(value:unknown):number{
 if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>MAX_STOCK)throw new TypeError('安全库存须为 0 至 99999999 的整数。');return value as number;
}
export function parseSafetyStock(input:unknown):SafetyStockChange{
 const ref=parseStockReference(input),row=input as Record<string,unknown>;
 if(Object.keys(row).some(key=>!['id','itemId','itemVersion','stockVersion','safetyVersion','safetyStock'].includes(key))||!Number.isSafeInteger(row.safetyVersion)||Number(row.safetyVersion)<0||Number(row.safetyVersion)>=Number.MAX_SAFE_INTEGER)throw new TypeError('安全库存版本或请求字段无效。');
 return {...ref,safetyVersion:row.safetyVersion as number,safetyStock:safetyQuantity(row.safetyStock)};
}
export function mutationUuid(value:unknown):string{
 if(typeof value!=='string'||!/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(value))throw new TypeError('操作编号无效，请重新打开表单。');return value.toLowerCase();
}
export function arrivalTime(value:unknown,now=new Date()):string{
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))throw new TypeError('请填写有效的入库时间。');
 const ms=Date.parse(value);if(!Number.isFinite(ms)||new Date(ms).toISOString()!==value||ms<Date.UTC(2000,0,1)||ms>now.getTime())throw new TypeError('入库时间须在 2000 年至当前时间之间。');return value;
}
export function parseStockReference(input:unknown):StockReference{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('请求格式无效。');const r=input as Record<string,unknown>;
 if(typeof r.itemId!=='string'||!r.itemId||r.itemId.length>80||![r.itemVersion,r.stockVersion].every(v=>Number.isSafeInteger(v)&&Number(v)>0&&Number(v)<Number.MAX_SAFE_INTEGER))throw new TypeError('请刷新物品库存后重试。');
 return {id:mutationUuid(r.id),itemId:r.itemId,itemVersion:r.itemVersion as number,stockVersion:r.stockVersion as number};
}
export function parseReceiptDetails(input:unknown,now=new Date()){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('请求格式无效。');
 const r=input as Record<string,unknown>;
 if(!Number.isSafeInteger(r.quantity)||Number(r.quantity)<1||Number(r.quantity)>MAX_STOCK)throw new TypeError('入库数量须为 1 至 99999999 的整数。');
 if(typeof r.note!=='string'||r.note.length>300)throw new TypeError('备注不能超过 300 字。');
 return {quantity:r.quantity as number,occurredAt:arrivalTime(r.occurredAt,now),note:r.note.trim()};
}
export function parseStockIn(input:unknown,now=new Date()):StockIn{
 return {...parseStockReference(input),...parseReceiptDetails(input,now)};
}
export function stockWindow(now=new Date()){
 const shifted=new Date(now.getTime()+8*3600000),midnight=Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth(),shifted.getUTCDate())-8*3600000;
 return {start:new Date(midnight-14*86400000).toISOString(),end:now.toISOString()};
}
export type InboundRecord={id:string;occurredAt:string;itemName:string;specification:string;quantity:number;unit:string;stockBefore:number|null;stockAfter:number;operatorName:string;operatorUsername:string;createdAt:string;note:string};
export function inboundBaseFields(r:InboundRecord){return {'入库单号':r.id,'入库时间':Date.parse(r.occurredAt),'物品名称':r.itemName,'规格':r.specification,'入库数量':r.quantity,'单位':r.unit,'入库前库存':r.stockBefore,'入库后库存':r.stockAfter,'操作人':r.operatorName,'操作账号':r.operatorUsername,'登记时间':Date.parse(r.createdAt),'备注':r.note};}
