import {env} from 'cloudflare:workers';
import {emptyRecordFilter,parseRecordGroupKey,parseRecordPage,parseVisibilityMutation,type SupplyRecordGroups,type SupplyRecordDetails,type SupplyRecordGroup,type SupplyRecordFilter,type SupplyRecordView,type SupplyVisibility} from '../features/administration/recordContracts';
import {supplyAccess,supplyProcessingAccess,managementPredicate,RECORD_COLUMNS,type AdministrationActor} from './administration';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {expectedHttpError} from '../lib/server/httpErrors';
import {warehouseSql,translatedSupplyRow} from './administrationWarehouses';
import {supplyProcessingPredicate} from './administrationRouting';
import {effectiveQuantitySql,issuedQuantitySql,pendingQuantitySql} from './administrationQuantities';
const visibility=`COALESCE((SELECT v.deleted FROM administration_request_visibility v WHERE v.account_group_id=r.account_group_id AND v.request_id=r.id ORDER BY v.version DESC LIMIT 1),0)`;
/** A purged record keeps its accounting history but must never surface in the recycle bin again. */
const notPurged=`COALESCE((SELECT json_extract(v.request_json,'$.action') FROM administration_request_visibility v WHERE v.account_group_id=r.account_group_id AND v.request_id=r.id ORDER BY v.version DESC LIMIT 1),'')<>'purge_record'`;
const rejected=`EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id)`;
/** Filter predicates are appended to the tenant/visibility scope; bindings stay positional. */
function recordFilterSql(filter:SupplyRecordFilter,bindings:unknown[]){
 const clauses:string[]=[];
 if(filter.q){const pattern=`%${filter.q.replace(/[\\%_]/g,value=>`\\${value}`)}%`;clauses.push(`(r.requester_name LIKE ? ESCAPE '\\' OR r.requester_username LIKE ? ESCAPE '\\' OR r.item_name LIKE ? ESCAPE '\\' OR r.translations_json LIKE ? ESCAPE '\\')`);bindings.push(pattern,pattern,pattern,pattern);}
 if(filter.from){clauses.push('r.created_at>=?');bindings.push(filter.from);}
 if(filter.to){clauses.push('r.created_at<=?');bindings.push(filter.to);}
 if(filter.status==='rejected')clauses.push(rejected);
 else if(filter.status){clauses.push(`r.status=? AND NOT ${rejected}`);bindings.push(filter.status);}
 return clauses.length?' AND '+clauses.join(' AND '):'';
}
export async function supplyRecordGroups(actor:AdministrationActor,trash=false,page=1,db=env.DB,filter:SupplyRecordFilter=emptyRecordFilter):Promise<SupplyRecordGroups>{
 parseRecordPage(page);const {scope}=await supplyProcessingAccess(actor,db),group='r.item_id,r.item_name,r.specification,r.unit',bindings:unknown[]=[scope.accountGroupId,Number(trash)],filterSql=recordFilterSql(filter,bindings),where=`${warehouseSql(scope,'r')} AND r.account_group_id=? AND ${visibility}=?`+(trash?` AND ${notPurged}`:'')+filterSql;
 const access=supplyProcessingPredicate(scope,'r.handler_kind');bindings.push(...access.bindings);
 const scopedWhere=where+' AND '+access.sql;
 const [rows,total]=await Promise.all([db.prepare(`SELECT json_array(${group}) key,max(r.translations_json) translations_json,r.item_id itemId,r.item_name itemName,r.specification,r.unit,count(*) count,sum(${effectiveQuantitySql}) quantity,sum(r.quantity) requestedQuantity,sum(${issuedQuantitySql}) issuedQuantity,sum(${pendingQuantitySql}) pendingQuantity,sum(r.quantity-${effectiveQuantitySql}) returnedQuantity,sum(CASE WHEN r.status='pending' AND NOT EXISTS(SELECT 1 FROM administration_rejection_lines x WHERE x.account_group_id=r.account_group_id AND x.request_id=r.id) THEN 1 ELSE 0 END) pendingCount,max(r.created_at) latestAt FROM administration_requests r WHERE ${scopedWhere} GROUP BY ${group} ORDER BY latestAt DESC,key ASC LIMIT 25 OFFSET ?`).bind(...bindings,(page-1)*25).all<SupplyRecordGroup>(),db.prepare(`SELECT count(*) total FROM (SELECT 1 FROM administration_requests r WHERE ${scopedWhere} GROUP BY ${group})`).bind(...bindings).first<{total:number}>()]);
 await supplyProcessingAccess(actor,db);return {groups:rows.results.map(r=>translatedSupplyRow(r)),total:total?.total??0,page,pageSize:25};
}
export async function supplyRecordGroup(actor:AdministrationActor,key:string,trash=false,page=1,db=env.DB,filter:SupplyRecordFilter=emptyRecordFilter):Promise<SupplyRecordDetails>{
 const tuple=parseRecordGroupKey(key);parseRecordPage(page);const {scope}=await supplyProcessingAccess(actor,db),bindings:unknown[]=[scope.accountGroupId,Number(trash),...tuple],where=`${warehouseSql(scope,'r')} AND r.account_group_id=? AND ${visibility}=? AND r.item_id=? AND r.item_name=? AND r.specification=? AND r.unit=?`+(trash?` AND ${notPurged}`:'')+recordFilterSql(filter,bindings);
 const access=supplyProcessingPredicate(scope,'r.handler_kind');bindings.push(...access.bindings);
 const scopedWhere=where+' AND '+access.sql;
 const [rows,total]=await Promise.all([db.prepare(`SELECT ${RECORD_COLUMNS} FROM administration_requests r WHERE ${scopedWhere} ORDER BY r.created_at DESC,r.id DESC LIMIT 25 OFFSET ?`).bind(...bindings,(page-1)*25).all<SupplyRecordView>(),db.prepare(`SELECT count(*) total FROM administration_requests r WHERE ${scopedWhere}`).bind(...bindings).first<{total:number}>()]);await supplyProcessingAccess(actor,db);return {records:rows.results.map(r=>translatedSupplyRow(r)),total:total?.total??0,page,pageSize:25};
}
/** The export reads the same scoped rows as the grouped views; truncation is reported to the caller. */
export async function supplyRecordExport(actor:AdministrationActor,trash=false,filter:SupplyRecordFilter=emptyRecordFilter,db=env.DB):Promise<{records:SupplyRecordView[];truncated:boolean;limit:number}>{
 const limit=5000,{scope}=await supplyProcessingAccess(actor,db),bindings:unknown[]=[scope.accountGroupId,Number(trash)],where=`${warehouseSql(scope,'r')} AND r.account_group_id=? AND ${visibility}=?`+(trash?` AND ${notPurged}`:'')+recordFilterSql(filter,bindings);
 const access=supplyProcessingPredicate(scope,'r.handler_kind');bindings.push(...access.bindings);const scopedWhere=where+' AND '+access.sql;
 const rows=await db.prepare(`SELECT ${RECORD_COLUMNS} FROM administration_requests r WHERE ${scopedWhere} ORDER BY r.created_at DESC,r.id DESC LIMIT ${limit+1}`).bind(...bindings).all<SupplyRecordView>();
 await supplyProcessingAccess(actor,db);return {records:rows.results.slice(0,limit).map(r=>translatedSupplyRow(r)),truncated:rows.results.length>limit,limit};
}
export async function changeSupplyVisibility(actor:AdministrationActor,action:'trash_record'|'restore_record',input:unknown,db=env.DB):Promise<SupplyVisibility&{replayed:boolean}>{
 const value=parseVisibilityMutation(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope),canonical=JSON.stringify({action,...value});
 if(!await db.prepare(`SELECT 1 FROM administration_requests WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.requestId).first())throw expectedHttpError('resource_not_found');
 const current=async():Promise<SupplyVisibility>=>{const row=await db.prepare('SELECT request_id requestId,deleted,version,deleted_at deletedAt,deleted_by deletedBy FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1').bind(group,value.requestId).first<SupplyVisibility>();return row?{...row,deleted:!!row.deleted}:{requestId:value.requestId,deleted:false,version:0,deletedAt:'',deletedBy:''};};
 const replay=async()=>{const saved=await db.prepare('SELECT actor_id,request_json FROM administration_request_visibility WHERE account_group_id=? AND id=?').bind(group,value.id).first<{actor_id:string;request_json:string}>();if(!saved)return null;if(saved.actor_id!==scope.actorUserId||saved.request_json!==canonical)throw expectedHttpError('state_conflict');await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});return {...await current(),replayed:true};};
 const prior=await replay();if(prior)return prior;
 const deleted=action==='trash_record',now=new Date().toISOString();
 try{await runTenantTransaction(db,scope,[db.prepare('INSERT INTO administration_request_visibility(account_group_id,id,request_id,version,deleted,action,actor_id,request_json,deleted_at,deleted_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(group,value.id,value.requestId,value.version+1,Number(deleted),action,scope.actorUserId,canonical,deleted?now:'',deleted?scope.actorUsername:'',now)],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings),tenantTransactionCheck(db,'EXISTS(SELECT 1 FROM administration_requests WHERE account_group_id=? AND id=?)',group,value.requestId),tenantTransactionCheck(db,`COALESCE((SELECT json_extract(request_json,'$.action') FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1),'')<>'purge_record'`,group,value.requestId),tenantTransactionCheck(db,'COALESCE((SELECT max(version) FROM administration_request_visibility WHERE account_group_id=? AND request_id=?),0)=?',group,value.requestId,value.version),tenantTransactionCheck(db,`COALESCE((SELECT deleted FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1),0)=?`,group,value.requestId,Number(!deleted))]});}catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return {...await current(),replayed:false};
}
/**
 * Permanent removal from the recycle bin. Accounting history, stock movements and Base entries are
 * deliberately untouched: the purge is recorded as one more visibility event whose canonical request
 * names the purge action, and every listing filters those records out for good.
 */
export async function purgeSupplyRecord(actor:AdministrationActor,input:unknown,db=env.DB):Promise<SupplyVisibility&{replayed:boolean}>{
 const value=parseVisibilityMutation(input),{scope}=await supplyAccess(actor,db,true),group=scope.accountGroupId,guard=managementPredicate(scope),canonical=JSON.stringify({action:'purge_record',...value});
 if(!await db.prepare(`SELECT 1 FROM administration_requests WHERE account_group_id=? AND ${warehouseSql(scope)} AND id=?`).bind(group,value.requestId).first())throw expectedHttpError('resource_not_found');
 const view=async():Promise<SupplyVisibility>=>{const row=await db.prepare('SELECT request_id requestId,deleted,version,deleted_at deletedAt,deleted_by deletedBy FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1').bind(group,value.requestId).first<SupplyVisibility>();return row?{...row,deleted:!!row.deleted}:{requestId:value.requestId,deleted:false,version:0,deletedAt:'',deletedBy:''};};
 const replay=async()=>{const saved=await db.prepare('SELECT actor_id,request_json FROM administration_request_visibility WHERE account_group_id=? AND id=?').bind(group,value.id).first<{actor_id:string;request_json:string}>();if(!saved)return null;if(saved.actor_id!==scope.actorUserId||saved.request_json!==canonical)throw expectedHttpError('state_conflict');await runTenantTransaction(db,scope,[],{checks:[tenantTransactionCheck(db,guard.sql,...guard.bindings)]});return {...await view(),replayed:true};};
 const prior=await replay();if(prior)return prior;
 const latest=await db.prepare(`SELECT deleted,version,COALESCE(json_extract(request_json,'$.action'),'') action FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1`).bind(group,value.requestId).first<{deleted:number;version:number;action:string}>();
 if(!latest||!latest.deleted||latest.version!==value.version||latest.action==='purge_record')throw expectedHttpError('state_conflict');
 const now=new Date().toISOString();
 try{
  await runTenantTransaction(db,scope,[db.prepare('INSERT INTO administration_request_visibility(account_group_id,id,request_id,version,deleted,action,actor_id,request_json,deleted_at,deleted_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(group,value.id,value.requestId,value.version+1,1,'trash_record',scope.actorUserId,canonical,now,scope.actorUsername,now)],{checks:[
   tenantTransactionCheck(db,guard.sql,...guard.bindings),
   tenantTransactionCheck(db,'EXISTS(SELECT 1 FROM administration_requests WHERE account_group_id=? AND id=?)',group,value.requestId),
   tenantTransactionCheck(db,'COALESCE((SELECT max(version) FROM administration_request_visibility WHERE account_group_id=? AND request_id=?),0)=?',group,value.requestId,value.version),
   tenantTransactionCheck(db,`COALESCE((SELECT deleted FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1),0)=1`,group,value.requestId),
   tenantTransactionCheck(db,`COALESCE((SELECT json_extract(request_json,'$.action') FROM administration_request_visibility WHERE account_group_id=? AND request_id=? ORDER BY version DESC LIMIT 1),'')<>'purge_record'`,group,value.requestId),
  ]});
 }catch(error){const saved=await replay();if(saved)return saved;throw error;}
 return {...await view(),replayed:false};
}
