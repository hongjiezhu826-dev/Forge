import type {SupplyWarehouseId} from './administrationPreferences';
import {warehouseSql} from './administrationWarehouses';
/** Insertion sequence is independent of the business date, including backdated stock entries. */
const floor=(type:string,group:string,warehouseId:SupplyWarehouseId)=>`COALESCE((SELECT max(json_extract(cleanup_history.boundaries_json,'$.${type}')) FROM administration_cleanup_operations cleanup_history WHERE cleanup_history.account_group_id=${group} AND ${warehouseSql({warehouseId},'cleanup_history')} AND cleanup_history.kind='audit' AND cleanup_history.completed_at<>''),0)`;
export function supplyAuditRowsForWarehouse(warehouseId:SupplyWarehouseId='cn'){return `SELECT 'stock' type,m.id,m.rowid sequence,m.occurred_at occurredAt,COALESCE(NULLIF(m.operator_name,''),m.operator_username) actorName,m.operator_username actorUsername,
 m.item_name itemName,m.unit,m.kind action,m.delta quantity,m.note,'' requestId
 FROM administration_stock_movements m WHERE m.account_group_id=? AND ${warehouseSql({warehouseId},'m')} AND m.rowid>${floor('stock','m.account_group_id',warehouseId)}
 UNION ALL SELECT 'safety',c.id,c.rowid,c.created_at,COALESCE(NULLIF(u.display_name,''),u.username,c.actor_id),COALESCE(u.username,''),
 COALESCE(i.name,''),'','safety',COALESCE(json_extract(c.request_json,'$.safetyStock'),0),'',''
 FROM administration_safety_changes c LEFT JOIN forge_users u ON u.id=c.actor_id
 LEFT JOIN administration_items i ON i.account_group_id=c.account_group_id AND i.id=c.item_id WHERE c.account_group_id=? AND ${warehouseSql({warehouseId},'i')} AND c.rowid>${floor('safety','c.account_group_id',warehouseId)}
 UNION ALL SELECT 'visibility',v.id,v.rowid,v.created_at,COALESCE(NULLIF(u.display_name,''),u.username,v.actor_id),COALESCE(u.username,''),
 '','',COALESCE(json_extract(v.request_json,'$.action'),v.action),0,'',v.request_id
 FROM administration_request_visibility v LEFT JOIN forge_users u ON u.id=v.actor_id WHERE v.account_group_id=? AND EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=v.account_group_id AND r.id=v.request_id AND ${warehouseSql({warehouseId},'r')}) AND v.rowid>${floor('visibility','v.account_group_id',warehouseId)}
 UNION ALL SELECT 'rejection',j.id,j.rowid,j.confirmed_at,j.operator_name,'','','','rejection',0,j.reason,j.request_id
 FROM administration_rejections j WHERE j.account_group_id=? AND EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=j.account_group_id AND r.id=j.request_id AND ${warehouseSql({warehouseId},'r')}) AND j.rowid>${floor('rejection','j.account_group_id',warehouseId)}`;}
export const supplyAuditRowsSql=supplyAuditRowsForWarehouse();

export const supplyTrashPredicate=`v.deleted=1 AND COALESCE(json_extract(v.request_json,'$.action'),'')<>'purge_record'
 AND NOT EXISTS(SELECT 1 FROM administration_request_visibility newer WHERE newer.account_group_id=v.account_group_id AND newer.request_id=v.request_id AND newer.version>v.version)`;
