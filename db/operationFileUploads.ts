import type { TenantScope } from "./accountGroupTypes";
import { operationFileScope, prepareFileSource, type FileSource } from "./operationFileAccess";
import { prepareTenantFileCompensationUpsert, processTenantFileCompensationsForRecord, storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck } from "./fileCompensations";
import { tenantObjectKey } from "./tenantScope";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { expectedHttpError } from "../lib/server/httpErrors";

/** Server-created reservation, never accepted from a browser. Failed requests remain collectable after actor revocation. */
export type OperationFileUpload = { id: string; objectKey: string; claimId: string; recordId: string; leaseUntil: string };
export async function reserveOperationFileUpload(db: D1Database, scope: TenantScope, source: FileSource, extension: string): Promise<OperationFileUpload> {
  await operationFileScope(db, { username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope });
  if (!/^[a-z0-9]{1,12}$/.test(extension)) throw expectedHttpError("invalid_request");
  const sourceChecks = await prepareFileSource(db, scope, source), id = crypto.randomUUID();
  const objectKey = tenantObjectKey(scope, `files/${scope.actorUserId}/${new Date().toISOString().slice(0, 10)}/${id}.${extension}`);
  const recordId = `${scope.actorUserId}:${id}`, leaseUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const claim = await prepareTenantFileCompensationUpsert(db, scope, { kind: "delete-unregistered-object", objectKey,
    domain: "operations-upload", recordId, reasonCode: "upload_not_registered" });
  await runTenantTransaction(db, scope, [claim.statement,
    db.prepare("UPDATE file_storage_compensations SET available_at=? WHERE account_group_id=? AND id=? AND status='pending'")
      .bind(leaseUntil, scope.accountGroupId, claim.id)],
  { checks: [...sourceChecks, tenantObjectKeyReferenceCheck(db, scope, objectKey)], requiredChanges: [0, 1] });
  return { id, objectKey, claimId: claim.id, recordId, leaseUntil };
}
export function completeOperationFileUpload(db: D1Database, scope: TenantScope, upload: OperationFileUpload, objectKey: string) {
  if (upload.objectKey !== objectKey || upload.recordId !== `${scope.actorUserId}:${upload.id}`) throw expectedHttpError("access_denied");
  // Also validate path ownership. Its ordinary claim check cannot be used here because our own reservation is intentionally pending.
  if (!storedObjectBelongsToGroup(scope.accountGroupId, objectKey)) throw expectedHttpError("access_denied");
  const predicate = `account_group_id=? AND id=? AND object_key=? AND record_id=? AND domain='operations-upload'
    AND kind='delete-unregistered-object' AND status='pending' AND available_at=? AND available_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
  const bindings = [scope.accountGroupId, upload.claimId, objectKey, upload.recordId, upload.leaseUntil];
  return { checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM file_storage_compensations WHERE ${predicate})`, ...bindings),
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM file_storage_compensations c WHERE c.account_group_id=? AND c.object_key=? AND c.id<>?
      AND c.kind='delete-unregistered-object' AND (c.status IN ('pending','processing') OR (c.status='resolved' AND c.reason_code='object_deleted')))`,
    scope.accountGroupId, objectKey, upload.claimId)],
  statement: db.prepare(`UPDATE file_storage_compensations SET status='resolved',reason_code='object_retained_by_reference',updated_at=?,resolved_at=?
    WHERE ${predicate}`).bind(new Date().toISOString(), new Date().toISOString(), ...bindings) };
}
export async function abandonOperationFileUpload(db: D1Database, bucket: R2Bucket, scope: TenantScope, upload: OperationFileUpload) {
  // Optional acceleration only. The pre-existing future claim survives failures, revocation and process interruption.
  try {
    await runTenantTransaction(db, scope, [db.prepare(`UPDATE file_storage_compensations SET available_at=?,updated_at=?
      WHERE account_group_id=? AND id=? AND object_key=? AND record_id=? AND domain='operations-upload' AND status='pending'`)
      .bind(new Date().toISOString(), new Date().toISOString(), scope.accountGroupId, upload.claimId, upload.objectKey, `${scope.actorUserId}:${upload.id}`)]);
    await processTenantFileCompensationsForRecord(db, bucket, scope, "operations-upload", `${scope.actorUserId}:${upload.id}`);
  } catch { /* The durable reservation remains authoritative; preserve the original request failure. */ }
}
