import { accountGroupError, readAccountGroupPrincipal, resolveAccountGroupContext, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { AccountGroupActor, TenantScope } from "../accountGroupTypes";
import { storedObjectBelongsToGroup } from "../fileCompensations";
import { runTenantTransaction, tenantRequireChanges, tenantTransactionCheck } from "../tenantTransactions";
import {assertFileIoRuntimeCurrent,fileIoRuntimePredicate,readFileIoRuntime} from './runtime';

type IoOperation = "put" | "copy" | "multipart_create" | "multipart_part" | "multipart_complete" | "multipart_abort";
type IoOptions = { operation?: IoOperation; uploadId?: string };
const LEASE_MS = 300_000;
const frozen = () => accountGroupError("ENTERPRISE_DELETION_FROZEN",409,"企业已冻结，附件操作不能继续。");

/** The callback must encompass the actual storage promise. A deadline never settles that promise. */
export async function withEnterpriseFileIo<T>(db:D1Database,scope:TenantScope,key:string,operation:()=>Promise<T>,options:IoOptions={}):Promise<T> {
  await revalidateTenantScope(db,scope);
  const personalAvatar=scope.platformRole==="standard" && key.startsWith(`profiles/${scope.actorUserId}/avatar-`)
    && !/[\\\u0000-\u001f]/u.test(key) && !key.split("/").some(part=>part===".." || part===".");
  if(!personalAvatar && !storedObjectBelongsToGroup(scope.accountGroupId,key)) throw accountGroupError("ENTERPRISE_FILE_SCOPE_INVALID",403,"附件不属于当前企业。");
  const runtime=await readFileIoRuntime(db),runtimeGate=fileIoRuntimePredicate(db,runtime);
  const id=crypto.randomUUID(),now=new Date().toISOString(),kind=options.operation ?? "put";
  const uploadId=options.uploadId ?? "";
  const checks=[tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)",scope.accountGroupId),
    tenantTransactionCheck(db,runtimeGate.sql,...runtimeGate.bindings)];
  if(kind.startsWith("multipart_") && kind!=="multipart_create") {
    checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM account_group_file_io WHERE target_group_id=? AND actor_user_id=?
      AND object_key=? AND upload_id=? AND operation='multipart_create' AND state='settled')`,scope.accountGroupId,scope.actorUserId,key,uploadId));
  }
  await runTenantTransaction(db,scope,[db.prepare(`INSERT INTO account_group_file_io
    (id,target_group_id,actor_user_id,object_key,operation,upload_id,state,lease_until,created_at,runtime_id,runtime_epoch)
    VALUES (?,?,?,?,?,?,'active',?,?,?,?)`).bind(id,scope.accountGroupId,scope.actorUserId,key,kind,uploadId,new Date(Date.now()+LEASE_MS).toISOString(),now,runtime?.runtimeId??'',runtime?.epoch??0)],{checks,requiredChanges:[0]});
  let result:T;
  try { result=await operation(); }
  catch(error) {
    // Storage rejection may mean an uncertain remote outcome. Preserve the exact key for recovery.
    await db.prepare("UPDATE account_group_file_io SET state='uncertain',settled_at=?,error_code='storage_operation_failed' WHERE id=? AND state='active'").bind(new Date().toISOString(),id).run();
    throw error;
  }
  let settledUploadId=uploadId;
  if(kind==="multipart_create") {
    const upload=result as {uploadId?:unknown;key?:unknown};
    if(typeof upload?.uploadId!=="string" || !upload.uploadId || upload.key!==key) {
      await db.prepare("UPDATE account_group_file_io SET state='uncertain',error_code='multipart_identity_missing' WHERE id=?").bind(id).run();
      throw frozen();
    }
    settledUploadId=upload.uploadId;
  }
  const settledAt=new Date().toISOString();
  // Settlement writes are platform control records, permitted even after the enterprise freezes.
  const statements=[db.prepare("UPDATE account_group_file_io SET state='settled',upload_id=?,settled_at=? WHERE id=? AND state IN('active','uncertain')").bind(settledUploadId,settledAt,id),tenantRequireChanges(db)];
  if(kind==="multipart_complete" || kind==="multipart_abort") {
    statements.push(db.prepare(`UPDATE account_group_file_io SET state='cleaned' WHERE target_group_id=? AND object_key=? AND upload_id=? AND state='settled'`)
      .bind(scope.accountGroupId,key,settledUploadId));
  }
  await db.batch(statements);
  await assertFileIoRuntimeCurrent(db,runtime);
  await revalidateTenantScope(db,scope);
  if(await db.prepare("SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?").bind(scope.accountGroupId).first()) throw frozen();
  return result;
}

/** Platform avatars are personal assets; ordinary avatars acquire their actual enterprise lease. */
export async function withAccountAvatarFileIo<T>(db:D1Database,actor:AccountGroupActor,key:string,operation:()=>Promise<T>):Promise<T> {
  const principal=await readAccountGroupPrincipal(db,actor);
  if(!key.startsWith(`profiles/${principal.id}/avatar-`) || /[\\\u0000-\u001f]/u.test(key) || key.split("/").some(part=>part===".." || part===".")) {
    throw accountGroupError("AVATAR_SCOPE_INVALID",403,"头像不属于当前账号。");
  }
  if(principal.platform_role==="platform_owner") {
    const runtime=await readFileIoRuntime(db);
    const result=await operation();
    await assertFileIoRuntimeCurrent(db,runtime);
    const current=await readAccountGroupPrincipal(db,{...actor,tokenVersion:principal.token_version});
    if(current.platform_role!=="platform_owner") throw accountGroupError("AVATAR_AUTH_CHANGED",403,"账号权限已变化。");
    return result;
  }
  const scope=await resolveAccountGroupContext(db,{...actor,tokenVersion:principal.token_version});
  if(!scope) throw frozen();
  return withEnterpriseFileIo(db,scope,key,operation);
}

export async function canReadAccountAvatar(db:D1Database,userId:string):Promise<boolean> {
  return Boolean(await db.prepare(`SELECT 1 FROM forge_users u WHERE u.id=? AND u.status='active'
    AND (u.platform_role='platform_owner' OR (u.platform_role='standard'
      AND EXISTS(SELECT 1 FROM account_group_memberships m JOIN account_groups g ON g.id=m.account_group_id
        WHERE m.user_id=u.id AND m.status='active' AND g.status='active')
      AND NOT EXISTS(SELECT 1 FROM account_group_memberships m JOIN account_group_deletion_jobs j ON j.target_group_id=m.account_group_id WHERE m.user_id=u.id)
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_accounts a JOIN account_group_deletion_jobs j ON j.id=a.job_id WHERE a.user_id=u.id)))`).bind(userId).first());
}
