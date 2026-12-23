import type {SupplyItem} from './contracts';
import {arrivalTime,MAX_STOCK,mutationUuid} from './stockContracts';

export type ImportItemInput={id:string;name:string;specification:string;category:string;unit:string;stockQuantity:number;safetyStock:number;occurredAt:string};
export type ImportItemResult={item:SupplyItem;replayed:boolean};
export function supplyIdentity(item:Pick<SupplyItem,'name'|'specification'|'unit'>){return JSON.stringify([item.name.trim(),item.specification.trim(),item.unit.trim()]);}
export function parseImportItem(input:unknown,now=new Date()):ImportItemInput{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new TypeError('导入行格式无效。');
 const row=input as Record<string,unknown>,allowed=['id','name','specification','category','unit','stockQuantity','safetyStock','occurredAt'];
 if(Object.keys(row).some(key=>!allowed.includes(key)))throw new TypeError('导入行包含未知字段。');
 const text=(key:string,max:number,required=false)=>{if(typeof row[key]!=='string')throw new TypeError('文字字段格式无效。');const value=(row[key] as string).trim();if(value.length>max||(required&&!value))throw new TypeError(`${{name:'物品名称',specification:'规格',category:'分类',unit:'单位'}[key]??key}${required?'必填且':''}不能超过 ${max} 字。`);return value;};
 const quantity=(key:string,label:string)=>{const value=row[key];if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>MAX_STOCK)throw new TypeError(`${label}须为 0 至 ${MAX_STOCK} 的整数。`);return value as number;};
 return {id:mutationUuid(row.id),name:text('name',100,true),specification:text('specification',120),category:text('category',40),unit:text('unit',12,true),stockQuantity:quantity('stockQuantity','初始库存'),safetyStock:quantity('safetyStock','安全库存'),occurredAt:arrivalTime(row.occurredAt,now)};
}
