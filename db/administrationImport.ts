import {env} from 'cloudflare:workers';
import type {SupplyItem} from '../features/administration/contracts';
import {parseImportItem,type ImportItemResult} from '../features/administration/importContracts';
import {DomainError} from '../lib/server/httpErrors';
import {type AdministrationActor,supplyAccess} from './administration';
import {saveSupplyItemWithResult,type SupplyCreationOptions} from './administrationStock';
import type {TenantScope} from './accountGroupTypes';
import {tenantTransactionCheck} from './tenantTransactions';

import {warehouseSql} from './administrationWarehouses';
export const SUPPLY_ITEM_LIMIT=500;
/** Archived identities may be recreated, so the duplicate predicate ignores rows that carry an archive movement. */
const unarchived=(alias:string)=>`NOT EXISTS(SELECT 1 FROM administration_stock_movements a WHERE a.account_group_id=${alias}.account_group_id AND a.item_id=${alias}.id AND a.kind='archive')`;
const identityTaken=()=>new DomainError({code:'SUPPLY_ITEM_DUPLICATE',status:409,publicMessage:'已存在名称、规格和单位相同的物品，本次导入未写入。请修改后重新预览。',reasonCode:'supply_item_duplicate'});
const capacityReached=()=>new DomainError({code:'SUPPLY_ITEM_LIMIT',status:409,publicMessage:`物品数量已达 ${SUPPLY_ITEM_LIMIT} 件上限，请先整理物品清单后再导入。`,reasonCode:'supply_item_limit'});
/** One bounded row per request: the existing 12KB body guard and per-row retry identity stay valid. */
export async function importSupplyItem(actor:AdministrationActor,input:unknown,db=env.DB):Promise<ImportItemResult>{
 const row=parseImportItem(input),{scope}=await supplyAccess(actor,db,true);
 // A retry of the same row must reach the shared replay path, not the friendly duplicate check below.
 const seen=await db.prepare('SELECT 1 present FROM administration_stock_movements WHERE account_group_id=? AND id=?').bind(scope.accountGroupId,row.id).first();
 // These two reads only produce actionable messages; both predicates are repeated inside the creation transaction.
 if(!seen){
  const taken=await db.prepare(`SELECT 1 present FROM administration_items i WHERE i.account_group_id=? AND ${warehouseSql(scope,'i')} AND i.name=? AND i.specification=? AND i.unit=? AND ${unarchived('i')} LIMIT 1`).bind(scope.accountGroupId,row.name,row.specification,row.unit).first();
  if(taken)throw identityTaken();
  const total=await db.prepare(`SELECT count(*) total FROM administration_items WHERE account_group_id=? AND ${warehouseSql(scope)}`).bind(scope.accountGroupId).first<{total:number}>();
  if((total?.total??0)>=SUPPLY_ITEM_LIMIT)throw capacityReached();
 }
 return saveSupplyItemWithResult(actor,{mutationId:row.id,name:row.name,specification:row.specification,category:row.category,unit:row.unit,enabled:true,stockQuantity:row.stockQuantity,safetyStock:row.safetyStock,occurredAt:row.occurredAt},db,importOptions());
}
function importOptions():SupplyCreationOptions{
 return {receiptAction:'import_item',newItemChecks:(database:D1Database,scope:TenantScope,item:SupplyItem)=>[tenantTransactionCheck(database,`NOT EXISTS(SELECT 1 FROM administration_items i WHERE i.account_group_id=? AND ${warehouseSql(scope,'i')} AND i.name=? AND i.specification=? AND i.unit=? AND ${unarchived('i')})`,scope.accountGroupId,item.name,item.specification,item.unit)]};
}
