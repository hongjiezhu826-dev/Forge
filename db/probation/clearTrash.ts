import type { ProbationTrashClearResult } from "../../lib/probation/trashTypes";
import { DomainError,expectedHttpError } from "../../lib/server/httpErrors";
import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { processTenantFileCompensationsForRecord } from "../fileCompensations";
import { tenantMutationGuard } from "../tenantScope";
import { runTenantTransaction,tenantRequireChanges,tenantTransactionCheck } from "../tenantTransactions";
import { probationAccess } from "./access";
import { requireHr } from "./people";
import { hash,requestKey } from "./requests";

const domain="probation-trash-purge";
const action="clear_probation_trash";
const entity="probation-trash";
const chunkSize=250;
type TrashBoundary={id:string;revision:number;deletedAt:string;retained:number};
type Receipt={snapshot:string;deletedCount:number;retainedCount:number};

// Nominations may still be in a period document or in a separately stored, published entry.
// Live qualification reviews hold the source reference in their own column.
function boundary(scope:TenantScope){
  const access=probationAccess(scope,"manage-trash");
  const sql=`WITH tenant(g) AS (VALUES(?)), evidence(id) AS MATERIALIZED (
    SELECT json_extract(CASE WHEN json_valid(q.probation_evidence) THEN q.probation_evidence END,'$.caseId')
      FROM qualification_review_cases q JOIN tenant ON q.account_group_id=tenant.g WHERE q.probation_evidence<>''
    UNION SELECT json_extract(ref.value,'$.caseId') FROM tm_review_periods p JOIN tenant ON p.account_group_id=tenant.g
      JOIN json_tree(p.document) ref WHERE instr(p.document,'"probationEvidence"')>0 AND ref.key='probationEvidence' AND ref.type='object'
    UNION SELECT json_extract(ref.value,'$.caseId') FROM tm_review_entries p JOIN tenant ON p.account_group_id=tenant.g
      JOIN json_tree(p.payload) ref WHERE instr(p.payload,'"probationEvidence"')>0 AND ref.key='probationEvidence' AND ref.type='object'
  ), trash AS (
    SELECT c.id,c.revision,c.deleted_at AS deletedAt,EXISTS(SELECT 1 FROM evidence WHERE evidence.id=c.id) AS retained
    FROM probation_cases c WHERE c.deleted_at IS NOT NULL AND (${access.sql})
  )`;
  return {sql,bindings:[scope.accountGroupId,...access.bindings]};
}
export function trashBoundaryStatement(db:D1Database,scope:TenantScope){
  const query=boundary(scope);
  return db.prepare(query.sql+" SELECT id,revision,deletedAt,retained FROM trash ORDER BY id").bind(...query.bindings);
}
export async function trashClearPreview(scope:TenantScope,rows:TrashBoundary[]){
  const retainedCount=rows.reduce((n,row)=>n+row.retained,0);
  return {clearSnapshot:await hash([scope.accountGroupId,scope.actorUserId,rows]),clearableCount:rows.length-retainedCount,retainedCount};
}
function changed():never{
  throw new DomainError({code:"PROBATION_TRASH_CHANGED",status:409,publicMessage:"回收站中的档案、权限或证据引用已变化，请重新读取后确认。",reasonCode:"probation_trash_changed"});
}
async function cleanup(db:D1Database,scope:TenantScope,key:string,files?:R2Bucket){
  const pending=()=>db.prepare(`SELECT 1 FROM file_storage_compensations WHERE account_group_id=? AND domain=? AND record_id=? AND status<>'resolved' LIMIT 1`)
    .bind(scope.accountGroupId,domain,key).first();
  if(!await pending())return false;
  if(files)try {await processTenantFileCompensationsForRecord(db,files,scope,domain,key);} catch {return true;}
  return Boolean(await pending());
}

/** Delete only the complete, revalidated preview. Its audit receipt survives the case FK cascades. */
export async function clearProbationTrash(db:D1Database,scope:TenantScope,requestId:string,snapshot:string,files?:R2Bucket):Promise<ProbationTrashClearResult>{
  requireHr(scope);
  requestKey(requestId);
  if(typeof snapshot!=="string" || !/^[a-f0-9]{64}$/.test(snapshot))throw expectedHttpError("invalid_request");
  await revalidateTenantScope(db,scope);
  const group=scope.accountGroupId;
  const receiptId="probation-trash-"+await hash([group,scope.actorUserId,requestId]);
  const guard=tenantMutationGuard(scope);
  async function replay(){
    const stored=await db.prepare(`SELECT after_snapshot FROM account_group_audit_events
      WHERE id=? AND account_group_id=? AND actor_user_id=? AND action=? AND entity_type=? AND (${guard.sql})`)
      .bind(receiptId,group,scope.actorUserId,action,entity,...guard.bindings).first<string>("after_snapshot");
    if(!stored)return null;
    const prior:Receipt=JSON.parse(stored);
    if(prior.snapshot!==snapshot)changed();
    return {deletedCount:prior.deletedCount,retainedCount:prior.retainedCount,cleanupPending:await cleanup(db,scope,receiptId,files)};
  }
  const previous=await replay();
  if(previous)return previous;
  const rows=(await trashBoundaryStatement(db,scope).all<TrashBoundary>()).results;
  const preview=await trashClearPreview(scope,rows);
  if(preview.clearSnapshot!==snapshot){
    const raced=await replay(); if(raced)return raced;
    changed();
  }
  const state=boundary(scope);
  const checks=[tenantTransactionCheck(db,`(${state.sql} SELECT count(*) FROM trash)=?`,...state.bindings,rows.length)];
  const statements:D1PreparedStatement[]=[];
  const now=new Date().toISOString();
  for(let i=0;i<rows.length;i+=chunkSize){
    const chunk=rows.slice(i,i+chunkSize);
    const tuples=chunk.map(row=>[row.id,row.revision,row.deletedAt,row.retained]);
    checks.push(tenantTransactionCheck(db,`NOT EXISTS(${state.sql}
      SELECT 1 FROM json_each(?) expected LEFT JOIN trash ON trash.id=json_extract(expected.value,'$[0]')
      WHERE trash.id IS NULL OR trash.revision<>json_extract(expected.value,'$[1]') OR trash.deletedAt<>json_extract(expected.value,'$[2]')
        OR trash.retained<>json_extract(expected.value,'$[3]'))`,...state.bindings,JSON.stringify(tuples)));
    const ids=chunk.filter(row=>!row.retained).map(row=>row.id);
    if(!ids.length)continue;
    const selected=JSON.stringify(ids);
    // All normal probation uploads use this exact tenant/case namespace. Never enqueue an unrelated object's key.
    statements.push(db.prepare(`INSERT INTO file_storage_compensations(account_group_id,id,kind,object_key,domain,record_id,reason_code,status,attempts,
      available_at,last_error_code,created_at,updated_at,resolved_at)
      SELECT f.account_group_id,?||':'||f.id,'delete-unregistered-object',f.object_key,?,?,'record_deleted_cleanup_pending','pending',0,?,'',?,?,''
      FROM probation_files f WHERE f.account_group_id=? AND f.case_id IN (SELECT value FROM json_each(?))
      AND instr(f.object_key,'account-groups/'||f.account_group_id||'/probation/'||f.case_id||'/')=1`)
      .bind(receiptId,domain,receiptId,now,now,now,group,selected));
    statements.push(db.prepare(`DELETE FROM probation_cases WHERE account_group_id=? AND deleted_at IS NOT NULL AND id IN (SELECT value FROM json_each(?))`)
      .bind(group,selected),tenantRequireChanges(db,ids.length));
  }
  const receipt:Receipt={snapshot,deletedCount:preview.clearableCount,retainedCount:preview.retainedCount};
  statements.push(db.prepare(`INSERT INTO account_group_audit_events(id,account_group_id,actor_user_id,actor_username,actor_platform_role,action,
    entity_type,entity_id,before_snapshot,after_snapshot,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(receiptId,group,scope.actorUserId,scope.actorUsername,scope.platformRole,action,entity,receiptId,JSON.stringify({total:rows.length}),JSON.stringify(receipt),now));
  try{await runTenantTransaction(db,scope,statements,{checks,requiredChanges:[statements.length-1]});}
  catch(error){
    const raced=await replay(); if(raced)return raced;
    if(error instanceof DomainError && error.code==="STATE_CONFLICT")changed();
    throw error;
  }
  return {deletedCount:receipt.deletedCount,retainedCount:receipt.retainedCount,cleanupPending:await cleanup(db,scope,receiptId,files)};
}
