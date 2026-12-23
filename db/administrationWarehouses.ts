import type {TenantScope} from './accountGroupTypes';
import {expectedHttpError} from '../lib/server/httpErrors';
import {getRuntimeEnv} from '../app/runtimeEnv';
import {parseSupplyWarehouse,type SupplyWarehouseId} from './administrationPreferences';
import {withSupplyTranslations,type SupplyItemTranslations} from '../features/administration/locale';

export type SupplyScopedTenant=TenantScope&{warehouseId:SupplyWarehouseId};
export type SupplyFieldMapping={inventory?:Record<string,string>;inbound?:Record<string,string>;outbound?:Record<string,string>};
export type WarehouseSettings={handlerKind?:'office'|'it';handlerVersion?:number;warehouseId?:SupplyWarehouseId;warehouseVersion?:number;ledgerKind?:'legacy'|'linked';inventoryTableId?:string;inboundBaseAppToken?:string;inboundTableId?:string;fieldMapping?:SupplyFieldMapping};
type WarehouseRow={id:SupplyWarehouseId;version:number;enabled:number;ledger_kind:'legacy'|'linked';base_app_token:string;inventory_table_id:string;inbound_table_id:string;outbound_table_id:string;base_url:string;field_mapping_json:string};
export function scopeWarehouse(scope:TenantScope|{warehouseId?:unknown}):SupplyWarehouseId {
 const value=(scope as {warehouseId?:unknown}).warehouseId;
 return value===undefined?'cn':parseSupplyWarehouse(value);
}
/** Only two validated literals can enter SQL; no user-provided SQL fragments. */
export function warehouseSql(scope:TenantScope|{warehouseId?:unknown},alias=''):string {
 if(alias&&!/^[a-z_][a-z0-9_]*$/iu.test(alias))throw new TypeError('Invalid SQL alias');
 return `${alias?alias+'.':''}warehouse_id='${scopeWarehouse(scope)}'`;
}
export async function readWarehouse(db:D1Database,group:string,warehouseId:SupplyWarehouseId){
 return db.prepare('SELECT * FROM administration_warehouses WHERE account_group_id=? AND id=? AND enabled=1').bind(group,warehouseId).first<WarehouseRow>();
}
export async function warehouseSettings<T extends {account_group_id:string;base_app_token:string;base_table_id:string;base_url:string}>(db:D1Database,s:T,warehouseId:SupplyWarehouseId):Promise<T&WarehouseSettings>{
 const row=await readWarehouse(db,s.account_group_id,warehouseId);
 if(!row&&warehouseId!=='cn')throw expectedHttpError('resource_not_found');
 if(!row||row.ledger_kind==='legacy')return {...s,warehouseId,warehouseVersion:row?.version??0,ledgerKind:'legacy',inboundBaseAppToken:getRuntimeEnv('FEISHU_SUPPLIES_INBOUND_BASE_APP_TOKEN')?.trim()??'',inboundTableId:getRuntimeEnv('FEISHU_SUPPLIES_INBOUND_BASE_TABLE_ID')?.trim()??''};
 return {...s,warehouseId,warehouseVersion:row.version,ledgerKind:row.ledger_kind,inventoryTableId:row.inventory_table_id,inboundBaseAppToken:row.base_app_token,inboundTableId:row.inbound_table_id,fieldMapping:JSON.parse(row.field_mapping_json),base_app_token:row.base_app_token,base_table_id:row.outbound_table_id,base_url:row.base_url};
}
export function supplySettingsGuard(s:{account_group_id:string;version:number}&WarehouseSettings){
 const warehouse=s.warehouseId??'cn',version=s.warehouseVersion??0;
 const routing=s.handlerKind?{sql:s.handlerVersion?'EXISTS(SELECT 1 FROM administration_handler_settings WHERE account_group_id=? AND warehouse_id=? AND handler_kind=? AND version=?)':'NOT EXISTS(SELECT 1 FROM administration_handler_settings WHERE account_group_id=? AND warehouse_id=? AND handler_kind=?)',bindings:[s.account_group_id,warehouse,s.handlerKind,...(s.handlerVersion?[s.handlerVersion]:[])]}:{sql:'1=1',bindings:[]};
 return {sql:`(${routing.sql}) AND EXISTS(SELECT 1 FROM administration_settings WHERE account_group_id=? AND version=?) AND ${version?'EXISTS(SELECT 1 FROM administration_warehouses WHERE account_group_id=? AND id=? AND version=? AND enabled=1)':'NOT EXISTS(SELECT 1 FROM administration_warehouses WHERE account_group_id=? AND id=?)'}`,
 bindings:[...routing.bindings,...(version?[s.account_group_id,s.version,s.account_group_id,warehouse,version]:[s.account_group_id,s.version,s.account_group_id,warehouse])]};
}
export function translatedSupplyRow<T extends {name?:string;itemName?:string;specification?:string;category?:string;unit?:string;translations_json?:string;translations?:SupplyItemTranslations}>(row:T){
 const {translations_json,...item}=row;
 let translations:SupplyItemTranslations|undefined=row.translations;
 if(translations_json){try{translations=JSON.parse(translations_json) as SupplyItemTranslations;}catch{translations=undefined;}}
 return withSupplyTranslations({...item,...(translations?{translations}:{})});
}

