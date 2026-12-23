import type {TenantScope} from './accountGroupTypes';
import type {SupplyHandlerKind} from '../features/administration/routingContracts';

/** Older claims retain their original batch-wide administrative route. */
export function processingAnchorSql(alias='r'){
 if(!/^[a-z][a-z0-9_]*$/i.test(alias))throw new TypeError('Invalid SQL alias');
 return `COALESCE(NULLIF(${alias}.processing_anchor_id,''),(SELECT l.batch_id FROM administration_request_batch_lines l WHERE l.account_group_id=${alias}.account_group_id AND l.request_id=${alias}.id),${alias}.id)`;
}
export function supplyProcessingPredicate(scope:TenantScope&{warehouseId?:'cn'|'th'},kind:SupplyHandlerKind|'r.handler_kind'|'p.handler_kind'){
 const handler=kind==='office'||kind==='it'?`'${kind}'`:kind,warehouse=scope.warehouseId??'cn';
 if(!['office','it','r.handler_kind','p.handler_kind'].includes(kind))throw new TypeError('Invalid handler scope');
 return {sql:`(?=1 OR EXISTS(SELECT 1 FROM administration_handler_settings h JOIN feishu_bindings b ON b.account_group_id=h.account_group_id AND b.user_id=h.recipient_user_id AND b.open_id=h.recipient_open_id AND b.app_id=h.app_id AND b.tenant_key=h.tenant_key AND b.enabled=1 WHERE h.account_group_id=? AND h.warehouse_id=? AND h.handler_kind=${handler} AND b.user_id=?) OR (${handler}='office' AND NOT EXISTS(SELECT 1 FROM administration_handler_settings h WHERE h.account_group_id=? AND h.warehouse_id=? AND h.handler_kind='office') AND EXISTS(SELECT 1 FROM administration_settings s JOIN feishu_bindings b ON b.account_group_id=s.account_group_id AND b.user_id=s.recipient_user_id AND b.open_id=s.recipient_open_id AND b.app_id=s.app_id AND b.tenant_key=s.tenant_key AND b.enabled=1 WHERE s.account_group_id=? AND b.user_id=?)))`,bindings:[Number(scope.effectiveRole==='owner'||scope.effectiveRole==='site_admin'),scope.accountGroupId,warehouse,scope.actorUserId,scope.accountGroupId,warehouse,scope.accountGroupId,scope.actorUserId]};
}
export function supplyRequestProcessingGuard(scope:TenantScope&{warehouseId?:'cn'|'th'},requestId:string){
 const access=supplyProcessingPredicate(scope,'r.handler_kind');
 return {sql:`EXISTS(SELECT 1 FROM administration_requests r WHERE r.account_group_id=? AND r.id=? AND r.warehouse_id=? AND ${access.sql})`,bindings:[scope.accountGroupId,requestId,scope.warehouseId??'cn',...access.bindings]};
}
