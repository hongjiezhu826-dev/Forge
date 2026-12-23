import {FeishuError,sendFeishuCard,type FeishuConfig} from '../lib/server/feishuClient';
import {readSupplySettings,recipientAvailable,type SupplySettings} from './administration';
import {supplyNotificationDestination} from './administrationPreferences';
import {supplyStockNotice,supplyWords} from '../features/administration/notificationI18n';
import type {SupplyLocale} from '../features/administration/locale';
import {translatedSupplyRow} from './administrationWarehouses';
import {isFeishuNotificationMuted} from './feishuNotificationMute';

type Alert={account_group_id:string;id:string;item_id:string;episode:number;attempts:number;first_attempt_at:string;destination_json:string;recipient_fingerprint:string};
type Destination=SupplySettings&{reminder?:1;locale?:SupplyLocale};
type Stock={name:string;specification:string;unit:string;quantity:number;safetyStock:number;translations_json:string};
const windowMs=50*60000;
const activeGroup=`EXISTS(SELECT 1 FROM account_groups g WHERE g.id=administration_stock_alerts.account_group_id AND g.status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id))`;
const notDeleting=`NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=administration_stock_alerts.account_group_id)`;
const low=`p.low_state=1 AND p.safety_stock>0 AND i.enabled=1 AND i.stock_quantity IS NOT NULL AND i.stock_quantity<p.safety_stock
 AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive')`;
const eligibleGroup=`EXISTS(SELECT 1 FROM account_groups g WHERE g.id=p.account_group_id AND g.status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id))`;
// Repeat recipientAvailable's live binding conditions in the final atomic eligibility read.
const currentBinding=`((s.recipient_user_id<>'' AND EXISTS(SELECT 1 FROM forge_users u
 JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=s.account_group_id AND m.status='active' AND m.role<>'visitor'
 JOIN feishu_bindings b ON b.account_group_id=m.account_group_id AND b.user_id=u.id AND b.enabled=1 AND b.open_id=s.recipient_open_id AND b.app_id=s.app_id AND b.tenant_key=s.tenant_key
 WHERE u.id=s.recipient_user_id AND u.status='active' AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements c WHERE c.user_id=u.id AND c.resolved_at='')))
 OR (s.recipient_user_id='' AND s.recipient_employee_id<>'' AND EXISTS(SELECT 1 FROM employee_records e WHERE e.account_group_id=s.account_group_id AND e.id=s.recipient_employee_id AND e.name=s.recipient_name AND e.status='active' AND e.employment_status='active' AND e.deleted_at='')))`;
async function fingerprint(s:SupplySettings,reminder=false){
 // Stage 0 keeps the historical digest; the single 24h reminder uses its own recipient identity.
 const identity=JSON.stringify([...(reminder?[s.account_group_id,s.app_id,s.tenant_key,s.recipient_open_id,'reminder-24h']:[s.account_group_id,s.app_id,s.tenant_key,s.recipient_open_id]),...(s.warehouseId==='th'?['th']:[])]);
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity)))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
async function enqueue(db:D1Database,config:FeishuConfig){
 const warehouses=(await db.prepare('SELECT DISTINCT warehouse_id FROM administration_items WHERE account_group_id=?').bind(config.groupId).all<{warehouse_id:'cn'|'th'}>()).results;
 for(const warehouse of warehouses)await enqueueWarehouse(db,config,warehouse.warehouse_id);
}
async function enqueueWarehouse(db:D1Database,config:FeishuConfig,warehouseId:'cn'|'th'){
 const settings=await readSupplySettings(db,config.groupId,warehouseId);if(!settings||!await recipientAvailable(db,settings,config))return;
 const destination=await supplyNotificationDestination(db,settings);
 const key=await fingerprint(destination),reminderKey=await fingerprint(destination,true),now=new Date().toISOString();
 // Exclude receipts before the limit so sent episodes cannot starve later items.
 const candidates=await db.prepare(`SELECT p.item_id,p.episode FROM administration_safety_policies p
 JOIN administration_items i ON i.account_group_id=p.account_group_id AND i.id=p.item_id
 WHERE p.account_group_id=? AND i.warehouse_id=? AND ${low} AND ${eligibleGroup}
 AND NOT EXISTS(SELECT 1 FROM administration_stock_alerts a WHERE a.account_group_id=p.account_group_id AND a.item_id=p.item_id AND a.episode=p.episode AND a.recipient_fingerprint=?) ORDER BY p.item_id LIMIT 12`).bind(config.groupId,warehouseId,key).all<{item_id:string;episode:number}>();
 for(const item of candidates.results){
  await db.prepare(`INSERT INTO administration_stock_alerts(account_group_id,id,item_id,episode,recipient_fingerprint,destination_json,available_at,created_at,updated_at)
  SELECT p.account_group_id,?,p.item_id,p.episode,?,?,?,?,? FROM administration_safety_policies p JOIN administration_items i ON i.account_group_id=p.account_group_id AND i.id=p.item_id
  WHERE p.account_group_id=? AND p.item_id=? AND p.episode=? AND ${low} AND ${eligibleGroup}
  AND EXISTS(SELECT 1 FROM administration_settings s WHERE s.account_group_id=p.account_group_id AND s.version=? AND s.app_id=? AND s.tenant_key=? AND s.recipient_open_id=? AND s.recipient_user_id=? AND s.recipient_employee_id=?)
  ON CONFLICT(account_group_id,item_id,episode,recipient_fingerprint) DO NOTHING`)
  .bind(crypto.randomUUID(),key,JSON.stringify(destination),now,now,now,config.groupId,item.item_id,item.episode,destination.version,config.appId,config.tenantKey,destination.recipient_open_id,destination.recipient_user_id,destination.recipient_employee_id).run();
 }
 // A sent first alert schedules exactly one 24h reminder for the same episode and recipient.
 // Recovery increments the episode (or clears low_state), so a stale reminder can no longer match.
 await db.prepare(`INSERT INTO administration_stock_alerts(account_group_id,id,item_id,episode,recipient_fingerprint,destination_json,available_at,created_at,updated_at)
 SELECT a.account_group_id,lower(hex(randomblob(16))),a.item_id,a.episode,?,?,strftime('%Y-%m-%dT%H:%M:%fZ',COALESCE(NULLIF(a.sent_at,''),a.updated_at),'+24 hours'),?,?
 FROM administration_stock_alerts a
 JOIN administration_safety_policies p ON p.account_group_id=a.account_group_id AND p.item_id=a.item_id AND p.episode=a.episode
 JOIN administration_items i ON i.account_group_id=p.account_group_id AND i.id=p.item_id
 WHERE a.account_group_id=? AND a.status='sent' AND a.recipient_fingerprint=? AND i.warehouse_id=? AND ${low} AND ${eligibleGroup}
 AND EXISTS(SELECT 1 FROM administration_settings s WHERE s.account_group_id=a.account_group_id AND s.version=? AND s.app_id=? AND s.tenant_key=? AND s.recipient_open_id=? AND s.recipient_user_id=? AND s.recipient_employee_id=?)
 AND NOT EXISTS(SELECT 1 FROM administration_stock_alerts r WHERE r.account_group_id=a.account_group_id AND r.item_id=a.item_id AND r.episode=a.episode AND r.recipient_fingerprint=?)
 ON CONFLICT(account_group_id,item_id,episode,recipient_fingerprint) DO NOTHING`)
 .bind(reminderKey,JSON.stringify({...destination,reminder:1}),now,now,config.groupId,key,warehouseId,destination.version,config.appId,config.tenantKey,destination.recipient_open_id,destination.recipient_user_id,destination.recipient_employee_id,reminderKey).run();
}

/** Called by the existing delivery timer and all opportunistic delivery paths. */
export async function dispatchStockAlerts(db:D1Database,config:FeishuConfig|null,options:{send?:typeof sendFeishuCard}={}){
 if(!config)return {sent:0};await enqueue(db,config);
 const now=new Date().toISOString();
 const pending=await db.prepare(`SELECT * FROM administration_stock_alerts WHERE account_group_id=? AND ${activeGroup}
 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) ORDER BY created_at,id LIMIT 12`).bind(config.groupId,now,now).all<Alert>();
 let sent=0;
 for(const row of pending.results){
  const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
  const claimed=await db.prepare(`UPDATE administration_stock_alerts SET status='sending',lease_token=?,lease_until=?,attempts=min(attempts+1,8),first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=?
   WHERE account_group_id=? AND id=? AND ${activeGroup} AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))`).bind(lease,until,started,started,row.account_group_id,row.id,started,started).run();
  if(!claimed.meta.changes)continue;
  try{
   const destination=JSON.parse(row.destination_json) as Destination,reminder=destination.reminder===1;
   const assertRecipientUnmuted=async()=>{
    if(await isFeishuNotificationMuted(db,row.account_group_id,{
     userId:destination.recipient_user_id,openId:destination.recipient_open_id,
    }))throw new FeishuError('RECIPIENT_MUTED');
   };
   await assertRecipientUnmuted();
   if(row.attempts>=8)throw new FeishuError('DELIVERY_ATTEMPTS_EXHAUSTED');
   const item=await db.prepare('SELECT warehouse_id FROM administration_items WHERE account_group_id=? AND id=?').bind(row.account_group_id,row.item_id).first<{warehouse_id:'cn'|'th'}>();
   if(!item)throw new FeishuError('ALERT_UNAVAILABLE');
   const guard=async()=>{
    const held=await db.prepare(`SELECT first_attempt_at FROM administration_stock_alerts WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND lease_until>? AND ${activeGroup}`).bind(row.account_group_id,row.id,lease,new Date().toISOString()).first<{first_attempt_at:string}>();
    if(!held)throw new FeishuError('ALERT_UNAVAILABLE');
    if(!Number.isFinite(Date.parse(held.first_attempt_at))||Date.now()-Date.parse(held.first_attempt_at)>=windowMs)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
    const current=await readSupplySettings(db,row.account_group_id,item.warehouse_id);
    if(!current)throw new FeishuError('RECIPIENT_CHANGED');
    if(destination.account_group_id!==config!.groupId||destination.app_id!==config!.appId||destination.tenant_key!==config!.tenantKey
     ||await fingerprint(current,reminder)!==row.recipient_fingerprint||await fingerprint(destination,reminder)!==row.recipient_fingerprint
     ||current.recipient_user_id!==destination.recipient_user_id||current.recipient_employee_id!==destination.recipient_employee_id
     ||!await recipientAvailable(db,current,config))throw new FeishuError('RECIPIENT_CHANGED');
    const stock=await db.prepare(`SELECT i.name,i.specification,i.unit,i.translations_json,i.stock_quantity quantity,p.safety_stock safetyStock FROM administration_stock_alerts a
     JOIN administration_safety_policies p ON p.account_group_id=a.account_group_id AND p.item_id=a.item_id AND p.episode=a.episode
     JOIN administration_items i ON i.account_group_id=p.account_group_id AND i.id=p.item_id
     JOIN administration_settings s ON s.account_group_id=a.account_group_id
     WHERE a.account_group_id=? AND a.id=? AND a.status='sending' AND a.lease_token=? AND a.lease_until>? AND a.first_attempt_at>?
     AND s.app_id=? AND s.tenant_key=? AND s.recipient_open_id=? AND s.recipient_user_id=? AND s.recipient_employee_id=?
     AND ${low} AND ${eligibleGroup} AND ${currentBinding}`)
     .bind(row.account_group_id,row.id,lease,new Date().toISOString(),new Date(Date.now()-windowMs).toISOString(),config!.appId,config!.tenantKey,destination.recipient_open_id,destination.recipient_user_id,destination.recipient_employee_id).first<Stock>();
    if(!stock)throw new FeishuError('ALERT_UNAVAILABLE');
    await assertRecipientUnmuted();
    return stock;
   };
   const stock=await guard();
   const w=supplyWords(destination.locale),result=await (options.send??sendFeishuCard)({openId:destination.recipient_open_id,uuid:row.id,title:reminder?w.reminderTitle:w.lowTitle,buttonLabel:w.open,
    detail:supplyStockNotice(destination.locale,translatedSupplyRow(stock),stock.quantity,stock.safetyStock,reminder),detailLimit:4000,
    path:`/administration?tab=manage&warehouseId=${item.warehouse_id}`},config,async()=>{const current=await guard();if(JSON.stringify(current)!==JSON.stringify(stock))throw new FeishuError('ALERT_CONTENT_CHANGED',true);});
   const finished=new Date().toISOString();
   const done=await db.prepare(`UPDATE administration_stock_alerts SET status='sent',external_id=?,sent_at=?,error_code='',lease_token='',lease_until='',updated_at=?
    WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND lease_until>? AND ${notDeleting}`).bind(result.messageId,finished,finished,row.account_group_id,row.id,lease,finished).run();
   if(done.meta.changes)sent++;
  }catch(error){
   const code=error instanceof FeishuError?error.code:'ALERT_DELIVERY_ERROR';
   const retryable=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError))&&row.attempts<7&&Date.now()-Date.parse(row.first_attempt_at||started)<windowMs;
   const cancelled=['ALERT_UNAVAILABLE','ALERT_RECOVERED','RECIPIENT_CHANGED','RECIPIENT_MUTED'].includes(code);
   const finished=new Date().toISOString(),delay=Math.min(60000*2**row.attempts,1800000);
   // A deletion fence or lost lease leaves the durable row for its current owner/deletion job.
   await db.prepare(`UPDATE administration_stock_alerts SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=?
    WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND lease_until>? AND ${notDeleting}`)
    .bind(retryable?'pending':cancelled?'cancelled':'failed',new Date(Date.now()+delay).toISOString(),code,finished,row.account_group_id,row.id,lease,finished).run();
  }
 }
 return {sent};
}
