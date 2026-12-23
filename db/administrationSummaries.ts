import {processingAnchorSql} from './administrationRouting';
import {supplyDisplayItem} from '../features/administration/notificationI18n';
import type {SupplyLocale} from '../features/administration/locale';
import {translatedSupplyRow} from './administrationWarehouses';
export function supplyRequestItem(r:{item_name:string;specification?:string;unit:string;translations_json?:string}){return translatedSupplyRow({name:r.item_name,specification:r.specification??'',unit:r.unit,translations_json:r.translations_json});}
/** Every batch line retains its quantity; labels are bounded before card composition. */
export async function supplySummary(db:D1Database,group:string,requestId:string,locale:SupplyLocale='zh',maxLength=1860){
 const rows=(await db.prepare(`SELECT r.item_name,r.specification,r.quantity,r.unit,r.translations_json FROM administration_request_batch_lines l JOIN administration_requests r ON r.account_group_id=l.account_group_id AND r.id=l.request_id WHERE l.account_group_id=? AND ${processingAnchorSql()}=? ORDER BY l.position`).bind(group,requestId).all<{item_name:string;specification:string;quantity:number;unit:string;translations_json:string}>()).results;
 if(!rows.length)return null;
 const label=(text:string,max:number)=>text.length>max?text.slice(0,max-1)+'…':text;
 const items=rows.map(r=>({...supplyDisplayItem(supplyRequestItem(r),locale),quantity:r.quantity}));
 let nameLimit=36,specificationLimit=24;
 const render=()=>items.map((item,i)=>`${i+1}. ${label(item.name,nameLimit)}${item.specification&&specificationLimit?' · '+label(item.specification,specificationLimit):''}：${item.quantity} ${item.unit}`).join('\n');
 let summary=render();
 // Reserve space for the actual response title, reason and hint. Keep every quantity and unit.
 for(const [field,floor] of [['specification',8],['name',12],['specification',0],['name',1]] as const){
  while(summary.length>maxLength&&(field==='name'?nameLimit:specificationLimit)>floor){
   if(field==='name')nameLimit--;else specificationLimit--;summary=render();
  }
 }
 if(summary.length>maxLength)throw new TypeError('Supply summary exceeds its message budget');
 return summary;
}
