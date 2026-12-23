import {parseSupplyItemType,type SupplyItemType,type SupplyHandlerKind} from './routingContracts';
import {safetyQuantity} from './stockContracts';
import type {SupplyLocale,SupplyItemTranslations} from './locale';
export type {SupplyItemTranslations} from './locale';
export type SupplyItem = { id:string; itemType?:SupplyItemType; claimAvailable?:boolean;recipientName?:string;name:string; specification:string; category:string; unit:string; enabled:boolean; version:number; stockQuantity:number|null; stockVersion:number;externalStockQuantity?:number|null;safetyStock?:number;safetyVersion?:number;lowStock?:boolean;recentClaimQuantity?:number;recentInboundQuantity?:number;translations?:SupplyItemTranslations;warehouseId?:'cn'|'th' };
export type SupplyClaim = {id:string;itemId:string;itemVersion:number;quantity:number;note:string};
export type DeliveryStatus = 'pending'|'sending'|'sent'|'failed';
export type SupplyRecord = {id:string;handlerKind?:SupplyHandlerKind;processingAnchorId?:string;warehouseId?:'cn'|'th';translations?:SupplyItemTranslations;returnLedgerStatus?:DeliveryStatus|'';itemId?:string;applicationId?:string;visibilityVersion?:number;requesterName:string;requesterUsername:string;createdAt:string;itemName:string;specification:string;quantity:number;unit:string;note:string;status:'pending'|'fulfilled'|'rejected';rejectionReason?:string;rejectedAt?:string;fulfilledAt:string;notificationStatus:DeliveryStatus;ledgerStatus:DeliveryStatus;receivedAt?:string;returnStatus?:DeliveryStatus|''};
export type SupplySnapshot = {handlers?:{kind:SupplyHandlerKind;recipientName:string;recipientUserId:string;settingsVersion:number;notificationReady:boolean}[];locale?:SupplyLocale;warehouseId?:'cn'|'th'|null;warehouses?:{id:'cn'|'th';name:string}[];requiresWarehouseSelection?:boolean;items:SupplyItem[];requests:SupplyRecord[];total:number;page:number;pageSize:number;canManage:boolean;canProcess?:boolean;canReceiveItStock?:boolean;canConfigure:boolean;canClaim:boolean;recipientName:string;notificationReady:boolean;ledgerReady:boolean;baseUrl:string;settingsVersion:number;recipientUserId:string;recipients:{userId:string;name:string}[]};
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('请求格式无效。');return value as Record<string,unknown>;}
function text(value:unknown,max:number,required=false):string{if(typeof value!=='string'||value.length>max)throw new TypeError('字段格式或长度不符合要求。');const result=value.trim();if(required&&!result)throw new TypeError('请填写必填项。');return result;}
export function parseItemTranslations(value:unknown):SupplyItemTranslations{
 const entries=object(value),result:SupplyItemTranslations={};
 if(Object.keys(entries).some(key=>key!=='zh'&&key!=='th'&&key!=='vi'))throw new TypeError('译文语言无效。');
 for(const locale of ['zh','th','vi'] as const){
  if(entries[locale]===undefined)continue;
  const row=object(entries[locale]),translated:NonNullable<SupplyItemTranslations[SupplyLocale]>={};
  if(Object.keys(row).some(key=>!['name','specification','category','unit'].includes(key)))throw new TypeError('译文字段无效。');
  for(const [field,max] of [['name',200],['specification',240],['category',80],['unit',40]] as const){
   if(row[field]===undefined)continue;const content=text(row[field],max);if(content)translated[field]=content;
  }
  if(Object.keys(translated).length)result[locale]=translated;
 }
 return result;
}
export function parseItem(value:unknown):Omit<SupplyItem,'id'|'version'|'stockVersion'>&{id?:string;version?:number;stockVersion?:number}{
  const row=object(value);if(typeof row.enabled!=='boolean')throw new TypeError('请选择物品状态。');
  if(row.id!==undefined&&(typeof row.id!=='string'||!row.id||row.id.length>80||!Number.isSafeInteger(row.version)||Number(row.version)<1))throw new TypeError('物品版本无效。');
  if(!(row.id&&row.stockQuantity===null)&&(!Number.isSafeInteger(row.stockQuantity)||Number(row.stockQuantity)<0||Number(row.stockQuantity)>99999999))throw new TypeError('剩余量须为 0 至 99999999 的整数。');
  if(row.id&&(!Number.isSafeInteger(row.stockVersion)||Number(row.stockVersion)<1))throw new TypeError('请刷新物品库存后重试。');
  if(row.id&&Object.hasOwn(row,'safetyStock'))throw new TypeError('请通过安全库存设置单独调整阈值。');
  return {...(Object.hasOwn(row,'itemType')?{itemType:parseSupplyItemType(row.itemType)}:{}),name:text(row.name,100,true),unit:text(row.unit,12,true),specification:text(row.specification,120),category:text(row.category,40),enabled:row.enabled,stockQuantity:row.stockQuantity as number|null,...(Object.hasOwn(row,'translations')?{translations:parseItemTranslations(row.translations)}:{}),...(Object.hasOwn(row,'safetyStock')?{safetyStock:safetyQuantity(row.safetyStock)}:{}),...(row.id?{id:row.id as string,version:row.version as number,stockVersion:row.stockVersion as number}:{})};
}
export function parseClaim(value:unknown):SupplyClaim{
  const row=object(value);if(typeof row.id!=='string'||!/^\p{ASCII_Hex_Digit}{8}-\p{ASCII_Hex_Digit}{4}-4\p{ASCII_Hex_Digit}{3}-[89ab]\p{ASCII_Hex_Digit}{3}-\p{ASCII_Hex_Digit}{12}$/iu.test(row.id))throw new TypeError('领用单编号无效。');
  if(!Number.isSafeInteger(row.quantity)||Number(row.quantity)<1||Number(row.quantity)>9999)throw new TypeError('领用数量须为 1 至 9999 的整数。');
  if(!Number.isSafeInteger(row.itemVersion)||Number(row.itemVersion)<1)throw new TypeError('请刷新物品清单后重试。');
  return {id:row.id,itemId:text(row.itemId,80,true),itemVersion:row.itemVersion as number,quantity:row.quantity as number,note:text(row.note,300)};
}
export function baseFields(record:Pick<SupplyRecord,'id'|'applicationId'|'requesterName'|'requesterUsername'|'createdAt'|'itemName'|'specification'|'quantity'|'unit'|'note'>){
  return {'领用单号':record.id,'领用人':record.requesterName,'领用账号':record.requesterUsername,'领用时间':Date.parse(record.createdAt),'物品名称':record.itemName,'规格':record.specification,'领用数量':record.quantity,'单位':record.unit,'用途':record.note,...(record.applicationId?{'申请单号':record.applicationId}:{})};
}
export const deliveryLabels:Record<DeliveryStatus,string>={pending:'待同步',sending:'同步中',sent:'已同步',failed:'同步失败'};

