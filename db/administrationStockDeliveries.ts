import {getRuntimeEnv} from '../app/runtimeEnv';
import {FeishuError,type FeishuConfig} from '../lib/server/feishuClient';
import {writeSupplyWarehouseInbound as writeInboundLedger} from '../lib/server/supplyWarehouseLedger';
import {readSupplySettings,type SupplySettings} from './administration';
import type {InboundRecord} from '../features/administration/stockContracts';
import type {SupplyFieldMapping} from './administrationWarehouses';
import {dispatchWarehouseStockSync} from './administrationWarehouseOutbox';
import {syncLinkedSupplyWarehouse} from './administrationWarehouseSync';
export type InboundDestination={account_group_id:string;app_id:string;tenant_key:string;base_app_token:string;base_table_id:string;base_url:string;warehouseId?:'cn'|'th';ledgerKind?:'legacy'|'linked';inventoryTableId?:string;fieldMapping?:SupplyFieldMapping};
export function inboundDestination(config:FeishuConfig|null,s:SupplySettings|null):InboundDestination|null{
 if(s?.warehouseId==='th'){
  if(!config||s.account_group_id!==config.groupId||s.app_id!==config.appId||s.tenant_key!==config.tenantKey||!s.inboundBaseAppToken||!s.inboundTableId)return null;
  return {account_group_id:config.groupId,app_id:config.appId,tenant_key:config.tenantKey,base_app_token:s.inboundBaseAppToken,base_table_id:s.inboundTableId,base_url:s.base_url,warehouseId:s.warehouseId,ledgerKind:s.ledgerKind,inventoryTableId:s.inventoryTableId,fieldMapping:s.fieldMapping};
 }
 const token=getRuntimeEnv('FEISHU_SUPPLIES_INBOUND_BASE_APP_TOKEN')?.trim()??'',table=getRuntimeEnv('FEISHU_SUPPLIES_INBOUND_BASE_TABLE_ID')?.trim()??'',url=getRuntimeEnv('FEISHU_SUPPLIES_INBOUND_BASE_URL')?.trim()??'';
 if(!config||!s||s.account_group_id!==config.groupId||s.app_id!==config.appId||s.tenant_key!==config.tenantKey||!/^[A-Za-z0-9]{5,80}$/.test(token)||!/^tbl[A-Za-z0-9]{3,77}$/.test(table))return null;
 try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!/(?:^|\.)(?:feishu\.cn|larksuite\.com)$/.test(u.hostname)||u.pathname!=='/base/'+token||u.searchParams.get('table')!==table)return null;}catch{return null;}
 return {account_group_id:config.groupId,app_id:config.appId,tenant_key:config.tenantKey,base_app_token:token,base_table_id:table,base_url:url};
}
type Row={account_group_id:string;id:string;attempts:number;first_attempt_at:string;destination_json:string;warehouse_id:'cn'|'th'};
export async function dispatchStockDeliveries(db:D1Database,config:FeishuConfig|null,options:{base?:typeof writeInboundLedger}={}){
 if(!config)return {sent:0};const synchronized=await dispatchWarehouseStockSync(db,config),now=new Date().toISOString();
 const pending=await db.prepare("SELECT account_group_id,id,attempts,first_attempt_at,destination_json,warehouse_id FROM administration_stock_movements m WHERE account_group_id=? AND kind='inbound' AND (warehouse_id<>'th' OR EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=m.account_group_id AND i.id=m.item_id AND i.warehouse_id=m.warehouse_id AND i.source_record_id<>'')) AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) ORDER BY created_at,id LIMIT 12").bind(config.groupId,now,now).all<Row>();let sent=synchronized.sent;
 for(const row of pending.results){
  const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
  const claim=await db.prepare("UPDATE administration_stock_movements SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=? WHERE account_group_id=? AND id=? AND kind='inbound' AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))").bind(lease,until,started,started,row.account_group_id,row.id,started,started).run();if(!claim.meta.changes)continue;
  try{
   if(row.first_attempt_at&&Date.now()-Date.parse(row.first_attempt_at)>23*3600000)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
   const destination=JSON.parse(row.destination_json) as InboundDestination;
   const guard=async()=>{
    const held=await db.prepare("SELECT 1 FROM administration_stock_movements d JOIN account_groups g ON g.id=d.account_group_id AND g.status='active' WHERE d.account_group_id=? AND d.id=? AND d.kind='inbound' AND d.status='sending' AND d.lease_token=? AND d.lease_until>? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)").bind(row.account_group_id,row.id,lease,new Date().toISOString()).first();
    if(!held)throw new FeishuError('DESTINATION_UNAVAILABLE');
    const current=inboundDestination(config,await readSupplySettings(db,row.account_group_id,row.warehouse_id));
    if(!current||JSON.stringify(current)!==JSON.stringify(destination))throw new FeishuError('INBOUND_DESTINATION_CHANGED');
   };
   await guard();
   const record=await db.prepare('SELECT id,occurred_at occurredAt,item_name itemName,specification,delta quantity,unit,stock_before stockBefore,stock_after stockAfter,operator_name operatorName,operator_username operatorUsername,created_at createdAt,note,(SELECT source_record_id FROM administration_items i WHERE i.account_group_id=m.account_group_id AND i.id=m.item_id AND i.warehouse_id=m.warehouse_id) AS sourceRecordId FROM administration_stock_movements m WHERE account_group_id=? AND id=? AND kind=\'inbound\'').bind(row.account_group_id,row.id).first<InboundRecord&{sourceRecordId:string}>();
   if(!record)throw new FeishuError('MOVEMENT_MISSING');
   const ledgerGuard=async()=>{
    await guard();
    if(destination.ledgerKind==='linked'&&!await db.prepare('SELECT 1 FROM administration_items i JOIN administration_stock_movements m ON m.account_group_id=i.account_group_id AND m.item_id=i.id AND m.warehouse_id=i.warehouse_id WHERE m.account_group_id=? AND m.id=? AND i.source_record_id=?').bind(row.account_group_id,row.id,record.sourceRecordId).first())throw new FeishuError('BASE_ITEM_SOURCE_CHANGED');
   };
   const result=await (options.base??writeInboundLedger)(record,destination,config,ledgerGuard);
   await db.prepare("UPDATE administration_stock_movements SET status='sent',external_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(result.recordId,new Date().toISOString(),row.account_group_id,row.id,lease).run();sent++;
  }catch(error){
   const retryable=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError))&&row.attempts<7;
   await db.prepare("UPDATE administration_stock_movements SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(retryable?'pending':'failed',new Date(Date.now()+Math.min(60000*2**row.attempts,1800000)).toISOString(),error instanceof FeishuError?error.code:'INBOUND_DELIVERY_ERROR',new Date().toISOString(),row.account_group_id,row.id,lease).run();
  }
 }
 await syncLinkedSupplyWarehouse(db,config);
 return {sent};
}
