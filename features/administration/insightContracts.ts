import {localizeSupplyRecordItem,type SupplyLocale,type SupplyItemTranslations} from './locale';
import {administrationText} from './uiMessages';
export type SupplyStatisticsItem={translations?:SupplyItemTranslations;itemId:string;itemName:string;unit:string;quantity:number;records:number;people:number;unitPrice:number|null;cost:number|null};
export type SupplyStatisticsDepartment={departmentId:string;name:string;quantity:number;records:number;people:number};
export type SupplyStatisticsMonth={month:string;quantity:number;records:number};
export type SupplyStatisticsReset={id:string;actorName:string;createdAt:string};
export type SupplyStatistics={reset:SupplyStatisticsReset|null;month:string;monthStart:string;monthEnd:string;totals:{quantity:number;records:number;people:number;cost:number|null;pricedItems:number};items:SupplyStatisticsItem[];departments:SupplyStatisticsDepartment[];months:SupplyStatisticsMonth[];hasPrices:boolean};
export type SupplyAuditType='all'|'stock'|'safety'|'visibility'|'rejection';
export type SupplyAuditRow={id:string;type:Exclude<SupplyAuditType,'all'>;occurredAt:string;actorName:string;actorUsername:string;itemName:string;unit:string;action:string;quantity:number|null;note:string;requestId:string};
export type SupplyAuditEntry=SupplyAuditRow&{title:string;detail:string};
export type SupplyAuditPage={entries:SupplyAuditEntry[];total:number;page:number;pageSize:number;type:SupplyAuditType};
export const supplyAuditTypes:readonly SupplyAuditType[]=['all','stock','safety','visibility','rejection'];
export const auditTypeLabels:Record<SupplyAuditType,string>={all:'全部',stock:'库存流水',safety:'安全库存',visibility:'记录删除',rejection:'拒绝领用'};
const MAX_PRICE=1000000000;
export const MAX_STATISTICS_PRICES=200;
const monthPattern=/^\d{4}-(?:0[1-9]|1[0-2])$/;
export function parseStatisticsMonth(value:unknown,fallback:string):string{
 if(value===undefined||value===null||value==='')return fallback;
 if(typeof value!=='string'||!monthPattern.test(value))throw new TypeError('统计月份无效，请使用 YYYY-MM 格式。');
 return value;
}
/** Optional unit prices arrive with the read request; they are never persisted. */
export function parseStatisticsPrices(value:unknown):Record<string,number>|null{
 if(value===undefined||value===null||value==='')return null;
 if(typeof value!=='string'||value.length>8000)throw new TypeError('单价参数无效。');
 let parsed:unknown;try{parsed=JSON.parse(value);}catch{throw new TypeError('单价参数无效。');}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new TypeError('单价参数无效。');
 const entries=Object.entries(parsed as Record<string,unknown>);
 if(entries.length>MAX_STATISTICS_PRICES)throw new TypeError('一次最多为 200 种物品估算单价。');
 const prices:Record<string,number>={};
 for(const [itemId,price] of entries){
  if(!itemId||itemId.length>80||typeof price!=='number'||!Number.isFinite(price)||price<0||price>MAX_PRICE)throw new TypeError('单价须为 0 至 1000000000 的数字。');
  prices[itemId]=price;
 }
 return prices;
}
export function parseAuditType(value:unknown):SupplyAuditType{
 if(value===undefined||value===null||value==='')return 'all';
 if(typeof value!=='string'||!supplyAuditTypes.includes(value as SupplyAuditType))throw new TypeError('审计类型无效。');
 return value as SupplyAuditType;
}
export function estimateCost(quantity:number,price:number|null){return price===null?null:Math.round(quantity*price*100)/100;}
const stockLabels:Record<string,string>={inbound:'入库',outbound:'领用出库',adjustment:'盘点调整',archive:'删除物品',metadata:'发放记录'};
/** One Chinese title/detail pair per audit row so both the UI and the API stay consistent. */
export function describeAuditEntry(source:SupplyAuditRow,locale:SupplyLocale='zh'):SupplyAuditEntry{
 const row=localizeSupplyRecordItem(source,locale),t=(key:string,values?:Record<string,string|number>)=>administrationText(locale,key,values);
 if(row.type==='stock'){
  const label=t(stockLabels[row.action]??'库存变动'),sign=(row.quantity??0)>0?'+':'';
  return {...row,title:label,detail:[`${row.itemName||t('未知物品')}${row.quantity===null?'':` ${sign}${row.quantity} ${row.unit}`.trimEnd()}`,row.note].filter(Boolean).join(' · ')};
 }
 if(row.type==='safety')return {...row,title:t('安全库存调整'),detail:t('安全库存调整为 {0}',{'0':row.quantity??0})+(row.itemName?` · ${row.itemName}`:'')};
 if(row.type==='visibility'){
  const title=row.action==='restore_record'?'恢复领用记录':row.action==='purge_record'?'彻底删除领用记录':'删除领用记录';
  return {...row,title:t(title),detail:row.requestId?t('领用单 {0}',{'0':row.requestId}):''};
 }
 return {...row,title:t('拒绝领用'),detail:[row.requestId?t('领用单 {0}',{'0':row.requestId}):'',row.note?t('原因：{0}',{'0':row.note}):''].filter(Boolean).join(' · ')};
}

/** Only a fresh operation ID is accepted; the server owns the reset boundary and scope. */
export function parseStatisticsReset(value:unknown):{id:string}{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('统计归零参数无效。');
 const input=value as Record<string,unknown>;
 if(Object.keys(input).some(key=>key!=='id')||typeof input.id!=='string'||!/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(input.id))throw new TypeError('统计归零参数无效。');
 return {id:input.id};
}
