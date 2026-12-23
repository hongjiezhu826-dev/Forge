import { dispatchSupplyAcknowledgments, dispatchSupplyRejections, dispatchSupplyFulfillments } from './administrationAcknowledgments';
import {supplySummary} from './administrationSummaries';
import {dispatchStockDeliveries} from './administrationStockDeliveries';
import {dispatchStockAlerts} from './administrationStockAlerts';
import {dispatchPurchaseRequests} from './administrationPurchases';
import {dispatchPurchaseDecisions} from './administrationPurchaseReviews';
import { FeishuError, sendFeishuCard, type FeishuCard, type FeishuConfig, type FeishuMutationGuard } from '../lib/server/feishuClient';
import { writeSupplyWarehouseLedger as writeSupplyLedger } from '../lib/server/supplyWarehouseLedger';
import type { SupplyRecord } from '../features/administration/contracts';
import { readSupplySettings, recipientAvailable, RECORD_COLUMNS, type SupplySettings } from './administration';
import {normalizeSupplyLocale,type SupplyLocale} from '../features/administration/locale';
import {supplyClaimNotice,supplyWords} from '../features/administration/notificationI18n';
import {translatedSupplyRow} from './administrationWarehouses';
import {isFeishuNotificationMuted} from './feishuNotificationMute';
type Delivery={account_group_id:string;id:string;request_id:string;channel:'notification'|'ledger';status:string;attempts:number;first_attempt_at:string;destination_json:string};
type Options={requestId?:string;groupId?:string;send?:(card:FeishuCard,config:FeishuConfig,guard?:FeishuMutationGuard)=>Promise<{messageId:string}>;base?:typeof writeSupplyLedger};
export async function dispatchSupplyDeliveries(db:D1Database,config:FeishuConfig|null,options:Options={}){
 if(!config)return {sent:0};const now=new Date().toISOString(),args:(string|number)[]=[config.groupId,now,now];
 const filter=options.requestId&&options.groupId?' AND request_id=? AND account_group_id=?':'';if(filter)args.push(options.requestId!,options.groupId!);
 const pending=await db.prepare(`SELECT * FROM administration_deliveries WHERE account_group_id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))${filter} ORDER BY created_at,id LIMIT 12`).bind(...args).all<Delivery>();
 let sent=0;
 for(const row of pending.results){
  const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
  const claim=await db.prepare(`UPDATE administration_deliveries SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=? WHERE account_group_id=? AND id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))`).bind(lease,until,started,started,row.account_group_id,row.id,started,started).run();
  if(!claim.meta.changes)continue;
  try{
   const destination=JSON.parse(row.destination_json) as SupplySettings&{locale?:SupplyLocale};
   const assertRecipientUnmuted=async()=>{
    if(row.channel==='notification'&&await isFeishuNotificationMuted(db,row.account_group_id,{
     userId:destination.recipient_user_id,openId:destination.recipient_open_id,
    }))throw new FeishuError('RECIPIENT_MUTED');
   };
   await assertRecipientUnmuted();
   const retryWindow=row.channel==='notification'?50*60000:23*3600000;
   if(row.first_attempt_at&&Date.now()-Date.parse(row.first_attempt_at)>retryWindow)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
   const request=await db.prepare('SELECT warehouse_id,handler_kind FROM administration_requests WHERE account_group_id=? AND id=?').bind(row.account_group_id,row.request_id).first<{warehouse_id:'cn'|'th';handler_kind:'office'|'it'}>();
   if(!request)throw new FeishuError('REQUEST_MISSING');
   const guard=async()=>{
    const held=await db.prepare(`SELECT 1 FROM administration_deliveries d JOIN account_groups g ON g.id=d.account_group_id AND g.status='active' WHERE d.account_group_id=? AND d.id=? AND d.lease_token=? AND d.status='sending' AND d.lease_until>? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`).bind(row.account_group_id,row.id,lease,new Date().toISOString()).first();
    if(!held)throw new FeishuError('DESTINATION_UNAVAILABLE');
    if(destination.app_id!==config.appId||destination.tenant_key!==config.tenantKey)throw new FeishuError('APPLICATION_CHANGED');
    const current=await readSupplySettings(db,row.account_group_id,request.warehouse_id,request.handler_kind);
    if((destination.warehouseId??'cn')!==request.warehouse_id)throw new FeishuError('WAREHOUSE_CHANGED');
    if(row.channel==='notification'&&(!current||current.recipient_open_id!==destination.recipient_open_id||current.recipient_user_id!==destination.recipient_user_id||current.recipient_employee_id!==destination.recipient_employee_id||!await recipientAvailable(db,destination,config)))throw new FeishuError('RECIPIENT_CHANGED');
    if(row.channel==='notification'&&await db.prepare('SELECT 1 FROM administration_rejection_lines WHERE account_group_id=? AND request_id=?').bind(row.account_group_id,row.request_id).first())throw new FeishuError('REQUEST_REJECTED');
    if(row.channel==='ledger'&&(!current||current.base_app_token!==destination.base_app_token||current.base_table_id!==destination.base_table_id||(destination.warehouseVersion!==undefined&&current.warehouseVersion!==destination.warehouseVersion)))throw new FeishuError('LEDGER_CHANGED');
    await assertRecipientUnmuted();
   };
   await guard();
   const record=await db.prepare(`SELECT ${RECORD_COLUMNS},(SELECT source_record_id FROM administration_items i WHERE i.account_group_id=r.account_group_id AND i.id=r.item_id AND i.warehouse_id=r.warehouse_id) AS sourceRecordId FROM administration_requests r WHERE r.account_group_id=? AND r.id=?`).bind(row.account_group_id,row.request_id).first<SupplyRecord&{sourceRecordId:string}>();
   if(!record)throw new FeishuError('REQUEST_MISSING');
   let externalId:string;
   if(row.channel==='notification'){
    const locale=normalizeSupplyLocale(destination.locale),w=supplyWords(locale),summary=await supplySummary(db,row.account_group_id,row.request_id,locale);
    const detail=supplyClaimNotice(locale,translatedSupplyRow(record),summary,record.applicationId||row.request_id);
    externalId=(await (options.send??sendFeishuCard)({openId:destination.recipient_open_id,uuid:row.id,title:w.claimTitle,buttonLabel:w.open,detail,detailLimit:4000,path:`/administration?tab=records&warehouseId=${request.warehouse_id}`,actions:[{text:w.all,value:{action:'supply-fulfill-all',requestId:row.request_id,deliveryId:row.id}},{text:w.adjust,value:{action:'supply-fulfill-open',requestId:row.request_id,deliveryId:row.id}},{text:w.reject,value:{action:'supply-reject-open',requestId:row.request_id,deliveryId:row.id}}]},config,guard)).messageId;
   }else{
    const ledgerGuard=async()=>{
     await guard();
     if(destination.ledgerKind==='linked'&&!await db.prepare('SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND warehouse_id=? AND source_record_id=?').bind(row.account_group_id,record.itemId,request.warehouse_id,record.sourceRecordId).first())throw new FeishuError('BASE_ITEM_SOURCE_CHANGED');
    };
    externalId=(await (options.base??writeSupplyLedger)(record,destination,config,ledgerGuard)).recordId;
   }
   await db.prepare("UPDATE administration_deliveries SET status='sent',external_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(externalId,new Date().toISOString(),row.account_group_id,row.id,lease).run();sent++;
  }catch(error){
   const retryable=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError))&&row.attempts<7;
   const delay=Math.min(60*1000*2**row.attempts,30*60*1000);
   await db.prepare(`UPDATE administration_deliveries SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'`).bind(retryable?'pending':'failed',new Date(Date.now()+delay).toISOString(),error instanceof FeishuError?error.code:'DELIVERY_ERROR',new Date().toISOString(),row.account_group_id,row.id,lease).run();
  }
 }
 const acknowledgments=await dispatchSupplyAcknowledgments(db,config,{requestId:options.requestId,groupId:options.groupId});
 const rejections=await dispatchSupplyRejections(db,config,{requestId:options.requestId,groupId:options.groupId});
 const fulfillments=await dispatchSupplyFulfillments(db,config,{requestId:options.requestId,groupId:options.groupId});
 const inbound=options.requestId?{sent:0}:await dispatchStockDeliveries(db,config);
 const purchases=options.requestId?{sent:0}:await dispatchPurchaseRequests(db,config,{send:options.send});
 const purchaseResults=options.requestId?{sent:0}:await dispatchPurchaseDecisions(db,config);
 const alerts=await dispatchStockAlerts(db,config,{send:options.send});return {sent:sent+acknowledgments.sent+rejections.sent+fulfillments.sent+inbound.sent+alerts.sent+purchases.sent+purchaseResults.sent};
}
