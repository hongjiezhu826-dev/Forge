import { env } from "cloudflare:workers";
import type { RecruitmentLibraryKind, RecruitmentLibraryRecord } from "../app/specialists/specialistTypes";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { TenantScope } from "./accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantObjectKeyReferenceCheck } from "./fileCompensations";
import { hasRecruitmentWorkbenchAccessWithDb, recruitmentWorkbenchAccessGuard } from "./recruitment/policy";

type Row = {
  id: string;
  username: string;
  kind: string;
  title: string;
  summary: string;
  status: string;
  linked_job_ids: string;
  source_submodule: string;
  payload: string;
  created_at: string;
  updated_at: string;
};

function text(value: unknown, max = 6_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseJson(value: string, fallback: unknown) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return fallback;
  }
}

export function fromRow(row: Row): RecruitmentLibraryRecord {
  const status = ["draft", "active", "archived"].includes(row.status)
    ? row.status as RecruitmentLibraryRecord["status"]
    : "draft";
  const linked = parseJson(row.linked_job_ids, []);
  const payload = parseJson(row.payload, {});
  return {
    id: row.id,
    kind: row.kind === "talent" || row.kind === "talent-map" ? "talent" : "job",
    title: row.title,
    summary: row.summary,
    status,
    linkedJobIds: Array.isArray(linked)
      ? linked.filter((item): item is string => typeof item === "string").slice(0, 40)
      : [],
    sourceSubmodule: row.source_submodule,
    payload:
      typeof payload === "object" && payload !== null && !Array.isArray(payload)
        ? payload as Record<string, unknown>
        : {},
    createdBy: row.username,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}


async function access(username: string, context?: TenantScope | null) {
  const scope = requireTenantScope({ accountGroup: context });
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw unexpectedDomainError();
  await revalidateTenantScope(db, scope);
  if (scope.actorUsername.toLowerCase() !== username.toLowerCase() || !await hasRecruitmentWorkbenchAccessWithDb(db, scope)) throw expectedHttpError("access_denied");
  return { db, scope, elevated: 1 };
}
function accessCheck(db: D1Database, scope: TenantScope) {
  const guard = recruitmentWorkbenchAccessGuard(scope);
  return tenantTransactionCheck(db, guard.sql, ...guard.bindings);
}
function links(db: D1Database, scope: TenantScope, ids: string[]) {
  return tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM json_each(?1) j
    WHERE NOT EXISTS(SELECT 1 FROM recruitment_library_records l WHERE l.account_group_id=?2 AND l.id=j.value AND l.kind='job')
      AND NOT EXISTS(SELECT 1 FROM recruitment_requisitions r WHERE r.account_group_id=?2 AND r.id=j.value AND r.deleted_at='')
      AND NOT EXISTS(SELECT 1 FROM recruitment_openings o JOIN recruitment_requisitions r ON r.account_group_id=o.account_group_id AND r.id=o.requisition_id AND r.deleted_at=''
        WHERE o.account_group_id=?2 AND o.id=j.value)
      AND NOT EXISTS(SELECT 1 FROM recruitment_positions p WHERE p.account_group_id=?2 AND p.id=j.value AND p.deleted_at='' AND p.status IN ('active','paused')
        AND ?3=1))`, JSON.stringify(ids), scope.accountGroupId, 1);
}
function fileChecks(db: D1Database, scope: TenantScope, payload: unknown) {
  const keys = new Set<string>();
  function visit(value: unknown) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    for (const [key, child] of Object.entries(value)) {
      if (["objectKey", "sourceObjectKey"].includes(key) && typeof child === "string" && child) keys.add(child);
      else visit(child);
    }
  }
  visit(payload);
  return [...keys].map((key) => tenantObjectKeyReferenceCheck(db, scope, key));
}
function audit(db: D1Database, scope: TenantScope, action: string, id: string, before: unknown, after: unknown) {
  return db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,'library_record',?,?,?,'{}',?)")
    .bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, action, id, JSON.stringify(before), JSON.stringify(after), new Date().toISOString());
}
function unchanged(db: D1Database, scope: TenantScope, current: Row) {
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM recruitment_library_records WHERE account_group_id=? AND id=? AND username=? AND kind=?
    AND title=? AND summary=? AND status=? AND linked_job_ids=? AND payload=? AND updated_at=?)`,
    scope.accountGroupId, current.id, current.username, current.kind, current.title, current.summary, current.status, current.linked_job_ids, current.payload, current.updated_at);
}
async function find(db: D1Database, scope: TenantScope, id: string, elevated: number) {
  return db.prepare("SELECT * FROM recruitment_library_records WHERE account_group_id=? AND id=? AND (kind='job' OR lower(username)=lower(?) OR ?=1)")
    .bind(scope.accountGroupId, id, scope.actorUsername, elevated).first<Row>();
}

export async function listRecruitmentLibrary(username: string, _canManageAll: boolean, context?: TenantScope | null) {
  const { db, scope, elevated } = await access(username, context);
  const result = await db.prepare(`SELECT * FROM recruitment_library_records WHERE account_group_id=?
    AND (kind='job' OR lower(username)=lower(?) OR (?=1 AND kind IN ('talent','talent-map')))
    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,updated_at DESC LIMIT 240`)
    .bind(scope.accountGroupId, scope.actorUsername, elevated).all<Row>();
  return (result.results || []).map(fromRow);
}

export async function prepareRecruitmentLibraryCreate({ username, kind, value, accountGroup }: {
  username: string; kind: RecruitmentLibraryKind; value: Record<string, unknown>; accountGroup?: TenantScope | null;
}) {
  const { db, scope } = await access(username, accountGroup);
  if (!["job", "talent", "talent-map"].includes(kind)) throw expectedHttpError("invalid_request");
  const title = text(value.title, 240);
  if (!title) throw expectedHttpError("invalid_request");
  const now = new Date().toISOString();
  const id = `${kind === "job" ? "JOB" : "TAL"}-${crypto.randomUUID()}`;
  const linkedJobIds = Array.isArray(value.linkedJobIds) ? [...new Set(value.linkedJobIds.filter((item): item is string => typeof item === "string"))].slice(0, 40) : [];
  const payload = value.payload && typeof value.payload === "object" && !Array.isArray(value.payload) ? value.payload as Record<string, unknown> : {};
  const status = (["draft", "active", "archived"].includes(text(value.status)) ? text(value.status) : "draft") as RecruitmentLibraryRecord["status"];
  const item = { id, kind: kind === "job" ? "job" as const : "talent" as const, title, summary: text(value.summary), status, linkedJobIds,
    sourceSubmodule: text(value.sourceSubmodule, 120), payload, createdBy: scope.actorUsername, createdAt: now, updatedAt: now };
  const statements = [
    db.prepare("INSERT INTO recruitment_library_records(account_group_id,id,username,kind,title,summary,status,linked_job_ids,source_submodule,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(scope.accountGroupId, id, scope.actorUsername, kind, title, item.summary, status, JSON.stringify(linkedJobIds), item.sourceSubmodule, JSON.stringify(payload), now, now),
    audit(db, scope, "legacy_library_create", id, {}, item),
  ];
  return { db, scope, statements, checks: [accessCheck(db, scope), links(db, scope, linkedJobIds), ...fileChecks(db, scope, payload)], item };
}

export async function prepareRecruitmentLibraryUpdate({ username, id, value, accountGroup }: {
  username: string; canManageAll: boolean; id: string; value: Record<string, unknown>; accountGroup?: TenantScope | null;
}) {
  const { db, scope, elevated } = await access(username, accountGroup);
  const current = await find(db, scope, id, elevated);
  if (!current) return null;
  const existing = fromRow(current);
  const linkedJobIds = Array.isArray(value.linkedJobIds) ? [...new Set(value.linkedJobIds.filter((item): item is string => typeof item === "string"))].slice(0, 40) : existing.linkedJobIds;
  const payload = value.payload && typeof value.payload === "object" && !Array.isArray(value.payload) ? value.payload as Record<string, unknown> : existing.payload;
  const next = { ...existing, title: text(value.title, 240) || existing.title, summary: typeof value.summary === "string" ? text(value.summary) : existing.summary,
    status: (["draft","active","archived"].includes(text(value.status)) ? text(value.status) : existing.status) as RecruitmentLibraryRecord["status"],
    linkedJobIds, payload, updatedAt: new Date().toISOString() };
  const statements = [
    db.prepare("UPDATE recruitment_library_records SET title=?,summary=?,status=?,linked_job_ids=?,payload=?,updated_at=? WHERE account_group_id=? AND id=?")
      .bind(next.title, next.summary, next.status, JSON.stringify(linkedJobIds), JSON.stringify(payload), next.updatedAt, scope.accountGroupId, id),
    audit(db, scope, "legacy_library_update", id, existing, next),
  ];
  return { db, scope, statements, checks: [accessCheck(db, scope), unchanged(db, scope, current), links(db, scope, linkedJobIds), ...fileChecks(db, scope, payload)], item: next };
}
export async function deleteRecruitmentLibraryRecord(username: string, _canManageAll: boolean, id: string, context?: TenantScope | null) {
  const { db, scope, elevated } = await access(username, context);
  const current = await find(db, scope, id, elevated);
  if (!current) return false;
  await runTenantTransaction(db, scope, [
    db.prepare("DELETE FROM recruitment_library_records WHERE account_group_id=? AND id=?").bind(scope.accountGroupId, id),
    audit(db, scope, "legacy_library_delete", id, fromRow(current), {}),
  ], { requiredChanges: [0,1], checks: [accessCheck(db, scope), unchanged(db, scope, current)] });
  return true;
}
export async function createRecruitmentLibraryRecord(input: Parameters<typeof prepareRecruitmentLibraryCreate>[0]) {
  const prepared = await prepareRecruitmentLibraryCreate(input);
  await runTenantTransaction(prepared.db, prepared.scope, prepared.statements, { requiredChanges: [0, 1], checks: prepared.checks });
  return prepared.item;
}
export async function updateRecruitmentLibraryRecord(input: Parameters<typeof prepareRecruitmentLibraryUpdate>[0]) {
  const prepared = await prepareRecruitmentLibraryUpdate(input);
  if (!prepared) return null;
  await runTenantTransaction(prepared.db, prepared.scope, prepared.statements, { requiredChanges: [0, 1], checks: prepared.checks });
  return prepared.item;
}
