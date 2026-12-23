import type { TenantScope } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import { tenantObjectKeyReferenceCheck } from "./fileCompensations";
import { tenantTransactionCheck } from "./tenantTransactions";
import { fileFingerprint as fingerprint, filePermission } from "./operationFileAccess";

/** Metadata references stay in the same enterprise. No cross-enterprise object copy or cleanup is performed. */
export async function prepareTemplateProjectFiles(db: D1Database, scope: TenantScope, templateId: string, projectId: string) {
  const permission = filePermission(scope);
  const access = `f.source_module='template' AND f.source_id=? AND f.project_id='' AND ${permission.sql}`;
  const bindings = [templateId, ...permission.bindings];
  const files = (await db.prepare(`SELECT f.*,${fingerprint} AS fingerprint FROM forge_files f WHERE ${access} ORDER BY f.id LIMIT 161`)
    .bind(...bindings).all<Record<string, unknown>>()).results ?? [];
  if (files.length > 160) throw expectedHttpError("payload_too_large");
  const checks = [tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM forge_files f WHERE ${access}
    AND f.id NOT IN(SELECT value FROM json_each(?)))`, ...bindings, JSON.stringify(files.map((r) => r.id)))];
  const statements: D1PreparedStatement[] = [], keys = new Set<string>(), now = new Date().toISOString();
  for (const file of files) {
    const key = String(file.object_key);
    checks.push(tenantTransactionCheck(db,
      `EXISTS(SELECT 1 FROM forge_files f WHERE f.id=? AND ${access} AND ${fingerprint}=?)`, file.id, ...bindings, file.fingerprint));
    if (keys.has(key)) continue;
    keys.add(key);
    const existing = `EXISTS(SELECT 1 FROM forge_files x WHERE x.account_group_id=? AND x.source_module='template-instance'
      AND x.source_id=? AND x.project_id=? AND x.object_key=?)`;
    const targetBindings = [scope.accountGroupId, templateId, projectId, key];
    if (await db.prepare(`SELECT 1 WHERE ${existing}`).bind(...targetBindings).first()) {
      checks.push(tenantTransactionCheck(db, existing, ...targetBindings));
      continue;
    }
    checks.push(tenantObjectKeyReferenceCheck(db, scope, key));
    statements.push(db.prepare(`INSERT INTO forge_files(account_group_id,id,owner_username,object_key,original_name,content_type,size,sensitivity,visibility,
      source_module,source_id,project_id,tags,extraction_status,extracted_text,review_due,retention_until,created_at,updated_at)
      SELECT ?,?,?,f.object_key,f.original_name,f.content_type,f.size,f.sensitivity,
        CASE WHEN f.sensitivity='normal' AND f.visibility<>'personal' THEN 'project' ELSE 'personal' END,
        'template-instance',?,?,f.tags,f.extraction_status,f.extracted_text,f.review_due,f.retention_until,?,?
      FROM forge_files f WHERE f.id=? AND ${access} AND ${fingerprint}=? AND NOT ${existing}`)
      .bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, templateId, projectId, now, now,
        file.id, ...bindings, file.fingerprint, ...targetBindings));
  }
  return { statements, checks, count: statements.length };
}
