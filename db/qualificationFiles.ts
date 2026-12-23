import { env } from "cloudflare:workers";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";
import { EXAMPLE_GROUP_ID } from "./tenantTables";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantObjectKeyReferenceCheck } from "./fileCompensations";

export type QualificationUpload = {
  id: string; account_group_id: string; object_key: string; owner_username: string;
  entity_type: "standard" | "employee" | "review_case"; entity_id: string;
  original_name: string; content_type: string; expected_size: number; upload_id: string;
  status: "uploading" | "ready" | "deleting" | "deleted" | "failed";
  created_at: string; updated_at: string;
};
const database = () => (env as { DB: D1Database }).DB;

export function isQualificationObjectKeyInGroup(scope: TenantScope, key: string) {
  if (!key || /[\\\u0000-\u001f\u007f]/u.test(key) || key.split("/").some((part) => !part || part === "." || part === "..")) return false;
  return key.startsWith(`account-groups/${scope.accountGroupId}/qualification/`)
    || (scope.accountGroupId === EXAMPLE_GROUP_ID && key.startsWith("qualification/"));
}

export async function findQualificationUpload(scope: TenantScope, key: string) {
  const db = database();
  await revalidateTenantScope(db, scope);
  if (!isQualificationObjectKeyInGroup(scope, key)) return null;
  return db.prepare("SELECT * FROM qualification_material_uploads WHERE account_group_id=? AND object_key=? LIMIT 1")
    .bind(scope.accountGroupId, key).first<QualificationUpload>();
}

export async function beginQualificationUpload(scope: TenantScope, input: {
  materialId: string; objectKey: string; entityType: string; entityId: string; name: string; contentType: string; size: number; uploadedAt: string;
}) {
  if (!["owner", "site_admin", "hrbp", "hr_specialist", "admin", "hrvp", "compensation_performance", "member"].includes(scope.effectiveRole)
    || !input.objectKey.startsWith(`account-groups/${scope.accountGroupId}/qualification/`)
    || !isQualificationObjectKeyInGroup(scope, input.objectKey)) throw expectedHttpError("access_denied");
  const db = database();
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO qualification_material_uploads
    (account_group_id,id,object_key,owner_username,entity_type,entity_id,original_name,content_type,expected_size,status,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,'uploading',?,?)`)
    .bind(scope.accountGroupId, input.materialId, input.objectKey, scope.actorUsername, input.entityType, input.entityId,
      input.name, input.contentType, input.size, input.uploadedAt, input.uploadedAt)], { requiredChanges: [0] });
}

export async function setQualificationMultipartId(scope: TenantScope, key: string, uploadId: string) {
  const db = database();
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE qualification_material_uploads SET upload_id=?,updated_at=?
    WHERE account_group_id=? AND object_key=? AND owner_username=? AND status='uploading' AND upload_id=''`)
    .bind(uploadId, new Date().toISOString(), scope.accountGroupId, key, scope.actorUsername)], { requiredChanges: [0] });
}

export async function finishQualificationUpload(scope: TenantScope, key: string) {
  const db = database();
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE qualification_material_uploads SET status='ready',updated_at=?
    WHERE account_group_id=? AND object_key=? AND owner_username=? AND status='uploading'`)
    .bind(new Date().toISOString(), scope.accountGroupId, key, scope.actorUsername)], { requiredChanges: [0] });
}

export async function endQualificationUpload(scope: TenantScope, key: string, status: "failed" | "deleted") {
  const db = database();
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE qualification_material_uploads SET status=?,updated_at=?
    WHERE account_group_id=? AND object_key=? AND (owner_username=? OR ? IN ('owner','site_admin','hrvp','hr_specialist','member','admin','hrbp','compensation_performance'))`)
    .bind(status, new Date().toISOString(), scope.accountGroupId, key, scope.actorUsername, scope.effectiveRole)]);
}

/** New references must resolve to completed metadata; legacy paths belong only to Example Organization. */
export function qualificationMaterialReferenceChecks(db: D1Database, scope: TenantScope, keys: readonly string[]) {
  return [...new Set(keys.filter(Boolean))].flatMap((key) => {
    if (!isQualificationObjectKeyInGroup(scope, key)) throw expectedHttpError("resource_not_found");
    const referenceCheck = key.startsWith("qualification/")
      ? tenantTransactionCheck(db, `?=? AND NOT EXISTS(SELECT 1 FROM qualification_material_uploads
          WHERE account_group_id=? AND object_key=? AND status IN ('deleting','deleted','failed'))`,
        scope.accountGroupId, EXAMPLE_GROUP_ID, scope.accountGroupId, key)
      : tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM qualification_material_uploads
          WHERE account_group_id=? AND object_key=? AND status='ready')`, scope.accountGroupId, key);
    return [tenantObjectKeyReferenceCheck(db, scope, key), referenceCheck];
  });
}

export function qualificationReferenceKeys(value: unknown): string[] {
  const keys = new Set<string>();
  function visit(item: unknown, depth: number) {
    if (!item || typeof item !== "object") return;
    if (depth > 50) throw expectedHttpError("invalid_request");
    if (Array.isArray(item)) { for (const child of item) visit(child, depth + 1); return; }
    for (const [name, child] of Object.entries(item)) {
      if (name === "objectKey" && typeof child === "string" && child) keys.add(child);
      else if (child && typeof child === "object") visit(child, depth + 1);
    }
  }
  visit(value, 0);
  if (keys.size > 5_000) throw expectedHttpError("payload_too_large");
  return [...keys];
}

export async function claimQualificationUploadDeletion(scope: TenantScope, key: string, input: { name: string; contentType: string; size: number }) {
  if (!isQualificationObjectKeyInGroup(scope, key)) throw expectedHttpError("resource_not_found");
  const db = database();
  const now = new Date().toISOString();
  const checks = [
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM qualification_workspaces w
      WHERE w.account_group_id=? AND (NOT json_valid(w.payload) OR EXISTS(
        SELECT 1 FROM json_tree(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END) j WHERE j.key='objectKey' AND j.value=?)))`, scope.accountGroupId, key),
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM qualification_review_cases c
      WHERE c.account_group_id=? AND (NOT json_valid(c.employee_snapshot) OR NOT json_valid(c.standard_snapshot)
        OR EXISTS(SELECT 1 FROM json_tree(CASE WHEN json_valid(c.employee_snapshot) THEN c.employee_snapshot ELSE '{}' END) j WHERE j.key='objectKey' AND j.value=?)
        OR EXISTS(SELECT 1 FROM json_tree(CASE WHEN json_valid(c.standard_snapshot) THEN c.standard_snapshot ELSE '{}' END) j WHERE j.key='objectKey' AND j.value=?)))`,
    scope.accountGroupId, key, key),
  ];
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO qualification_material_uploads
      (id,account_group_id,object_key,owner_username,entity_type,entity_id,original_name,content_type,expected_size,status,created_at,updated_at)
      VALUES (?,?,?,?,'standard','legacy',?,?,?,'deleting',?,?)
      ON CONFLICT(object_key) DO UPDATE SET status='deleting',updated_at=excluded.updated_at
      WHERE qualification_material_uploads.account_group_id=excluded.account_group_id
        AND qualification_material_uploads.status IN ('ready','deleting')
        AND (qualification_material_uploads.owner_username=? OR ? IN ('owner','site_admin','hrvp','hr_specialist','member','admin','hrbp','compensation_performance'))`)
    .bind(crypto.randomUUID(), scope.accountGroupId, key, scope.actorUsername, input.name, input.contentType, input.size, now, now,
      scope.actorUsername, scope.effectiveRole)], { checks, requiredChanges: [0] });
}
