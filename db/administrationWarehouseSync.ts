import {FeishuError,type FeishuConfig} from '../lib/server/feishuClient';
import {readLinkedSupplyInventory,type SourceSupplyItem} from '../lib/server/supplyWarehouseInventory';
import {readSupplySettings,type SupplySettings} from './administration';
import {supplySettingsGuard} from './administrationWarehouses';
import {tenantTransactionCheck} from './tenantTransactions';

type Local={id:string;source_record_id:string;source_code:string;version:number;stock_version:number};
/** A remote balance already includes our completed ledgers. Never overwrite an unposted local reservation. */
function quiet(group:string,cutoff:string){
 return {sql:`EXISTS(SELECT 1 FROM (SELECT ? account_group_id,? cutoff) c
 WHERE EXISTS(SELECT 1 FROM account_groups g WHERE g.id=c.account_group_id AND g.status='active')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=c.account_group_id)
 AND NOT EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=c.account_group_id AND i.warehouse_id='th' AND ((i.source_record_id='' AND NOT EXISTS(SELECT 1 FROM administration_stock_movements a WHERE a.account_group_id=i.account_group_id AND a.item_id=i.id AND a.kind='archive')) OR i.updated_at>c.cutoff))
 AND NOT EXISTS(SELECT 1 FROM administration_requests r LEFT JOIN administration_deliveries d ON d.account_group_id=r.account_group_id AND d.request_id=r.id AND d.channel='ledger'
   WHERE r.account_group_id=c.account_group_id AND r.warehouse_id='th' AND (d.id IS NULL OR d.status<>'sent' OR d.updated_at>c.cutoff))
 AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=c.account_group_id AND m.warehouse_id='th'
   AND (m.updated_at>c.cutoff OR (m.kind='inbound' AND m.status<>'sent') OR (m.kind='adjustment' AND m.delta<0 AND NOT EXISTS(SELECT 1 FROM administration_warehouse_adjustments a WHERE a.account_group_id=m.account_group_id AND a.movement_id=m.id AND a.status='sent'))))
 AND NOT EXISTS(SELECT 1 FROM administration_item_registrations a WHERE a.account_group_id=c.account_group_id AND (a.status<>'sent' OR a.updated_at>c.cutoff))
 AND NOT EXISTS(SELECT 1 FROM administration_warehouse_adjustments a WHERE a.account_group_id=c.account_group_id AND (a.status<>'sent' OR a.updated_at>c.cutoff)))`,bindings:[group,cutoff]};
}

/** Periodic best-effort refresh. All pages are read before one guarded local transaction. */
export async function syncLinkedSupplyWarehouse(db:D1Database,config:FeishuConfig|null,options:{force?:boolean;read?:(settings:SupplySettings,config:FeishuConfig)=>Promise<SourceSupplyItem[]>}={}){
 if(!config)return {synced:0,reason:'not_configured'};
 const group=config.groupId,warehouse=await db.prepare("SELECT source_sync_at FROM administration_warehouses WHERE account_group_id=? AND id='th' AND enabled=1 AND ledger_kind='linked'").bind(group).first<{source_sync_at:string}>();
 // Empty means the connector has not been initialized; do not create an inventory as a side effect of unrelated notification tests.
 if(!warehouse||(!options.force&&(!warehouse.source_sync_at||Date.now()-Date.parse(warehouse.source_sync_at)<300000)))return {synced:0,reason:'not_due'};
 const cutoff=new Date(Date.now()-60000).toISOString(),condition=quiet(group,cutoff);
 if(!await db.prepare(`SELECT 1 WHERE ${condition.sql}`).bind(...condition.bindings).first())return {synced:0,reason:'pending_local_work'};
 let settings:SupplySettings|null=null;
 try{
  settings=await readSupplySettings(db,group,'th');if(!settings)return {synced:0,reason:'not_configured'};
  const before=(await db.prepare("SELECT id,source_record_id,source_code,version,stock_version FROM administration_items WHERE account_group_id=? AND warehouse_id='th'").bind(group).all<Local>()).results;
  const rows=await (options.read??readLinkedSupplyInventory)(settings,config);
  if(!rows.length&&before.length)throw new FeishuError('BASE_EMPTY_INVENTORY');
  const bySource=new Map(before.map(r=>[r.source_record_id,r])),seen=new Set<string>();
  const source=rows.map(row=>{
   if(seen.has(row.recordId))throw new FeishuError('BASE_INVENTORY_DUPLICATE');seen.add(row.recordId);
   const existing=bySource.get(row.recordId);
   if(existing&&existing.source_code!==row.code)throw new FeishuError('BASE_SOURCE_CODE_CHANGED');
   return {...row,id:existing?.id??`th_${row.recordId}`};
  });
  // Missing source rows are retained for accounting history, so they still consume local capacity.
  if(source.length>500||before.length+source.filter(row=>!bySource.has(row.recordId)).length>500)throw new FeishuError('BASE_INVENTORY_LIMIT');
  const now=new Date().toISOString(),encoded=JSON.stringify(source),guard=supplySettingsGuard(settings),snapshot=JSON.stringify(before);
  const checks=[tenantTransactionCheck(db,guard.sql,...guard.bindings),tenantTransactionCheck(db,condition.sql,...condition.bindings),
   tenantTransactionCheck(db,"(SELECT count(*) FROM administration_items WHERE account_group_id=? AND warehouse_id='th')=?",group,before.length),
   tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 FROM json_each(?) x LEFT JOIN administration_items i ON i.account_group_id=? AND i.id=json_extract(x.value,'$.id')
    WHERE i.id IS NULL OR i.version<>json_extract(x.value,'$.version') OR i.stock_version<>json_extract(x.value,'$.stock_version') OR i.source_record_id<>json_extract(x.value,'$.source_record_id'))`,snapshot,group)];
  await db.batch([...checks,
   db.prepare(`INSERT INTO administration_items(account_group_id,id,warehouse_id,name,specification,category,unit,enabled,version,stock_quantity,stock_version,source_record_id,source_code,translations_json,external_stock_quantity,source_sync_at,created_at,updated_at,updated_by)
    SELECT ?,json_extract(x.value,'$.id'),'th',json_extract(x.value,'$.name'),json_extract(x.value,'$.specification'),json_extract(x.value,'$.category'),json_extract(x.value,'$.unit'),1,1,json_extract(x.value,'$.stockQuantity'),1,json_extract(x.value,'$.recordId'),json_extract(x.value,'$.code'),json_extract(x.value,'$.translations'),json_extract(x.value,'$.sourceStock'),?,?,?,'warehouse_sync'
    FROM json_each(?) x WHERE 1 ON CONFLICT(account_group_id,id) DO UPDATE SET stock_quantity=excluded.stock_quantity,
    stock_version=administration_items.stock_version+CASE WHEN administration_items.stock_quantity IS NOT excluded.stock_quantity THEN 1 ELSE 0 END,
    external_stock_quantity=excluded.external_stock_quantity,source_sync_at=excluded.source_sync_at,updated_at=excluded.updated_at,updated_by='warehouse_sync'
    WHERE administration_items.warehouse_id='th' AND administration_items.source_record_id=excluded.source_record_id
    AND NOT EXISTS(SELECT 1 FROM administration_stock_movements m WHERE m.account_group_id=administration_items.account_group_id AND m.item_id=administration_items.id AND m.kind='archive')`).bind(group,now,now,now,encoded),
   db.prepare(`INSERT INTO administration_safety_policies(account_group_id,item_id,safety_stock,version,created_at,updated_at)
    SELECT ?,json_extract(x.value,'$.id'),MAX(0,json_extract(x.value,'$.safetyStock')),1,?,? FROM json_each(?) x WHERE 1 ON CONFLICT(account_group_id,item_id) DO NOTHING`).bind(group,now,now,encoded),
   db.prepare(`UPDATE administration_items SET enabled=0,version=version+1,updated_at=?,updated_by='warehouse_sync'
    WHERE account_group_id=? AND warehouse_id='th' AND enabled=1 AND source_record_id<>'' AND NOT EXISTS(SELECT 1 FROM json_each(?) x WHERE json_extract(x.value,'$.recordId')=administration_items.source_record_id)`).bind(now,group,encoded),
   db.prepare("UPDATE administration_warehouses SET source_sync_at=?,source_error_code='' WHERE account_group_id=? AND id='th'").bind(now,group)
  ]);
  return {synced:source.length,reason:'ok'};
 }catch(error){
  const code=error instanceof FeishuError?error.code:'WAREHOUSE_SYNC_RETRY';
  if(settings)await db.prepare(`UPDATE administration_warehouses SET source_error_code=? WHERE account_group_id=? AND id='th' AND enabled=1 AND version=?
   AND EXISTS(SELECT 1 FROM administration_settings s WHERE s.account_group_id=administration_warehouses.account_group_id AND s.version=?)
   AND EXISTS(SELECT 1 FROM account_groups g WHERE g.id=administration_warehouses.account_group_id AND g.status='active')
   AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=administration_warehouses.account_group_id)`)
   .bind(code,group,settings.warehouseVersion??0,settings.version).run().catch(()=>{});
  return {synced:0,reason:code};
 }
}
