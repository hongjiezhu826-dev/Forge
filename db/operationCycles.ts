import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { tenantMutationGuard } from "./tenantScope";
import { projectPermission, assigneeChecks } from "./operationWorkItems";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { operationAccessDenied } from "./operationErrors";
import { DomainError, expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";

const database = () => (env as { DB?: D1Database }).DB;
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
function object(value: unknown): Record<string, unknown> {
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { return {}; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function json(value: unknown) {
  const result = JSON.stringify(value ?? {});
  if (result.length > 350_000) throw expectedHttpError("payload_too_large");
  return result;
}
function validDate(value: string) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.valueOf())) throw expectedHttpError("invalid_request");
  return date.toISOString();
}
function nextOccurrence(value: string, recurrence: string) {
  const date = new Date(validDate(value));
  if (recurrence === "weekly") date.setUTCDate(date.getUTCDate() + 7);
  else date.setUTCMonth(date.getUTCMonth() + (recurrence === "yearly" ? 12 : recurrence === "quarterly" ? 3 : 1));
  return date.toISOString();
}
export function cyclePermission(scope: TenantScope, archived = false) {
  const member = projectPermission(scope);
  const manager = projectPermission(scope, true);
  return { sql: `c.account_group_id=? AND c.status${archived ? "=" : "<>"}'archived' AND EXISTS(SELECT 1 FROM project_hubs p
    WHERE p.account_group_id=c.account_group_id AND p.id=c.project_id AND ${member.sql}
      AND ((?<>'admin' AND lower(c.owner_username)=lower(?)) OR (${manager.sql})))`,
  bindings: [scope.accountGroupId, ...member.bindings, scope.effectiveRole, scope.actorUsername, ...manager.bindings] };
}
async function cycleRow(db: D1Database, scope: TenantScope, id: string) {
  const access = cyclePermission(scope);
  const row = await db.prepare(`SELECT c.* FROM forge_cycles c WHERE c.id=? AND ${access.sql}`).bind(id, ...access.bindings).first<Record<string, unknown>>();
  if (!row) throw operationAccessDenied();
  return row;
}
function cycleCheck(db: D1Database, scope: TenantScope, row: Record<string, unknown>) {
  const access = cyclePermission(scope);
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_cycles c WHERE c.id=? AND c.updated_at=? AND c.next_run_at=? AND c.status=? AND ${access.sql})`,
    row.id, row.updated_at, row.next_run_at, row.status, ...access.bindings);
}
async function audit(db: D1Database, scope: TenantScope, row: Record<string, unknown>, action: string, note: string) {
  const id = String(row.id), projectId = String(row.project_id || row.projectId);
  return [db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    VALUES(?,?,'cycle',?,(SELECT COALESCE(MAX(version),0)+1 FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='cycle' AND entity_id=?),?,?,?,?)`)
    .bind(scope.accountGroupId, crypto.randomUUID(), id, scope.accountGroupId, id, json(row), note, scope.actorUsername, new Date().toISOString()),
  ...tenantActivityStatements(db, scope, { projectId, entityType: "cycle", entityId: id, action, summary: `${note}：${String(row.title)}`, detail: "" }),
  await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [projectId], directUsernames: [String(object(row.payload).assignedTo || row.owner_username || scope.actorUsername)] })];
}
async function actorScope(db: D1Database, username: string, role: UserRole, accountGroup?: AccountGroupContext, actorId?: unknown) {
  const scope = await projectScope(db, username, accountGroup, role);
  if (role === "visitor" || (actorId && actorId !== scope.actorUserId)) throw operationAccessDenied();
  return scope;
}

export async function createCycle(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await actorScope(db, username, role, accountGroup, input.__authenticatedActorId);
  const projectId = clip(input.projectId, 100); if (!projectId) throw expectedHttpError("invalid_request");
  const assignedTo = clip(input.assignedTo, 80) || scope.actorUsername;
  const access = projectPermission(scope, role === "admin" || assignedTo.toLowerCase() !== username.toLowerCase());
  const predicate = `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql})`;
  if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(projectId, ...access.bindings).first()) throw operationAccessDenied();
  const assigned = await assigneeChecks(db, scope, projectId, assignedTo);
  const now = new Date().toISOString(), recurrence = ["weekly", "monthly", "quarterly", "yearly"].includes(String(input.recurrence)) ? String(input.recurrence) : "monthly";
  const cycle = { id: crypto.randomUUID(), ownerUsername: scope.actorUsername, projectId, title: clip(input.title, 180) || "未命名周期", recurrence,
    nextRunAt: input.nextRunAt ? validDate(clip(input.nextRunAt, 30)) : nextOccurrence(now, recurrence), stopAt: input.stopAt ? validDate(clip(input.stopAt, 30)) : "",
    carryIncomplete: input.carryIncomplete === false ? 0 : 1, reminderDays: Math.max(0, Math.min(90, Number(input.reminderDays) || 3)), status: "active",
    payload: { ...object(input.payload), assignedTo: assigned.contact.username, detail: clip(input.detail, 2000) }, createdAt: now, updatedAt: now };
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_cycles(account_group_id,id,owner_username,project_id,title,recurrence,next_run_at,stop_at,carry_incomplete,reminder_days,status,payload,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,'active',?,?,?)`).bind(scope.accountGroupId, cycle.id, scope.actorUsername, projectId, cycle.title, recurrence, cycle.nextRunAt,
      cycle.stopAt, cycle.carryIncomplete, cycle.reminderDays, json(cycle.payload), now, now), ...await audit(db, scope, cycle, "create", "建立周期")],
  { checks: [tenantTransactionCheck(db, predicate, projectId, ...access.bindings), ...assigned.checks], requiredChanges: [0, 1] });
  return cycle;
}

export type CycleExecutionGuard = { accountGroup?: AccountGroupContext; actorName: string; actorRole: UserRole; projectId?: string; projectRoles?: string[]; lifecycle?: "active" | "deleted" };
export async function materializeCycleOccurrenceWithDb(db: D1Database, supplied: Record<string, unknown>, actor: string, now: string, guard?: CycleExecutionGuard): Promise<string> {
  const scope = await actorScope(db, actor, guard?.actorRole ?? "visitor", guard?.accountGroup);
  if (guard?.actorName !== scope.actorUsername) throw operationAccessDenied();
  const row = await cycleRow(db, scope, clip(supplied.id, 100));
  const id = String(row.id), projectId = String(row.project_id), occurrence = String(supplied.next_run_at || row.next_run_at);
  const live = tenantMutationGuard(scope), access = cyclePermission(scope);
  const existing = () => db.prepare(`SELECT k.action_id FROM forge_cycle_occurrence_keys k JOIN forge_cycles c ON c.account_group_id=k.account_group_id AND c.id=k.cycle_id
    JOIN forge_action_items a ON a.account_group_id=k.account_group_id AND a.id=k.action_id AND a.project_id=c.project_id
    WHERE k.account_group_id=? AND k.cycle_id=? AND k.occurrence_key=? AND ${access.sql} AND ${live.sql}`)
    .bind(scope.accountGroupId, id, occurrence, ...access.bindings, ...live.bindings).first<{ action_id: string }>();
  const replay = await existing(); if (replay) return replay.action_id;
  if (occurrence !== row.next_run_at || row.status !== "active" || (row.stop_at && occurrence > String(row.stop_at))) throw expectedHttpError("state_conflict");
  const payload = object(row.payload);
  let assignedUsername = "";
  let assignmentChecks: D1PreparedStatement[] = [];
  try {
    const assigned = await assigneeChecks(db, scope, projectId, clip(payload.assignedTo, 80) || String(row.owner_username));
    assignedUsername = assigned.contact.username;
    assignmentChecks = assigned.checks;
  } catch (error) {
    // Scheduled cycles outlive people and project assignments. A stale historical assignee must not
    // block the cycle or become valid again later; materialize the occurrence explicitly unassigned.
    if (!(error instanceof DomainError && [403, 404].includes(error.status))) throw error;
  }
  const taskId = crypto.randomUUID(), nextRunAt = nextOccurrence(occurrence, String(row.recurrence));
  try {
    await runTenantTransaction(db, scope, [
      db.prepare(`INSERT INTO forge_cycle_occurrence_keys(account_group_id,id,cycle_id,occurrence_key,action_id,created_at) VALUES(?,?,?,?,?,?)`)
        .bind(scope.accountGroupId, crypto.randomUUID(), id, occurrence, taskId, now),
      db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,title,detail,priority,status,due_at,metadata,created_at,updated_at)
        VALUES(?,?,?,?,'cycle',?,'cycle',?,?,?,'medium','pending',?,?,?,?)`).bind(scope.accountGroupId, taskId, scope.actorUsername, assignedUsername,
          projectId, `${id}:${occurrence.slice(0, 10)}`, row.title, clip(payload.detail, 2000) || "由项目周期自动生成，请完成本期工作并保留证据。", occurrence,
          json({ projectId, cycleId: id, period: occurrence.slice(0, 10) }), now, now),
      db.prepare("UPDATE forge_cycles SET next_run_at=?,updated_at=? WHERE account_group_id=? AND id=? AND next_run_at=? AND status='active'")
        .bind(nextRunAt, now, scope.accountGroupId, id, occurrence),
      ...await audit(db, scope, { ...row, next_run_at: nextRunAt, occurrenceId: taskId }, "run", "生成周期实例"),
    ], { checks: [cycleCheck(db, scope, row), ...assignmentChecks], requiredChanges: [0, 1, 2, 3] });
  } catch (error) {
    const committed = await existing(); if (committed) return committed.action_id;
    if (assignedUsername && error instanceof DomainError && error.status === 409) {
      try {
        await assigneeChecks(db, scope, projectId, assignedUsername);
      } catch (assigneeError) {
        // If the assignment disappeared between the initial check and the atomic batch, retry the
        // same still-pending occurrence. The second pass deliberately materializes it unassigned.
        if (assigneeError instanceof DomainError && [403, 404].includes(assigneeError.status)) {
          return materializeCycleOccurrenceWithDb(db, row, actor, now, guard);
        }
        throw assigneeError;
      }
    }
    throw error;
  }
  return taskId;
}

export async function runOrUpdateCycle(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await actorScope(db, username, role, accountGroup, input.__authenticatedActorId);
  const row = await cycleRow(db, scope, clip(input.id, 100)), action = String(input.action || "run"), now = new Date().toISOString();
  const result = { id: String(row.id), projectId: String(row.project_id), title: String(row.title), action };
  if (action === "run") { await materializeCycleOccurrenceWithDb(db, row, username, now, { accountGroup, actorName: username, actorRole: role }); return result; }
  if (!["pause", "resume", "skip", "reschedule", "carry"].includes(action)) throw expectedHttpError("invalid_request");
  const nextRunAt = action === "reschedule" ? validDate(clip(input.nextRunAt, 30)) : action === "skip" ? nextOccurrence(String(row.next_run_at), String(row.recurrence)) : String(row.next_run_at);
  const status = action === "pause" ? "paused" : action === "resume" ? "active" : row.status;
  const statements: D1PreparedStatement[] = [db.prepare("UPDATE forge_cycles SET next_run_at=?,status=?,updated_at=? WHERE account_group_id=? AND id=? AND updated_at=?")
    .bind(nextRunAt, status, now, scope.accountGroupId, row.id, row.updated_at)];
  if (action === "carry") statements.push(db.prepare(`UPDATE forge_action_items SET status='pending',due_at=?,snoozed_until='',updated_at=?,version=version+1,
    metadata=json_set(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END,'$.carriedAt',?,'$.carriedTo',?)
    WHERE account_group_id=? AND project_id=? AND source_type='cycle' AND item_type='cycle' AND substr(source_id,1,length(?)+1)=?||':'
      AND deleted_at='' AND status IN ('pending','snoozed','rejected') RETURNING id`).bind(nextRunAt, now, now, nextRunAt.slice(0, 10), scope.accountGroupId, row.project_id, row.id, row.id));
  const note = { pause: "暂停周期", resume: "恢复周期", skip: "跳过本期", reschedule: "调整周期日期", carry: "结转未完成项" }[action];
  const results = await runTenantTransaction(db, scope, [...statements, ...await audit(db, scope, { ...row, next_run_at: nextRunAt, status, updated_at: now }, action, note!)],
    { checks: [cycleCheck(db, scope, row)], requiredChanges: [0, statements.length] });
  return { ...result, nextRunAt, ...(action === "carry" ? { carriedItems: results[1].results.length } : {}) };
}

export async function deleteCycle(username: string, role: UserRole, id: unknown, actorId?: string, accountGroup?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await actorScope(db, username, role, accountGroup, actorId), row = await cycleRow(db, scope, clip(id, 100));
  const now = new Date().toISOString(), payload = { ...object(row.payload), archivedBy: scope.actorUsername, archivedAt: now };
  const count = await db.prepare("SELECT COUNT(*) AS total FROM forge_action_items WHERE account_group_id=? AND project_id=? AND source_type='cycle' AND substr(source_id,1,length(?)+1)=?||':'")
    .bind(scope.accountGroupId, row.project_id, row.id, row.id).first<{ total: number }>();
  await runTenantTransaction(db, scope, [db.prepare("UPDATE forge_cycles SET status='archived',payload=?,updated_at=? WHERE account_group_id=? AND id=? AND updated_at=?")
    .bind(json(payload), now, scope.accountGroupId, row.id, row.updated_at), ...await audit(db, scope, { ...row, payload, status: "archived" }, "archive", "结束并归档周期")],
    { checks: [cycleCheck(db, scope, row)], requiredChanges: [0, 1] });
  return { id: String(row.id), projectId: String(row.project_id), title: String(row.title), retainedInstances: Number(count?.total || 0) };
}

/** User-triggered catch-up: never broadens the captured enterprise or impersonates the cycle owner. */
export async function materializeDueCycles(username: string, role: UserRole, accountGroup?: AccountGroupContext) {
  const db = database(); if (!db) throw unexpectedDomainError();
  const scope = await actorScope(db, username, role, accountGroup), access = cyclePermission(scope);
  const now = new Date().toISOString();
  const rows = await db.prepare(`SELECT c.* FROM forge_cycles c WHERE ${access.sql} AND c.status='active' AND c.next_run_at<>''
    AND c.next_run_at<=? AND (c.stop_at='' OR c.next_run_at<=c.stop_at) ORDER BY c.next_run_at LIMIT 30`).bind(...access.bindings, now).all<Record<string, unknown>>();
  let created = 0;
  for (const row of rows.results ?? []) {
    try { await materializeCycleOccurrenceWithDb(db, row, username, now, { accountGroup, actorName: username, actorRole: role }); created++; }
    catch (error) {
      await revalidateTenantScope(db, scope);
      if (!(error instanceof DomainError && [403, 404, 409].includes(error.status))) throw error;
    }
  }
  await revalidateTenantScope(db, scope);
  return created;
}
