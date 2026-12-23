import { env } from "cloudflare:workers";

import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { hashLogSubject, logServerEvent } from "../lib/server/safeLogger";
import type { TenantScope } from "./accountGroupTypes";
import { tenantTransactionCheck } from "./tenantTransactions";
import { tenantBindings, tenantMutationGuard } from "./tenantScope";
import { EXAMPLE_GROUP_ID } from "./tenantTables";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";

export type FileCompensationKind =
  | "delete-unregistered-object"
  | "post-registration-failure";

export type FileCompensationInput = {
  kind: FileCompensationKind;
  objectKey: string;
  domain: string;
  recordId?: string;
  reasonCode: string;
};

type CompensationRow = {
  account_group_id: string;
  id: string;
  kind: string;
  object_key: string;
  domain: string;
  record_id: string;
  reason_code: string;
  status: string;
  attempts: number;
  available_at: string;
};

const SAFE_DOMAIN = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const SAFE_REASON = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const AMBIGUOUS_HASH_FIELD = /[\r\n\u0000]/u;
const CLAIM_LEASE_MS = 5 * 60 * 1_000;
const MAX_RETRY_MS = 60 * 60 * 1_000;
export const PROJECT_PURGE_PENDING_REASON = "project_purge_cleanup";
export const PROJECT_PURGE_RETAINED_REASON = "object_retained_by_reference";
export const PROJECT_PURGE_DELETED_REASON = "object_deleted";

const DELETE_OBJECT_BLOCKING_PREDICATE = `c.kind='delete-unregistered-object' AND (
  c.status IN ('pending','processing')
  OR (c.status='resolved' AND c.reason_code='${PROJECT_PURGE_DELETED_REASON}')
)`;

export function storedObjectBelongsToGroup(groupId: string, key: string): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/u.test(groupId) || !key || key.length > 1024
    || /[\\\u0000-\u001f\u007f]/u.test(key) || key.split("/").some((part) => !part || part === "." || part === "..")) return false;
  if (key.startsWith("account-groups/")) return key.startsWith(`account-groups/${groupId}/`);
  return groupId === EXAMPLE_GROUP_ID
    && /^(?:files|project-deliverables|messages|knowledge-intake|compensation-intelligence|recruitment-os|recruitment-mail|qualification)\//u.test(key);
}

/** Include in the same guarded transaction that creates a tenant-owned reference. */
export function tenantObjectKeyReferenceCheck(db: D1Database, scope: TenantScope, objectKey: string) {
  tenantBindings(scope);
  if (!storedObjectBelongsToGroup(scope.accountGroupId, objectKey)) throw expectedHttpError("access_denied");
  return tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM file_storage_compensations c
    WHERE c.account_group_id=? AND c.object_key=? AND ${DELETE_OBJECT_BLOCKING_PREDICATE})`, scope.accountGroupId, objectKey);
}

export function objectKeyReferenceClaimStatements(db: D1Database, objectKey: string) {
  const claimId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  return {
    claim: db.prepare(`INSERT INTO forge_entity_revisions(
      id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at
    ) VALUES(?,'object-key-reference-claim',?,0,'{}','',CASE WHEN ?='' OR NOT EXISTS (
      SELECT 1 FROM file_storage_compensations c
      WHERE c.object_key=? AND ${DELETE_OBJECT_BLOCKING_PREDICATE}
    ) THEN 'object-key-writer' ELSE NULL END,?)`).bind(
      claimId, claimId, objectKey, objectKey, createdAt,
    ),
    release: db.prepare(`DELETE FROM forge_entity_revisions
      WHERE id=? AND entity_type='object-key-reference-claim'`).bind(claimId),
  };
}

export async function canReferenceObjectKey(db: D1Database, objectKey: string): Promise<boolean> {
  if (!objectKey) return true;
  const blocked = await db.prepare(`SELECT 1 AS blocked FROM file_storage_compensations c
    WHERE c.object_key=? AND ${DELETE_OBJECT_BLOCKING_PREDICATE} LIMIT 1`)
    .bind(objectKey).first<{ blocked: number }>();
  return !blocked;
}

export function prepareProjectPurgeClaimsStatement(
  db: D1Database,
  projectId: string,
  additionalObjectKeys: string[] = [],
): D1PreparedStatement {
  const createdAt = new Date().toISOString();
  const uniqueAdditionalKeys = [...new Set(additionalObjectKeys.filter(Boolean))];
  const additionalKeySql = uniqueAdditionalKeys.map(() => "UNION SELECT ? AS object_key").join("\n    ");
  return db.prepare(`INSERT INTO file_storage_compensations(
    id,kind,object_key,domain,record_id,reason_code,status,attempts,available_at,
    last_error_code,created_at,updated_at,resolved_at
  )
  SELECT DISTINCT 'project-purge:'||lower(hex(candidate.object_key)),
    'delete-unregistered-object',candidate.object_key,'project-purge',?,?,'pending',0,?,'',?,?,''
  FROM (
    SELECT object_key FROM forge_files WHERE project_id=? AND object_key<>''
    UNION
    SELECT source_object_key AS object_key FROM project_deliverables
      WHERE project_id=? AND source_object_key<>''
    ${additionalKeySql}
  ) candidate
  WHERE candidate.object_key<>''
  ON CONFLICT(id) DO UPDATE SET
    kind='delete-unregistered-object',
    object_key=excluded.object_key,
    domain='project-purge',
    record_id=excluded.record_id,
    reason_code=CASE
      WHEN file_storage_compensations.status='resolved'
        AND file_storage_compensations.reason_code='${PROJECT_PURGE_DELETED_REASON}'
        THEN file_storage_compensations.reason_code
      ELSE excluded.reason_code
    END,
    status=CASE
      WHEN file_storage_compensations.status='resolved'
        AND file_storage_compensations.reason_code='${PROJECT_PURGE_DELETED_REASON}' THEN 'resolved'
      WHEN file_storage_compensations.status='processing' THEN 'processing'
      ELSE 'pending'
    END,
    attempts=CASE
      WHEN file_storage_compensations.status='processing'
        THEN file_storage_compensations.attempts
      WHEN file_storage_compensations.status='resolved'
        AND file_storage_compensations.reason_code='${PROJECT_PURGE_DELETED_REASON}'
        THEN file_storage_compensations.attempts
      ELSE 0
    END,
    available_at=CASE WHEN file_storage_compensations.status='processing'
      THEN file_storage_compensations.available_at ELSE excluded.available_at END,
    last_error_code=CASE WHEN file_storage_compensations.status='processing'
      THEN file_storage_compensations.last_error_code ELSE '' END,
    updated_at=excluded.updated_at,
    resolved_at=CASE WHEN file_storage_compensations.status='resolved'
      AND file_storage_compensations.reason_code='${PROJECT_PURGE_DELETED_REASON}'
      THEN file_storage_compensations.resolved_at ELSE '' END`).bind(
    projectId, PROJECT_PURGE_PENDING_REASON, createdAt, createdAt, createdAt,
    projectId, projectId, ...uniqueAdditionalKeys,
  );
}

export function prepareLegacyProjectPurgeClaimStatements(
  db: D1Database,
  projectId: string,
  objectKeys: string[],
): D1PreparedStatement[] {
  const createdAt = new Date().toISOString();
  return [...new Set(objectKeys.filter(Boolean))].map((objectKey) => db.prepare(`INSERT INTO file_storage_compensations(
    id,kind,object_key,domain,record_id,reason_code,status,attempts,available_at,
    last_error_code,created_at,updated_at,resolved_at
  ) VALUES('project-purge:'||lower(hex(?)),'delete-unregistered-object',?,'project-purge',
    ?,?,'pending',0,?,'',?,?,'')
  ON CONFLICT(id) DO NOTHING`).bind(
    objectKey,
    objectKey,
    projectId,
    PROJECT_PURGE_PENDING_REASON,
    createdAt,
    createdAt,
    createdAt,
  ));
}

export async function haveDurableProjectPurgeClaims(
  db: D1Database,
  objectKeys: string[],
): Promise<boolean> {
  for (const objectKey of [...new Set(objectKeys.filter(Boolean))]) {
    const row = await db.prepare(`SELECT 1 AS durable FROM file_storage_compensations
      WHERE id='project-purge:'||lower(hex(?)) AND object_key=? AND domain='project-purge' AND (
        status IN ('pending','processing')
        OR (status='resolved' AND reason_code IN (?,?))
      ) LIMIT 1`).bind(
      objectKey,
      objectKey,
      PROJECT_PURGE_DELETED_REASON,
      PROJECT_PURGE_RETAINED_REASON,
    ).first<{ durable: number }>();
    if (!row) return false;
  }
  return true;
}

function runtimeBindings(): { DB?: D1Database; FILES?: R2Bucket } {
  return env as unknown as { DB?: D1Database; FILES?: R2Bucket };
}

function database(): D1Database {
  const value = runtimeBindings().DB;
  if (value) return value;
  throw new DomainError({
    code: "FILE_STORAGE_UNAVAILABLE",
    status: 503,
    publicMessage: "文件存储暂时不可用，请稍后重试。",
    reasonCode: "database_binding_unavailable",
  });
}

function bucket(): R2Bucket {
  const value = runtimeBindings().FILES;
  if (value) return value;
  throw new DomainError({
    code: "FILE_STORAGE_UNAVAILABLE",
    status: 503,
    publicMessage: "文件存储暂时不可用，请稍后重试。",
    reasonCode: "bucket_binding_unavailable",
  });
}

function invalidCompensationInput(): never {
  throw new DomainError({
    code: "FILE_REGISTRATION_FAILED",
    status: 500,
    publicMessage: "文件登记失败，请稍后重试。",
    reasonCode: "invalid_compensation_input",
  });
}

function validateInput(input: FileCompensationInput): Required<FileCompensationInput> {
  if (typeof input !== "object" || input === null) invalidCompensationInput();
  try {
    if (Array.isArray(input)) invalidCompensationInput();
  } catch {
    invalidCompensationInput();
  }

  let kind: unknown;
  let objectKey: unknown;
  let domain: unknown;
  let recordIdValue: unknown;
  let reasonCode: unknown;
  try {
    const candidate = input as unknown as Record<string, unknown>;
    kind = candidate.kind;
    objectKey = candidate.objectKey;
    domain = candidate.domain;
    recordIdValue = candidate.recordId;
    reasonCode = candidate.reasonCode;
  } catch {
    invalidCompensationInput();
  }

  const recordId = recordIdValue ?? "";
  if (kind !== "delete-unregistered-object" && kind !== "post-registration-failure") {
    invalidCompensationInput();
  }
  if (typeof objectKey !== "string"
    || objectKey.length === 0
    || objectKey.length > 1_024
    || AMBIGUOUS_HASH_FIELD.test(objectKey)) {
    invalidCompensationInput();
  }
  if (typeof domain !== "string" || !SAFE_DOMAIN.test(domain)) invalidCompensationInput();
  if (typeof recordId !== "string"
    || recordId.length > 256
    || AMBIGUOUS_HASH_FIELD.test(recordId)) {
    invalidCompensationInput();
  }
  if (typeof reasonCode !== "string" || !SAFE_REASON.test(reasonCode)) invalidCompensationInput();
  return { kind, objectKey, domain, recordId, reasonCode };
}

async function compensationId(input: Required<FileCompensationInput>): Promise<string> {
  const material = `${input.kind}\n${input.objectKey}\n${input.domain}\n${input.recordId}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

export async function prepareFileCompensationUpsert(
  db: D1Database,
  input: FileCompensationInput,
): Promise<{ id: string; statement: D1PreparedStatement }> {
  return buildFileCompensationUpsert(db, input, null);
}

/** Scoped callers must execute the returned statement in their tenant-guarded business transaction. */
export async function prepareTenantFileCompensationUpsert(db: D1Database, scope: TenantScope, input: FileCompensationInput) {
  tenantBindings(scope);
  return buildFileCompensationUpsert(db, input, scope.accountGroupId, scope);
}

async function buildFileCompensationUpsert(db: D1Database, input: FileCompensationInput, groupId: string | null, scope?: TenantScope) {
  const safe = validateInput(input);
  if (groupId && !storedObjectBelongsToGroup(groupId, safe.objectKey)) throw expectedHttpError("access_denied");
  const id = `${groupId ? `${groupId}:` : ""}${await compensationId(safe)}`;
  const now = new Date().toISOString();
  const guard = scope ? tenantMutationGuard(scope) : { sql: "1", bindings: [] };
  return {
    id,
    statement: db.prepare(`INSERT INTO file_storage_compensations(
      account_group_id,id,kind,object_key,domain,record_id,reason_code,status,attempts,available_at,last_error_code,created_at,updated_at,resolved_at
    ) SELECT ?,?,?,?,?,?,?,'pending',0,?,'',?,?,'' WHERE ${guard.sql}
    ON CONFLICT(id) DO UPDATE SET
      kind=excluded.kind,
      object_key=excluded.object_key,
      domain=excluded.domain,
      record_id=excluded.record_id,
      reason_code=excluded.reason_code,
      status=CASE
        WHEN file_storage_compensations.status='processing' AND file_storage_compensations.available_at>excluded.available_at
          THEN file_storage_compensations.status
        ELSE 'pending'
      END,
      attempts=CASE
        WHEN file_storage_compensations.status='processing' AND file_storage_compensations.available_at>excluded.available_at
          THEN file_storage_compensations.attempts
        ELSE 0
      END,
      available_at=CASE
        WHEN file_storage_compensations.status='processing' AND file_storage_compensations.available_at>excluded.available_at
          THEN file_storage_compensations.available_at
        ELSE excluded.available_at
      END,
      last_error_code=CASE
        WHEN file_storage_compensations.status='processing' AND file_storage_compensations.available_at>excluded.available_at
          THEN file_storage_compensations.last_error_code
        ELSE ''
      END,
      updated_at=excluded.updated_at,
      resolved_at=CASE
        WHEN file_storage_compensations.status='processing' AND file_storage_compensations.available_at>excluded.available_at
          THEN file_storage_compensations.resolved_at
        ELSE ''
      END WHERE file_storage_compensations.account_group_id IS excluded.account_group_id AND (${guard.sql})`).bind(
      groupId,
      id,
      safe.kind,
      safe.objectKey,
      safe.domain,
      safe.recordId,
      safe.reasonCode,
      now,
      now,
      now,
      ...guard.bindings,
      ...guard.bindings,
    ),
  };
}

export async function hasCurrentObjectKeyReferences(db: D1Database, objectKey: string): Promise<boolean> {
  // System-only retention check. A reference anywhere retains the object; no business rows are returned.
  const sources = [
    ["forge_files", "object_key=?", false],
    ["probation_files", "object_key=?", false],
    ["project_deliverables", "source_object_key=?", false],
    ["message_attachments", "object_key=?", false],
    ["knowledge_candidates", "source_object_key=?", false],
    ["compensation_intelligence_files", "object_key=?", false],
    ["recruitment_mail_inbox", "object_key=?", false],
    ["recruitment_documents", "object_key=?", false],
    ["qualification_material_uploads", "object_key=? AND status IN ('uploading','ready')", false],
    ["qualification_workspaces", "payload", true],
    ["qualification_review_cases", "employee_snapshot", true],
    ["qualification_review_cases", "standard_snapshot", true],
    ["employee_records", "qualification_materials_payload", true],
    ["employee_records", "qualification_history_payload", true],
  ] as const;
  const countReferences = async (available: typeof sources[number][]) => {
    if (!available.length) return false;
    const expression = available.map(([table, condition, json]) => json
      ? `(SELECT COUNT(*) FROM ${table} WHERE NOT json_valid(${condition}) OR EXISTS(
          SELECT 1 FROM json_tree(CASE WHEN json_valid(${condition}) THEN ${condition} ELSE '{}' END) ref
          WHERE ref.key='objectKey' AND ref.value=?))`
      : `(SELECT COUNT(*) FROM ${table} WHERE ${condition})`).join(" + ");
    const row = await db.prepare(`SELECT ${expression} AS total`)
      .bind(...available.map(() => objectKey)).first<{ total: number }>();
    return Number(row?.total || 0) > 0;
  };
  try {
    return await countReferences([...sources]);
  } catch (cause) {
    if (!/no such table/iu.test(String(cause))) throw cause;
    const schema = await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>();
    const existing = new Set((schema.results ?? []).map((row) => row.name));
    return countReferences(sources.filter(([table]) => existing.has(table)));
  }
}

export async function resolvePendingFileCompensation(input: FileCompensationInput): Promise<void> {
  const safe = validateInput(input);
  const id = await compensationId(safe);
  const now = new Date().toISOString();
  await database().prepare(`UPDATE file_storage_compensations
    SET status='resolved',attempts=attempts+1,available_at=?,last_error_code='',updated_at=?,resolved_at=?
    WHERE id=? AND status='pending'`).bind(now, now, now, id).run();
}

async function logCompensationResult(
  requestId: string,
  row: CompensationRow,
  outcome: "succeeded" | "failed",
  reasonCode: string,
): Promise<void> {
  const subjectHash = await hashLogSubject(row.object_key);
  logServerEvent(outcome === "succeeded" ? "info" : "error", {
    event: "storage.compensation.result",
    requestId,
    route: "/api/internal/file-compensation",
    outcome,
    reasonCode,
    subjectHash,
    ...(outcome === "failed" ? { errorName: "StorageError" as const } : {}),
  });
}

export async function enqueueFileCompensation(
  input: FileCompensationInput,
  databaseInput?: D1Database,
): Promise<void> {
  const prepared = await prepareFileCompensationUpsert(databaseInput ?? database(), input);
  await prepared.statement.run();
}

export async function enqueueTenantFileCompensation(scope: TenantScope, input: FileCompensationInput, databaseInput?: D1Database): Promise<void> {
  const db = databaseInput ?? database();
  await revalidateTenantScope(db, scope);
  const prepared = await prepareTenantFileCompensationUpsert(db, scope, input);
  const changed = await primaryStatementChanges(db, prepared.statement);
  if (changed !== 1) throw expectedHttpError("state_conflict");
}

/** D1 metadata includes trigger effects; SQLite changes() counts this exact main statement. */
async function primaryStatementChanges(db: D1Database, statement: D1PreparedStatement): Promise<number> {
  const results = await db.batch([statement, db.prepare("SELECT changes() AS primary_changes")]);
  return Number((results[1].results[0] as { primary_changes: number }).primary_changes);
}

type CompensationCounts = {
  processed: number;
  resolved: number;
  failed: number;
};

async function processCompensationRows(
  db: D1Database,
  files: R2Bucket,
  rows: CompensationRow[],
  immediate: boolean,
): Promise<CompensationCounts> {
  const requestId = crypto.randomUUID();
  let processed = 0;
  let resolved = 0;
  let failed = 0;

  for (const row of rows) {
    const claimTime = new Date();
    const claimAt = claimTime.toISOString();
    const leaseUntil = new Date(claimTime.getTime() + CLAIM_LEASE_MS).toISOString();
    const claimed = await primaryStatementChanges(db, db.prepare(`UPDATE file_storage_compensations
      SET status='processing',available_at=?,updated_at=?
      WHERE account_group_id=? AND id=? AND object_key=? AND kind=?
        AND EXISTS(SELECT 1 FROM account_groups g WHERE g.id=file_storage_compensations.account_group_id AND g.status='active')
        AND ((status='pending' AND available_at<=?) OR (status='processing' AND available_at<=?))`)
      .bind(leaseUntil, claimAt, row.account_group_id, row.id, row.object_key, row.kind, claimAt, claimAt));
    if (claimed !== 1) continue;
    processed += 1;

    if (!storedObjectBelongsToGroup(row.account_group_id, row.object_key)) {
      await db.prepare(`UPDATE file_storage_compensations SET status='manual-review',last_error_code='object_group_mismatch',updated_at=?
        WHERE account_group_id=? AND id=? AND object_key=? AND status='processing' AND available_at=?`)
        .bind(claimAt, row.account_group_id, row.id, row.object_key, leaseUntil).run();
      failed += 1;
      continue;
    }

    if (row.kind === "post-registration-failure") {
      const retained = await primaryStatementChanges(db, db.prepare(`UPDATE file_storage_compensations
        SET status='manual-review',attempts=attempts+1,available_at=?,last_error_code='',updated_at=?,resolved_at=''
        WHERE account_group_id=? AND id=? AND object_key=? AND status='processing' AND available_at=?`)
        .bind(claimAt, claimAt, row.account_group_id, row.id, row.object_key, leaseUntil));
      if (retained === 1) {
        await logCompensationResult(requestId, row, "succeeded", "manual_review");
      } else {
        failed += 1;
      }
      continue;
    }

    if (row.kind === "delete-unregistered-object" && await hasCurrentObjectKeyReferences(db, row.object_key)) {
      const retainedAt = new Date().toISOString();
      const retained = await primaryStatementChanges(db, db.prepare(`UPDATE file_storage_compensations
        SET status='resolved',reason_code=?,attempts=attempts+1,available_at=?,last_error_code='',updated_at=?,resolved_at=?
        WHERE account_group_id=? AND id=? AND object_key=? AND status='processing' AND available_at=?`)
        .bind(PROJECT_PURGE_RETAINED_REASON, retainedAt, retainedAt, retainedAt, row.account_group_id, row.id, row.object_key, leaseUntil));
      if (retained === 1) {
        resolved += 1;
        await logCompensationResult(requestId, row, "succeeded", "object_retained_by_reference");
      } else {
        failed += 1;
      }
      continue;
    }

    let failureCode = "";
    if (row.kind === "delete-unregistered-object") {
      try {
        const current = await db.prepare(`SELECT 1 FROM file_storage_compensations c JOIN account_groups g ON g.id=c.account_group_id AND g.status='active'
          WHERE c.account_group_id=? AND c.id=? AND c.object_key=? AND c.kind=? AND c.status='processing' AND c.available_at=?`)
          .bind(row.account_group_id, row.id, row.object_key, row.kind, leaseUntil).first();
        if (!current) { failed += 1; continue; }
        await files.delete(row.object_key);
      } catch {
        failureCode = "storage_delete_failed";
      }
    } else {
      failureCode = "unsupported_compensation_kind";
    }

    if (!failureCode) {
      const completedAt = new Date().toISOString();
      const completed = await primaryStatementChanges(db, db.prepare(`UPDATE file_storage_compensations
        SET status='resolved',reason_code=?,attempts=attempts+1,available_at=?,last_error_code='',updated_at=?,resolved_at=?
        WHERE account_group_id=? AND id=? AND object_key=? AND status='processing' AND available_at=?`)
        .bind(
          PROJECT_PURGE_DELETED_REASON,
          completedAt, completedAt, completedAt, row.account_group_id, row.id, row.object_key, leaseUntil,
        ));
      if (completed === 1) {
        resolved += 1;
        await logCompensationResult(requestId, row, "succeeded", "compensation_resolved");
      } else {
        failed += 1;
      }
      continue;
    }

    const delayMs = immediate ? 0 : Math.min(MAX_RETRY_MS, 2 ** Math.min(row.attempts, 6) * 60_000);
    const retryAt = new Date(Date.now() + delayMs).toISOString();
    const failedAt = new Date().toISOString();
    const rescheduled = await primaryStatementChanges(db, db.prepare(`UPDATE file_storage_compensations
      SET status='pending',reason_code=?,attempts=attempts+?,available_at=?,last_error_code=?,updated_at=?,resolved_at=''
      WHERE account_group_id=? AND id=? AND object_key=? AND status='processing' AND available_at=?`)
      .bind(
        row.domain === "project-purge" ? PROJECT_PURGE_PENDING_REASON
          : row.domain === "compensation-archive" && row.reason_code === "archive_delete_pending" ? "archive_delete_retry"
          : row.domain === "compensation-archive" && row.reason_code === "archive_save_rollback_pending" ? "archive_save_rollback_retry"
          : row.reason_code,
        immediate ? 0 : 1,
        retryAt, failureCode, failedAt, row.account_group_id, row.id, row.object_key, leaseUntil,
      ));
    failed += 1;
    if (rescheduled === 1) {
      await logCompensationResult(requestId, row, "failed", failureCode);
    }
  }

  return { processed, resolved, failed };
}

export async function processProjectPurgeCompensationsForRecord(
  recordId: string,
): Promise<CompensationCounts> {
  const db = database();
  const files = bucket();
  const dueAt = new Date().toISOString();
  const candidates = await db.prepare(`SELECT account_group_id,id,kind,object_key,domain,record_id,reason_code,status,attempts,available_at
    FROM file_storage_compensations
    WHERE domain='project-purge' AND record_id=? AND status='pending' AND available_at<=?
    ORDER BY created_at`).bind(recordId, dueAt).all<CompensationRow>();
  return processCompensationRows(db, files, candidates.results ?? [], true);
}

/** Only a completed, scoped business mutation may request immediate cleanup for its own record. */
export async function processTenantFileCompensationsForRecord(db: D1Database, files: R2Bucket, scope: TenantScope, domain: string, recordId: string) {
  await revalidateTenantScope(db, scope);
  const rows = await db.prepare(`SELECT account_group_id,id,kind,object_key,domain,record_id,reason_code,status,attempts,available_at
    FROM file_storage_compensations WHERE account_group_id=? AND domain=? AND record_id=? AND status='pending' AND available_at<=?
    ORDER BY created_at LIMIT 200`).bind(scope.accountGroupId, domain, recordId, new Date().toISOString()).all<CompensationRow>();
  return processCompensationRows(db, files, rows.results ?? [], true);
}

export async function processFileCompensations(limit = 25): Promise<CompensationCounts> {
  const db = database();
  const files = bucket();
  const safeLimit = Number.isSafeInteger(limit) ? Math.min(100, Math.max(1, limit)) : 25;
  const dueAt = new Date().toISOString();
  const candidates = await db.prepare(`SELECT account_group_id,id,kind,object_key,domain,record_id,reason_code,status,attempts,available_at
    FROM file_storage_compensations
    WHERE EXISTS(SELECT 1 FROM account_groups g WHERE g.id=file_storage_compensations.account_group_id AND g.status='active')
      AND ((status='pending' AND available_at<=?) OR (status='processing' AND available_at<=?))
    ORDER BY available_at,created_at
    LIMIT ?`).bind(dueAt, dueAt, safeLimit).all<CompensationRow>();
  return processCompensationRows(db, files, candidates.results ?? [], false);
}
