import {parseBatchClaim,type SupplyBatchClaim} from '../../features/administration/batchContracts';
import type {SupplyItem} from '../../features/administration/contracts';
export const MAX_CART_LINES=20;
export const MAX_LINE_QUANTITY=9999;
/** A draft line. Quantity stays a string so an empty input is not silently coerced to zero. */
export type CartLine={itemId:string;name:string;specification:string;unit:string;available:number|null;itemVersion:number;stockVersion:number;quantity:string};
export type AddCartLineResult={lines:CartLine[];status:'added'|'existing'|'limit'|'unavailable'};
export function cartLineFromItem(item:SupplyItem):CartLine|null{
 if(item.stockQuantity===null||item.stockQuantity<1)return null;
 return {itemId:item.id,name:item.name,specification:item.specification,unit:item.unit,available:item.stockQuantity,itemVersion:item.version,stockVersion:item.stockVersion,quantity:'1'};
}
export function addCartLine(lines:CartLine[],item:SupplyItem):AddCartLineResult{
 if(lines.some(line=>line.itemId===item.id))return {lines,status:'existing'};
 const line=cartLineFromItem(item);
 if(!line)return {lines,status:'unavailable'};
 if(lines.length>=MAX_CART_LINES)return {lines,status:'limit'};
 return {lines:[...lines,line],status:'added'};
}
export function syncCartLines(lines:CartLine[],items:SupplyItem[]):CartLine[]{
 const byId=new Map(items.map(item=>[item.id,item]));
 let changed=false;
 const next=lines.flatMap(line=>{
  const item=byId.get(line.itemId);
  if(!item){changed=true;return [];}
  const updated:CartLine={...line,name:item.name,specification:item.specification,unit:item.unit,available:item.stockQuantity,itemVersion:item.version,stockVersion:item.stockVersion};
  if(updated.name!==line.name||updated.specification!==line.specification||updated.unit!==line.unit||updated.available!==line.available||updated.itemVersion!==line.itemVersion||updated.stockVersion!==line.stockVersion)changed=true;
  return [updated];
 });
 return changed?next:lines;
}
export function updateCartQuantity(lines:CartLine[],itemId:string,quantity:string):CartLine[]{
 return lines.map(line=>line.itemId===itemId?{...line,quantity}:line);
}
export function removeCartLine(lines:CartLine[],itemId:string):CartLine[]{
 return lines.filter(line=>line.itemId!==itemId);
}
export function cartTotalQuantity(lines:CartLine[]):number{
 return lines.reduce((total,line)=>total+(/^[1-9]\d*$/.test(line.quantity)?Number(line.quantity):0),0);
}
export function lineMaxQuantity(line:CartLine){return Math.min(MAX_LINE_QUANTITY,line.available??0);}
export function cartLineInvalidReason(line:CartLine,items:SupplyItem[]):string{
 const item=items.find(candidate=>candidate.id===line.itemId);
 if(!item)return '物品已不在清单中，请移除后重试。';
 if(!/^[1-9]\d*$/.test(line.quantity))return '请填写 1 至 9999 的整数数量。';
 const quantity=Number(line.quantity);
 if(quantity<1||quantity>MAX_LINE_QUANTITY)return '请填写 1 至 9999 的整数数量。';
 if(item.version!==line.itemVersion||item.stockVersion!==line.stockVersion)return '物品信息已更新，请重新加载清单后重新选择。';
 const available=item.stockQuantity;
 if(available===null)return '该物品剩余量待维护，暂不可领用。';
 if(quantity>available)return `仅剩 ${available} ${item.unit}，请调整数量。`;
 return '';
}
/** Validate every draft line against the latest client snapshot before one atomic batch request. */
export function validateCartLines(lines:CartLine[],items:SupplyItem[]):{ok:true;quantities:{itemId:string;itemVersion:number;quantity:number}[]}|{ok:false;message:string}{
 if(lines.length===0)return {ok:false,message:'请先选择要领用的物品。'};
 if(lines.length>MAX_CART_LINES)return {ok:false,message:`一次最多领用 ${MAX_CART_LINES} 种物品。`};
 const quantities:{itemId:string;itemVersion:number;quantity:number}[]=[];
 for(const line of lines){
  const reason=cartLineInvalidReason(line,items);
  if(reason)return {ok:false,message:`${line.name}：${reason}`};
  quantities.push({itemId:line.itemId,itemVersion:line.itemVersion,quantity:Number(line.quantity)});
 }
 return {ok:true,quantities};
}
export function buildBatchPayload(id:string,lines:CartLine[],note:string):SupplyBatchClaim{
 return parseBatchClaim({id,note,items:lines.map(line=>({itemId:line.itemId,itemVersion:line.itemVersion,quantity:Number(line.quantity)}))});
}
export function shortApplicationId(value:string){return value.length>12?`${value.slice(0,8)}…${value.slice(-4)}`:value;}
