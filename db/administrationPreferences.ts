import {env} from 'cloudflare:workers';
import {requireTenantScope,revalidateTenantScope} from '../app/auth/accountGroupContext';
import type {AdministrationActor,SupplySettings} from './administration';
import {runTenantTransaction} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';
import {normalizeSupplyLocale,type SupplyLocale} from '../features/administration/locale';

export type SupplyWarehouseId='cn'|'th';
export type SupplyPreference={locale:SupplyLocale;warehouseId:SupplyWarehouseId|null;warehouses:{id:SupplyWarehouseId;name:string}[];requiresWarehouseSelection:boolean};
const warehouses:SupplyPreference['warehouses']=[{id:'cn',name:'中国物资库'},{id:'th',name:'泰国物资库'}];
export function parseSupplyLocale(value:unknown):SupplyLocale{if(value!=='zh'&&value!=='th'&&value!=='vi')throw new TypeError('语言无效。');return value;}
export function parseSupplyWarehouse(value:unknown):SupplyWarehouseId{if(value!=='cn'&&value!=='th')throw new TypeError('请选择物资库。');return value;}
export function supplyPreferenceView(locale:SupplyLocale,selected:unknown=null):SupplyPreference{
 const warehouseId=locale==='zh'?'cn':locale==='th'?'th':selected==='cn'||selected==='th'?selected:null;
 return {locale,warehouseId,warehouses:warehouses.map(w=>({...w})),requiresWarehouseSelection:warehouseId===null};
}
export async function readSupplyPreference(db:D1Database,group:string,principalId:string,overrideLocale?:SupplyLocale):Promise<SupplyPreference>{
 const row=await db.prepare('SELECT locale,warehouse_id FROM administration_preferences WHERE account_group_id=? AND principal_id=?').bind(group,principalId).first<{locale:string;warehouse_id:string|null}>();
 return supplyPreferenceView(overrideLocale??normalizeSupplyLocale(row?.locale),row?.warehouse_id);
}
/** Callers must include their current identity/deletion checks in the same transaction. */
export function supplyPreferenceStatement(db:D1Database,group:string,principalId:string,locale:SupplyLocale,employeeId='',warehouseId?:SupplyWarehouseId){
 return db.prepare(`INSERT INTO administration_preferences(account_group_id,principal_id,employee_id,locale,warehouse_id,updated_at) VALUES(?,?,?,?,?,?)
 ON CONFLICT(account_group_id,principal_id) DO UPDATE SET locale=excluded.locale,employee_id=CASE WHEN excluded.employee_id<>'' THEN excluded.employee_id ELSE administration_preferences.employee_id END,warehouse_id=CASE WHEN ?=1 THEN excluded.warehouse_id ELSE administration_preferences.warehouse_id END,updated_at=excluded.updated_at`)
 .bind(group,principalId,employeeId,parseSupplyLocale(locale),warehouseId??null,new Date().toISOString(),Number(warehouseId!==undefined));
}
async function preferenceScope(actor:AdministrationActor,db:D1Database){const scope=await revalidateTenantScope(db,requireTenantScope(actor));if(scope.effectiveRole==='visitor')throw expectedHttpError('access_denied');return scope;}
export async function administrationPreference(actor:AdministrationActor,db=env.DB){const scope=await preferenceScope(actor,db);return readSupplyPreference(db,scope.accountGroupId,scope.actorUserId);}
export async function setAdministrationPreference(actor:AdministrationActor,input:unknown,db=env.DB){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='locale'))throw new TypeError('请求格式无效。');
 const locale=parseSupplyLocale((input as {locale?:unknown}).locale),scope=await preferenceScope(actor,db);
 await runTenantTransaction(db,scope,[supplyPreferenceStatement(db,scope.accountGroupId,scope.actorUserId,locale)]);
 return readSupplyPreference(db,scope.accountGroupId,scope.actorUserId);
}
export async function setAdministrationWarehouse(actor:AdministrationActor,input:unknown,db=env.DB){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>k!=='warehouseId'))throw new TypeError('请求格式无效。');
 const warehouseId=parseSupplyWarehouse((input as {warehouseId?:unknown}).warehouseId),scope=await preferenceScope(actor,db),current=await readSupplyPreference(db,scope.accountGroupId,scope.actorUserId);
 if(current.locale!=='vi'&&current.warehouseId!==warehouseId)throw new TypeError('当前语言对应的物资库不可更改。');
 await runTenantTransaction(db,scope,[supplyPreferenceStatement(db,scope.accountGroupId,scope.actorUserId,current.locale,'',warehouseId)]);
 return readSupplyPreference(db,scope.accountGroupId,scope.actorUserId);
}
/** Configured recipient identifiers are authoritative; names are never used for language lookup. */
export async function supplyRecipientLocale(db:D1Database,s:SupplySettings):Promise<SupplyLocale>{
 if(s.recipient_user_id)return (await readSupplyPreference(db,s.account_group_id,s.recipient_user_id)).locale;
 if(!s.recipient_employee_id)return 'zh';
 const rows=(await db.prepare('SELECT DISTINCT locale FROM administration_preferences WHERE account_group_id=? AND employee_id=?').bind(s.account_group_id,s.recipient_employee_id).all<{locale:string}>()).results;
 return rows.length===1?normalizeSupplyLocale(rows[0].locale):'zh';
}
export async function supplyNotificationDestination(db:D1Database,s:SupplySettings){return {...s,locale:await supplyRecipientLocale(db,s)};}
