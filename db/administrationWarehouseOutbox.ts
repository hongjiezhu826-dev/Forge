import {FeishuError,type FeishuConfig} from '../lib/server/feishuClient';
import {registerSupplyWarehouseItem,writeSupplyWarehouseLedger,type SupplyRegistrationItem} from '../lib/server/supplyWarehouseLedger';
import type {SupplyRecord} from '../features/administration/contracts';
import {readSupplySettings,type SupplySettings} from './administration';
import {readWarehouse,supplySettingsGuard} from './administrationWarehouses';
import {tenantRequireChanges,tenantTransactionCheck} from './tenantTransactions';

type Queue='administration_item_registrations'|'administration_warehouse_adjustments';
type Row={id:string;attempts:number;first_attempt_at:string;destination_json:string;item_id?:string;item_json?:string;movement_id?:string};
type Options={register?:typeof registerSupplyWarehouseItem;adjustment?:typeof writeSupplyWarehouseLedger};
const activeSql="EXISTS(SELECT 1 FROM account_groups g WHERE g.id=? AND g.status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=?)";
const registrationEligible="(NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.kind='archive') OR EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=i.account_group_id AND m.item_id=i.id AND (m.kind='inbound' OR (m.kind='adjustment' AND m.delta<0))))";

async function enqueue(db:D1Database,config:FeishuConfig){
 const group=config.groupId;
 if(!await readWarehouse(db,group,'th')||!await db.prepare(`SELECT 1 WHERE ${activeSql}`).bind(group,group).first())return;
 const destination=await readSupplySettings(db,group,'th');
 if(!destination||destination.ledgerKind!=='linked'||destination.app_id!==config.appId||destination.tenant_key!==config.tenantKey)return;
 const now=new Date().toISOString(),settings=supplySettingsGuard(destination);
 await db.batch([
  tenantTransactionCheck(db,activeSql,group,group),tenantTransactionCheck(db,settings.sql,...settings.bindings),
  db.prepare(`INSERT INTO administration_item_registrations(account_group_id,id,item_id,item_json,destination_json,available_at,created_at,updated_at)
   SELECT i.account_group_id,i.id,i.id,json_object('id',i.id,'name',i.name,'specification',i.specification,'unit',i.unit),?,?,?,?
   FROM administration_items i WHERE i.account_group_id=? AND i.warehouse_id='th' AND i.source_record_id=''
   AND ${registrationEligible}
   AND NOT EXISTS(SELECT 1 FROM administration_item_registrations q WHERE q.account_group_id=i.account_group_id AND q.item_id=i.id)
   ORDER BY i.created_at,i.id LIMIT 12`).bind(JSON.stringify(destination),now,now,now,group),
  db.prepare(`INSERT INTO administration_warehouse_adjustments(account_group_id,id,movement_id,destination_json,available_at,created_at,updated_at)
   SELECT m.account_group_id,m.id,m.id,m.destination_json,?,?,? FROM administration_stock_movements m
   WHERE m.account_group_id=? AND m.warehouse_id='th' AND m.kind='adjustment' AND m.delta<0
   AND json_extract(m.destination_json,'$.ledgerKind')='linked'
   AND NOT EXISTS(SELECT 1 FROM administration_warehouse_adjustments q WHERE q.account_group_id=m.account_group_id AND q.movement_id=m.id)
   ORDER BY m.created_at,m.id LIMIT 12`).bind(now,now,now,group)
 ]);
}

/** Registration precedes inbound delivery; negative adjustments have a separate durable outbound queue. */
export async function dispatchWarehouseStockSync(db:D1Database,config:FeishuConfig|null,options:Options={}){
 if(!config)return {sent:0};
 await enqueue(db,config);let sent=0;
 for(const table of ['administration_item_registrations','administration_warehouse_adjustments'] as const){
  const now=new Date().toISOString(),group=config.groupId;
  await db.prepare(`UPDATE ${table} SET status='failed',error_code='DELIVERY_ATTEMPTS_EXHAUSTED',lease_token='',lease_until='',updated_at=?
   WHERE account_group_id=? AND attempts>=8 AND (status='pending' OR (status='sending' AND lease_until<?)) AND ${activeSql}`).bind(now,group,now,group,group).run();
  // An adjustment may precede registration. Waiting here must not consume its delivery attempts.
  const ready=table==='administration_warehouse_adjustments'?`AND EXISTS(SELECT 1 FROM administration_stock_movements m JOIN administration_items i ON i.account_group_id=m.account_group_id AND i.id=m.item_id AND i.warehouse_id=m.warehouse_id WHERE m.account_group_id=q.account_group_id AND m.id=q.movement_id AND i.source_record_id<>'')`:'';
  const pending=await db.prepare(`SELECT * FROM ${table} q WHERE account_group_id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) ${ready} ORDER BY created_at,id LIMIT 12`).bind(group,now,now).all<Row>();
  for(const row of pending.results){
   const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
   const claim=await db.prepare(`UPDATE ${table} SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=? WHERE account_group_id=? AND id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) AND ${activeSql}`).bind(lease,until,started,started,group,row.id,started,started,group,group).run();
   if(!claim.meta.changes)continue;
   try{
    if(row.first_attempt_at&&Date.now()-Date.parse(row.first_attempt_at)>23*3600000)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
    const destination=JSON.parse(row.destination_json) as SupplySettings;
    const heldSql=`EXISTS(SELECT 1 FROM ${table} q WHERE q.account_group_id=? AND q.id=? AND q.status='sending' AND q.lease_token=? AND q.lease_until>?) AND ${activeSql}`;
    const heldBindings=()=>[group,row.id,lease,new Date().toISOString(),group,group];
    const guard=async()=>{
     if(!await db.prepare(`SELECT 1 WHERE ${heldSql}`).bind(...heldBindings()).first())throw new FeishuError('DESTINATION_UNAVAILABLE');
     if(!await readWarehouse(db,group,'th'))throw new FeishuError('WAREHOUSE_DESTINATION_CHANGED');
     const current=await readSupplySettings(db,group,'th');
     if(!current||destination.account_group_id!==group||destination.app_id!==config.appId||destination.tenant_key!==config.tenantKey||destination.warehouseId!=='th'||destination.ledgerKind!=='linked'||current.app_id!==destination.app_id||current.tenant_key!==destination.tenant_key||current.warehouseVersion!==destination.warehouseVersion||current.base_app_token!==destination.base_app_token||current.base_table_id!==destination.base_table_id||current.inventoryTableId!==destination.inventoryTableId||JSON.stringify(current.fieldMapping)!==JSON.stringify(destination.fieldMapping))throw new FeishuError('WAREHOUSE_DESTINATION_CHANGED');
     return current;
    };
    await guard();
    if(table==='administration_item_registrations'){
     const item=JSON.parse(row.item_json!) as SupplyRegistrationItem;
     const sourceSql=`EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=? AND i.id=? AND i.warehouse_id='th' AND i.source_record_id='' AND ${registrationEligible})`;
     const sourceBindings=[group,row.item_id];
     const registrationGuard=async()=>{await guard();if(!await db.prepare(`SELECT 1 WHERE ${sourceSql}`).bind(...sourceBindings).first())throw new FeishuError('BASE_ITEM_SOURCE_CHANGED');};
     await registrationGuard();
     const result=await (options.register??registerSupplyWarehouseItem)(item,destination,config,registrationGuard);
     if(!/^rec[A-Za-z0-9]{3,80}$/u.test(result.recordId)||!result.sourceCode)throw new FeishuError('BASE_RESPONSE_INVALID');
     const settings=supplySettingsGuard(await guard()),completed=new Date().toISOString();
     await db.batch([tenantTransactionCheck(db,heldSql,...heldBindings()),tenantTransactionCheck(db,sourceSql,...sourceBindings),tenantTransactionCheck(db,settings.sql,...settings.bindings),
      db.prepare("UPDATE administration_items SET source_record_id=?,source_code=?,external_stock_quantity=0,source_sync_at=?,updated_at=? WHERE account_group_id=? AND id=? AND warehouse_id='th' AND source_record_id=''").bind(result.recordId,result.sourceCode,completed,completed,group,row.item_id),tenantRequireChanges(db),
      db.prepare(`UPDATE ${table} SET status='sent',source_record_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?`).bind(result.recordId,completed,group,row.id,lease),tenantRequireChanges(db)]);
    }else{
     const record=await db.prepare(`SELECT m.id,m.item_id itemId,m.item_name itemName,m.specification,-m.delta quantity,m.unit,m.note,m.operator_name requesterName,m.operator_username requesterUsername,m.occurred_at createdAt,i.source_record_id sourceRecordId
      FROM administration_stock_movements m JOIN administration_items i ON i.account_group_id=m.account_group_id AND i.id=m.item_id AND i.warehouse_id=m.warehouse_id
      WHERE m.account_group_id=? AND m.id=? AND m.warehouse_id='th' AND m.kind='adjustment' AND m.delta<0`).bind(group,row.movement_id).first<SupplyRecord&{sourceRecordId:string}>();
     if(!record||!record.sourceRecordId)throw new FeishuError('BASE_ITEM_SOURCE_MISSING');
     const sourceSql="EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND warehouse_id='th' AND source_record_id=?)",sourceBindings=[group,record.itemId,record.sourceRecordId];
     const adjustmentGuard=async()=>{await guard();if(!await db.prepare(`SELECT 1 WHERE ${sourceSql}`).bind(...sourceBindings).first())throw new FeishuError('BASE_ITEM_SOURCE_CHANGED');};
     const result=await (options.adjustment??writeSupplyWarehouseLedger)(record,destination,config,adjustmentGuard);
     const settings=supplySettingsGuard(await guard());
     await db.batch([tenantTransactionCheck(db,heldSql,...heldBindings()),tenantTransactionCheck(db,sourceSql,...sourceBindings),tenantTransactionCheck(db,settings.sql,...settings.bindings),
      db.prepare(`UPDATE ${table} SET status='sent',external_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=?`).bind(result.recordId,new Date().toISOString(),group,row.id,lease),tenantRequireChanges(db)]);
    }
    sent++;
   }catch(error){await fail(db,table,config.groupId,row,lease,error);}
  }
 }
 return {sent};
}
async function fail(db:D1Database,table:Queue,group:string,row:Row,lease:string,error:unknown){
 const retryable=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError))&&row.attempts<7;
 await db.prepare(`UPDATE ${table} SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND status='sending' AND lease_token=? AND ${activeSql}`).bind(retryable?'pending':'failed',new Date(Date.now()+Math.min(60000*2**row.attempts,1800000)).toISOString(),error instanceof FeishuError?error.code:'WAREHOUSE_DELIVERY_ERROR',new Date().toISOString(),group,row.id,lease,group,group).run();
}
