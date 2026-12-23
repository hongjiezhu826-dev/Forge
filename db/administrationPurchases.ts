import {parsePurchaseInput} from '../features/administration/purchaseContracts';
import {readSupplySettings,recipientAvailable,supplyRecipientIdentityGuard,supplyError,type SupplySettings} from './administration';
import {tenantTransactionCheck} from './tenantTransactions';
import {FeishuError,sendFeishuCard,type FeishuConfig} from '../lib/server/feishuClient';
import {supplyNotificationDestination} from './administrationPreferences';
import {normalizeSupplyLocale,type SupplyLocale,type SupplyItemTranslations} from '../features/administration/locale';
import {supplyPurchaseNotice,supplyWords} from '../features/administration/notificationI18n';
import {supplySettingsGuard,translatedSupplyRow} from './administrationWarehouses';
import {legacyBotRequesterAvailable} from './administrationAcknowledgments';
import {isFeishuNotificationMuted} from './feishuNotificationMute';

import {supplyPurchaseHandlerKind,type SupplyItemType,type SupplyHandlerKind} from '../features/administration/routingContracts';
type Principal={id:string;employeeId:string;name:string;username:string;locale?:SupplyLocale;warehouseId?:'cn'|'th'};
type Commit=(statements:D1PreparedStatement[],checks?:D1PreparedStatement[])=>Promise<unknown>;
type Row={id:string;actor_id:string;request_json:string;destination_json:string;notice_text:string;status:string;attempts:number;created_at:string;first_attempt_at:string;warehouse_id:'cn'|'th';handler_kind:SupplyHandlerKind};
const conflict=()=>supplyError('SUPPLY_PURCHASE_CONFLICT','物品或需求已变化，请重新打开领用卡片。',409);
const result=(r:Row,duplicate:boolean)=>({id:r.id,status:r.status,duplicate});
async function sha256(text:string){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function requestSupplyPurchase(db:D1Database,config:FeishuConfig|null,group:string,p:Principal,raw:unknown,commit:Commit){
 const input=parsePurchaseInput(raw),encoded=JSON.stringify(input),warehouseId=p.warehouseId??'cn';
 const payloadHash=await sha256(encoded);
 async function savedSubmission(){
  const row=await db.prepare(`SELECT r.*,s.payload_hash FROM administration_purchase_submissions s
   JOIN administration_purchase_requests r ON r.account_group_id=s.account_group_id AND r.id=s.request_id
   WHERE s.account_group_id=? AND s.submission_id=?`).bind(group,input.id).first<Row&{payload_hash:string}>();
  if(!row)return null;
  const samePayload=row.id===input.id?row.request_json===encoded:row.payload_hash===payloadHash;
  if(row.actor_id!==p.id||row.warehouse_id!==warehouseId||!samePayload)throw conflict();
  return row;
 }
 // Authorize before looking up outcomes, including requests originally folded into another purchase.
 await commit([]);
 const prior=await savedSubmission();
 if(prior)return result(prior,true);

 try{
  const checks=[tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_purchase_submissions WHERE account_group_id=? AND submission_id=?)',group,input.id)];
  let itemType:SupplyItemType|undefined=input.kind==='new_item'?input.itemType:undefined;
  let name:string,specification:string,unit:string,itemKey:string,translations:SupplyItemTranslations|undefined;
  if(input.kind==='out_of_stock'){
   const item=await db.prepare('SELECT item_type,name,specification,unit,translations_json,version,stock_quantity,enabled FROM administration_items WHERE account_group_id=? AND id=? AND warehouse_id=?').bind(group,input.itemId,warehouseId).first<{item_type:SupplyItemType;name:string;specification:string;unit:string;translations_json:string;version:number;stock_quantity:number|null;enabled:number}>();
   if(!item||!item.enabled||item.stock_quantity!==0)throw conflict();
   ({name,specification,unit}=item);itemType=item.item_type;translations=translatedSupplyRow(item).translations;itemKey=input.itemId;
   checks.push(tenantTransactionCheck(db,'EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND warehouse_id=? AND version=? AND enabled=1 AND stock_quantity=0)',group,input.itemId,warehouseId,item.version));
  }else{({name,specification,unit}=input);itemKey=JSON.stringify([name.toLocaleLowerCase(),specification.toLocaleLowerCase(),unit]);}
  const handlerKind=supplyPurchaseHandlerKind(itemType,warehouseId),s=await readSupplySettings(db,group,warehouseId,handlerKind);
  if(!config||config.groupId!==group||!s||!await recipientAvailable(db,s,config))throw supplyError('SUPPLY_PURCHASE_UNAVAILABLE','该类物资的处理人尚未配置，请联系管理员。',409);
  const settingsGuard=supplySettingsGuard(s),recipientGuard=supplyRecipientIdentityGuard(s);
  checks.push(tenantTransactionCheck(db,settingsGuard.sql,...settingsGuard.bindings),tenantTransactionCheck(db,recipientGuard.sql,...recipientGuard.bindings));
  const now=new Date().toISOString(),day=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const key=await sha256(JSON.stringify([p.id,input.kind,itemKey,input.quantity,input.note,day,s.recipient_open_id,s.recipient_user_id,s.recipient_employee_id,s.app_id,s.tenant_key,...(warehouseId==='cn'?[]:[warehouseId]),...(handlerKind==='it'?['it']:[])]));
  const itemSnapshot={name,specification,unit,...(translations?{translations}:{})};
  const captured=await supplyNotificationDestination(db,s),destination=JSON.stringify({...captured,requester:p,itemSnapshot});
  const notice=supplyPurchaseNotice(captured.locale,input.kind,itemSnapshot,input.quantity,p.name,p.username,input.note);
  const purchase=db.prepare(`INSERT INTO administration_purchase_requests(account_group_id,id,actor_id,warehouse_id,handler_kind,request_key,request_json,notice_text,destination_json,status,available_at,created_at,updated_at)
   VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?,?) ON CONFLICT(account_group_id,request_key) DO NOTHING`)
   .bind(group,input.id,p.id,warehouseId,handlerKind,key,encoded,notice,destination,now,now,now);
  // New orders register their own UUID via the database trigger. Record every other accepted UUID here.
  const alias=db.prepare(`INSERT INTO administration_purchase_submissions(account_group_id,submission_id,request_id,payload_hash)
   SELECT account_group_id,?,id,? FROM administration_purchase_requests
   WHERE account_group_id=? AND request_key=? AND actor_id=? AND warehouse_id=? AND id<>?`)
   .bind(input.id,payloadHash,group,key,p.id,warehouseId,input.id);
  await commit([purchase,alias],checks);
 }catch(error){
  // A concurrent submission may have won just before the guard or configuration changed.
  await commit([]);
  const winner=await savedSubmission();
  if(winner)return result(winner,true);
  if(error instanceof Error&&/UNIQUE constraint/u.test(error.message))throw conflict();
  throw error;
 }
 const row=await savedSubmission();
 if(!row)throw new Error('Purchase submission not found after commit');
 return result(row,row.id!==input.id);
}

/** A durable notification to the configured administrator; no stock or claim mutation. */
export async function dispatchPurchaseRequests(db:D1Database,config:FeishuConfig|null,options:{id?:string;send?:typeof sendFeishuCard}={}){
 if(!config)return {sent:0};const now=new Date().toISOString();
 await db.prepare(`UPDATE administration_purchase_requests SET status='failed',error_code='ATTEMPTS_EXHAUSTED',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND attempts>=8 AND (status='pending' OR (status='sending' AND lease_until<?))`).bind(now,config.groupId,now).run();
 const args=[config.groupId,now,now];if(options.id)args.push(options.id);
 const rows=(await db.prepare(`SELECT * FROM administration_purchase_requests WHERE account_group_id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))${options.id?' AND id=?':''} ORDER BY created_at,id LIMIT 12`).bind(...args).all<Row>()).results;
 let sent=0;
 for(const row of rows){
  const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
  const claimed=await db.prepare(`UPDATE administration_purchase_requests SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE account_group_id=? AND id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))`).bind(lease,until,started,config.groupId,row.id,started,started).run();
  if(!claimed.meta.changes)continue;
  try{
   const d=JSON.parse(row.destination_json) as SupplySettings&{requester:Principal;locale?:SupplyLocale};
   const assertRecipientUnmuted=async()=>{
    if(await isFeishuNotificationMuted(db,config.groupId,{userId:d.recipient_user_id,openId:d.recipient_open_id}))
     throw new FeishuError('RECIPIENT_MUTED');
   };
   await assertRecipientUnmuted();
   const input=parsePurchaseInput(JSON.parse(row.request_json));
   const guard=async()=>{
    if(await db.prepare('SELECT 1 FROM administration_purchase_decisions WHERE account_group_id=? AND request_id=?').bind(config.groupId,row.id).first())throw new FeishuError('PURCHASE_ALREADY_DECIDED');
    const held=await db.prepare(`SELECT first_attempt_at FROM administration_purchase_requests p JOIN account_groups g ON g.id=p.account_group_id AND g.status='active' WHERE p.account_group_id=? AND p.id=? AND p.status='sending' AND p.lease_token=? AND p.lease_until>? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=g.id)`).bind(config.groupId,row.id,lease,new Date().toISOString()).first<{first_attempt_at:string}>();
    if(!held)throw new FeishuError('DESTINATION_UNAVAILABLE');
    if(held.first_attempt_at&&Date.now()-Date.parse(held.first_attempt_at)>50*60000)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
    const current=await readSupplySettings(db,config.groupId,row.warehouse_id,row.handler_kind);
    if(!current||d.app_id!==config.appId||d.tenant_key!==config.tenantKey||current.recipient_open_id!==d.recipient_open_id||current.recipient_user_id!==d.recipient_user_id||current.recipient_employee_id!==d.recipient_employee_id||!await recipientAvailable(db,d,config))throw new FeishuError('RECIPIENT_CHANGED');
    if(!await db.prepare("SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND name=? AND (employee_no=? OR (employee_no='' AND id=?)) AND status='active' AND employment_status='active' AND deleted_at=''").bind(config.groupId,d.requester.employeeId,d.requester.name,d.requester.username,d.requester.username).first())throw new FeishuError('REQUESTER_UNAVAILABLE');
    if(d.requester.id!==row.actor_id||(row.actor_id.startsWith('hr-bot:')&&!await legacyBotRequesterAvailable(db,config,row.actor_id,row.created_at,'send')))throw new FeishuError('REQUESTER_UNAVAILABLE');
    if(input.kind==='out_of_stock'&&!await db.prepare('SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND warehouse_id=? AND enabled=1 AND stock_quantity=0').bind(config.groupId,input.itemId,row.warehouse_id).first())throw new FeishuError('ITEM_RESTOCKED');
    await assertRecipientUnmuted();
   };
   await guard();
   await db.prepare("UPDATE administration_purchase_requests SET first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(started,config.groupId,row.id,lease).run();
   const w=supplyWords(normalizeSupplyLocale(d.locale)),delivered=await (options.send??sendFeishuCard)({openId:d.recipient_open_id,uuid:row.id,title:w.purchaseTitle,buttonLabel:w.open,detail:row.notice_text,detailLimit:4000,path:`/administration?tab=purchases&warehouseId=${row.warehouse_id}`},config,guard);
   await db.prepare("UPDATE administration_purchase_requests SET status='sent',external_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(delivered.messageId,new Date().toISOString(),config.groupId,row.id,lease).run();sent++;
  }catch(error){
   const retry=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError||error instanceof TypeError))&&row.attempts<7;
   await db.prepare("UPDATE administration_purchase_requests SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(retry?'pending':'failed',new Date(Date.now()+Math.min(60000*2**row.attempts,1800000)).toISOString(),error instanceof FeishuError?error.code:'PURCHASE_DELIVERY_ERROR',new Date().toISOString(),config.groupId,row.id,lease).run();
  }
 }
 return {sent};
}
