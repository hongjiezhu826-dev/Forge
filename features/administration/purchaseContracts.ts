import {parseSupplyItemType,type SupplyItemType} from './routingContracts';
export type PurchaseInput={id:string;quantity:number;note:string}&({kind:'out_of_stock';itemId:string}|{kind:'new_item';itemType?:SupplyItemType;name:string;specification:string;unit:string});
export function parsePurchaseInput(value:unknown):PurchaseInput{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('采购需求格式无效。');
 const v=value as Record<string,unknown>,known=v.kind==='out_of_stock',keys=known?['id','kind','itemId','quantity','note']:['id','kind','name','specification','unit','quantity','note','itemType'];
 if(Object.keys(v).some(k=>!keys.includes(k))||!known&&v.kind!=='new_item'||typeof v.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(v.id)||typeof v.quantity!=='number'||!Number.isInteger(v.quantity)||v.quantity<1||v.quantity>9999)throw new TypeError('采购需求或数量无效。');
 const text=(key:string,max:number,required=false)=>{const s=v[key]??'';if(typeof s!=='string'||s.length>max||/[\u0000-\u001f\u007f]/u.test(s)||required&&!s.trim())throw new TypeError('请检查物品信息。');return s.trim();};
 const base={id:v.id,quantity:v.quantity,note:text('note',300)};
 return known?{...base,kind:'out_of_stock',itemId:text('itemId',80,true)}:{...base,kind:'new_item',...(Object.hasOwn(v,'itemType')?{itemType:parseSupplyItemType(v.itemType)}:{}),name:text('name',120,true),specification:text('specification',120),unit:text('unit',20,true)};
}
