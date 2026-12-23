import {supplyCardContext,acceptSupplyAcknowledgment} from './administrationAcknowledgments';
import {rejectSupply,supplyRejectionForm} from './administrationRejections';
import {fulfillSupplyForCard,fulfillSupplyCardBatch,supplyError,visibleRecordSql} from './administration';
import {buildFeishuCard,type FeishuConfig} from '../lib/server/feishuClient';
import type {AnyCallbackOutcome} from './feishuCallbacks';
import {localizeSupplyRecordItem} from '../features/administration/locale';
import {supplyWords} from '../features/administration/notificationI18n';
import {processingAnchorSql} from './administrationRouting';
import {translatedSupplyRow} from './administrationWarehouses';

export const SUPPLY_PROCESS_ACTIONS=['supply-acknowledge','supply-reject-open','supply-reject-back','supply-reject-submit','supply-fulfill-open','supply-fulfill-submit','supply-fulfill-all'] as const;
export const isSupplyProcessAction=(value:unknown)=>typeof value==='string'&&(SUPPLY_PROCESS_ACTIONS as readonly string[]).includes(value);
type CardLine={id:string;itemName:string;quantity:number;unit:string;status:string;issued:number|null;translations_json:string};
async function cardLines(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>){
 const context=await supplyCardContext(db,config,openId,value);
 await db.batch(context.checks);
 const rows=(await db.prepare(`SELECT r.id,r.item_name itemName,r.quantity,r.unit,r.translations_json,
 CASE WHEN EXISTS(SELECT 1 FROM administration_rejection_lines j WHERE j.account_group_id=r.account_group_id AND j.request_id=r.id) THEN 'rejected' ELSE r.status END status,
 (SELECT json_extract(m.request_json,'$.issued') FROM administration_stock_movements m WHERE m.account_group_id=r.account_group_id AND json_extract(m.request_json,'$.requestId')=r.id AND json_extract(m.request_json,'$.action')='fulfill_partial_issue' LIMIT 1) issued
 FROM administration_requests r WHERE r.account_group_id=? AND ${visibleRecordSql} AND ${processingAnchorSql()}=? ORDER BY r.created_at,r.id LIMIT 21`)
 .bind(config.groupId,value.requestId).all<CardLine>()).results;
 if(!rows.length||rows.length>20)throw supplyError('SUPPLY_CARD_CONFLICT','申请状态已变化，请重新打开领用记录。');
 await db.batch(context.checks);
 return {rows:rows.map(row=>localizeSupplyRecordItem(translatedSupplyRow(row),context.locale)),locale:context.locale,warehouseId:context.r.warehouse_id??'cn'};
}
const actionValue=(action:string,value:Record<string,unknown>)=>({action,requestId:value.requestId as string,deliveryId:value.deliveryId as string});
export async function supplyProcessingCard(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>){
 const {rows,locale,warehouseId}=await cardLines(db,config,openId,value),pending=rows.some(row=>row.status==='pending'),w=supplyWords(locale);
 const quantities=rows.map(row=>` · ${row.quantity} ${row.unit} · ${row.status==='rejected'?w.rejectedStatus:row.status==='pending'?w.pending:row.issued===0?`${w.unissued} 0/${row.quantity}，${w.ended}，${w.returnedShort} ${row.quantity} ${row.unit}`:`${w.done} ${row.issued??row.quantity}/${row.quantity}${row.issued!==null?`，${w.returnedShort} ${row.quantity-row.issued} ${row.unit}`:''}`}`);
 const footer=`\n${w.applicationId}：${value.requestId}`,nameBudget=4000-footer.length-(rows.length-1)-quantities.reduce((sum,text)=>sum+text.length,0);
 if(nameBudget<rows.length)throw supplyError('SUPPLY_CARD_CONFLICT','申请明细过长，请打开领用记录查看。');
 const nameLimit=Math.min(60,Math.floor(nameBudget/rows.length));
 const detail=rows.map((row,index)=>`${row.itemName.length>nameLimit?row.itemName.slice(0,nameLimit-1)+'…':row.itemName}${quantities[index]}`).join('\n')+footer;
 const actions=pending?[{text:w.all,value:actionValue('supply-fulfill-all',value)},{text:w.adjust,value:actionValue('supply-fulfill-open',value)}]:[];
 if(rows.every(row=>row.status==='pending'))actions.push({text:w.reject,value:actionValue('supply-reject-open',value)});
 return buildFeishuCard({title:w.processingTitle,buttonLabel:w.open,detail,detailLimit:4000,path:`/administration?tab=records&warehouseId=${warehouseId}`,actions},config);
}
async function fulfillmentForm(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>){
 const {rows,locale,warehouseId}=await cardLines(db,config,openId,value),lines=rows.filter(row=>row.status==='pending'),w=supplyWords(locale);
 if(!lines.length)return supplyProcessingCard(db,config,openId,value);
 return buildFeishuCard({title:w.fulfillTitle,buttonLabel:w.open,detail:w.fulfillHelp,path:`/administration?tab=records&warehouseId=${warehouseId}`,
 actions:[{text:w.back,value:actionValue('supply-reject-back',value)}],
 supplyFulfillmentForm:{value:actionValue('supply-fulfill-submit',value),lines,labels:{choose:w.chooseItem,requested:w.requestedShort,quantity:w.issued,placeholder:w.fulfillPlaceholder,confirm:w.fulfillConfirm}}},config);
}
/** Called only after the public ingress verifies the callback app, tenant and operator. */
export async function handleSupplyCardAction(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>,rawForm:unknown):Promise<AnyCallbackOutcome>{
 const {locale,r}=await supplyCardContext(db,config,openId,value),w=supplyWords(locale);
 const parsed=typeof rawForm==='string'?JSON.parse(rawForm):rawForm;
 const form=parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Record<string,unknown>:{};
 if(value.action==='supply-fulfill-all'){const result=await fulfillSupplyCardBatch(db,config,openId,value);return {kind:'toast',type:'success',content:result.replayed?w.toastAllReplay:w.toastAll,card:await supplyProcessingCard(db,config,openId,value)};}
 if(value.action==='supply-reject-open')return {kind:'toast',type:'success',content:w.toastReason,card:await supplyRejectionForm(db,config,openId,value)};
 if(value.action==='supply-reject-back')return {kind:'toast',type:'success',content:w.toastBack,card:await supplyProcessingCard(db,config,openId,value)};
 if(value.action==='supply-fulfill-open')return {kind:'toast',type:'success',content:w.toastQuantity,card:await fulfillmentForm(db,config,openId,value)};
 if(value.action==='supply-reject-submit'){
  const result=await rejectSupply(db,config,openId,value,form.reason||value.reason);
  return {kind:'toast',type:'success',content:result.status==='sent'?w.toastRejectedSent:w.toastRejectedPending,card:buildFeishuCard({title:w.rejectedTitle,buttonLabel:w.open,detail:result.detail,detailLimit:4000,path:`/administration?tab=records&warehouseId=${r.warehouse_id??'cn'}`},config)};
 }
 if(value.action==='supply-fulfill-submit'){
  if(typeof form.lineId!=='string'||typeof form.quantity!=='string'||!/^\d{1,4}$/.test(form.quantity.trim()))throw supplyError('SUPPLY_FULFILL_QUANTITY',w.invalidQuantity,400);
  const quantity=Number(form.quantity.trim());
  await fulfillSupplyForCard(db,config,openId,value,form.lineId,quantity);
  return {kind:'toast',type:'success',content:quantity===0?w.toastZero:w.toastIssued,card:await supplyProcessingCard(db,config,openId,value)};
 }
 const acknowledgment=await acceptSupplyAcknowledgment(db,config,openId,value);
 return {kind:'toast',type:'success',content:acknowledgment.status==='sent'?w.toastAckSent:w.toastAckPending,card:await supplyProcessingCard(db,config,openId,value)};
}
