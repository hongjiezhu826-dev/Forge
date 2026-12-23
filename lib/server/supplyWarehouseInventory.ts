import {FeishuError,tenantToken,type FeishuConfig} from './feishuClient';
import type {SupplySettings} from '../../db/administration';
import {withSupplyTranslations,translateSupplyText,type SupplyItemTranslations} from '../../features/administration/locale';

export type SourceSupplyItem={recordId:string;code:string;name:string;specification:string;category:string;unit:string;sourceStock:number;stockQuantity:number|null;safetyStock:number;translations:SupplyItemTranslations};
function text(value:unknown):string {
 if(value===null||value===undefined)return '';
 if(typeof value==='string')return value.trim();
 if(Array.isArray(value))return value.map(v=>typeof v==='string'?v:typeof v==='object'&&v&&'text' in v?String(v.text):'').join('').trim();
 return '';
}
function number(value:unknown):number|null {
 if(value&&typeof value==='object'&&!Array.isArray(value)&&'value' in value)value=(value as {value:unknown}).value;
 if(Array.isArray(value)&&value.length===1)value=value[0];
 if(value===null||value===undefined||value==='')return null;
 const n=typeof value==='number'?value:typeof value==='string'&&/^-?\d+$/u.test(value.trim())?Number(value):NaN;
 return Number.isSafeInteger(n)&&Math.abs(n)<=99999999?n:null;
}
/** Prefer the Chinese part of existing bilingual material data; keep original Thai as its explicit translation. */
function material(value:string){
 const lines=value.split(/\r?\n|\s+\/\s+/u).map(v=>v.trim()).filter(Boolean),chinese=lines.filter(v=>/[\u3400-\u9fff]/u.test(v)),thai=lines.filter(v=>/[\u0e00-\u0e7f]/u.test(v));
 return {canonical:chinese.at(-1)??lines.at(-1)??'',thai:thai.join(' ')};
}
export function normalizeSourceSupply(record:{record_id?:unknown;fields?:Record<string,unknown>},settings:SupplySettings):SourceSupplyItem|null {
 const mapping=settings.fieldMapping?.inventory;if(!mapping)throw new FeishuError('BASE_MAPPING_INVALID');
 const fields=record.fields??{},code=text(fields[mapping.code]),sourceName=text(fields[mapping.name]),sourceUnit=text(fields[mapping.unit]);
 if(!code&&!sourceName&&!sourceUnit)return null;
 if(typeof record.record_id!=='string'||!/^rec[A-Za-z0-9]{3,80}$/u.test(record.record_id)||!code||!sourceName||!sourceUnit)throw new FeishuError('BASE_INVENTORY_INVALID');
 const values={name:material(sourceName),unit:material(sourceUnit),specification:material(text(fields[mapping.specification])),category:material(text(fields[mapping.category]))};
 const sourceStock=number(fields[mapping.remaining]);if(sourceStock===null)throw new FeishuError('BASE_INVENTORY_BALANCE_INVALID');
 const item={name:values.name.canonical,specification:values.specification.canonical,category:values.category.canonical,unit:values.unit.canonical};
 if(item.name.length>200||item.specification.length>240||item.category.length>80||item.unit.length>40)throw new FeishuError('BASE_INVENTORY_INVALID');
 const originals={name:sourceName,unit:sourceUnit,specification:text(fields[mapping.specification]),category:text(fields[mapping.category])};
 const th=Object.fromEntries(Object.entries(values).flatMap(([k,v])=>{const original=originals[k as keyof typeof originals],known=translateSupplyText(original,'th');return known!==original?[[k,known]]:v.thai?[[k,v.thai]]:[];}));
 return {...withSupplyTranslations({...item,translations:{th}}),recordId:record.record_id,code,sourceStock,stockQuantity:sourceStock<0?null:sourceStock,safetyStock:number(fields[mapping.safety])??0};
}
/** Only required inventory columns leave Feishu. A partial page never becomes an inventory snapshot. */
export async function readLinkedSupplyInventory(settings:SupplySettings,config:FeishuConfig):Promise<SourceSupplyItem[]> {
 if(settings.ledgerKind!=='linked'||settings.warehouseId!=='th'||settings.account_group_id!==config.groupId||settings.app_id!==config.appId||settings.tenant_key!==config.tenantKey||!settings.inventoryTableId)throw new FeishuError('BASE_WAREHOUSE_INVALID');
 const mapping=settings.fieldMapping?.inventory;if(!mapping)throw new FeishuError('BASE_MAPPING_INVALID');
 const fieldNames=[...new Set(['code','name','unit','specification','category','remaining','safety'].map(k=>mapping[k]).filter(Boolean))];
 const token=await tenantToken(config),items:SourceSupplyItem[]=[],seen=new Set<string>(),pages=new Set<string>();let page='';
 for(let count=0;count<10;count++){
  const path=`https://open.feishu.cn/open-apis/bitable/v1/apps/${encodeURIComponent(settings.base_app_token)}/tables/${encodeURIComponent(settings.inventoryTableId)}/records/search?page_size=500${page?'&page_token='+encodeURIComponent(page):''}`;
  let response:Response;try{response=await fetch(path,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({field_names:fieldNames}),redirect:'manual',signal:AbortSignal.timeout(12000)});}catch{throw new FeishuError('BASE_NETWORK',true);}
  const result=await response.json().catch(()=>null) as {code?:number;data?:{items?:{record_id:string;fields:Record<string,unknown>}[];has_more?:boolean;page_token?:string}}|null;
  if(!response.ok||result?.code!==0)throw new FeishuError(`BASE_${result?.code??response.status}`,response.status>=500||response.status===429);
  if(!Array.isArray(result.data?.items)||typeof result.data.has_more!=='boolean')throw new FeishuError('BASE_RESPONSE_UNKNOWN',true);
  for(const row of result.data.items){const item=normalizeSourceSupply(row,settings);if(!item)continue;if(seen.has(item.recordId))throw new FeishuError('BASE_INVENTORY_DUPLICATE');seen.add(item.recordId);items.push(item);}
  if(items.length>500)throw new FeishuError('BASE_INVENTORY_LIMIT');
  if(!result.data.has_more)return items;
  page=result.data.page_token??'';if(!page||pages.has(page))throw new FeishuError('BASE_PAGINATION_INVALID');pages.add(page);
 }
 throw new FeishuError('BASE_PAGINATION_LIMIT');
}
