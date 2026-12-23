import { readFeishuCapabilities } from "../../../lib/feishu/features";
import { getRuntimeEnv } from "../../../app/runtimeEnv";
import { hasOwnerPermissions } from "../../../app/auth/roles";
import { requireTenantScope } from "../../../app/auth/accountGroupContext";
import type { TenantScope } from "../../../db/accountGroupTypes";
import { tenantRequireChanges, tenantTransactionCheck } from "../../../db/tenantTransactions";
import { tenantMutationGuard } from "../../../db/tenantScope";
import type { AiRunRow } from "../runAdapters";
import type { AiRunRef } from "../runTypes";
import type { AiRunActor } from "./types";
import { AiRunRepositoryError, nowIso, changes, rawRun } from "./shared";
import {
  aiActorScope,
  scopedRef,
  parseExecutionScope,
  getAiRunExecutionScope,
  canRead,
  canWrite,
  projectRunAccess,
  sourceWriteGuard,
  runAiTransaction,
} from "./access";
import { eventInsertAfterChange } from "./events";
import { getAiApplyReceiptContext } from "./applyReceipts";

function authorizationFailure(error: unknown) {
  return error instanceof AiRunRepositoryError && ["AI_RUN_ACCESS_DENIED", "AI_RUN_NOT_FOUND"].includes(error.code)
    || Boolean(error && typeof error === "object" && "status" in error && [401, 403, 404, 409].includes(Number(error.status)));
}

/** 仅供调度器以系统身份终止失去授权的任务，跳过结果应用。 */
export async function retireUnauthorizedAiWork(database: D1Database, kind: "runs" | "receipts", limit = 25, observedAt?: string) {
  const now = nowIso(observedAt);
  const count = Math.max(25, Math.min(200, Math.trunc(limit) * 4));
  const tables = kind === "receipts" ? ["forge_ai_apply_receipts"] as const
    : ["forge_ai_runs", "recruitment_ai_analysis_runs"] as const;
  for (const table of tables) {
    const pending = table === "forge_ai_apply_receipts";
    const capabilities = readFeishuCapabilities(getRuntimeEnv);
    const rows = await database.prepare(`SELECT * FROM ${table} WHERE account_group_id IS NOT NULL AND ${pending
      ? "status='pending'" : "(status='queued' OR (status IN ('running','canceling') AND (lease_expires_at='' OR lease_expires_at<?)))"}
      ${table === 'forge_ai_runs' ? "AND (surface<>'feishu-assistant' OR ?=1) AND (surface<>'feishu-meeting-actions' OR ?=1)" : ''}
      ORDER BY updated_at,id LIMIT ?`).bind(...(pending ? [] : [now]), ...(table === 'forge_ai_runs' ? [Number(capabilities.assistant), Number(capabilities['meeting-actions'])] : []), count).all<AiRunRow>();
    for (const row of rows.results ?? []) {
      if (row.surface === 'feishu-assistant' && !readFeishuCapabilities(getRuntimeEnv).assistant) continue;
      if (row.surface === 'feishu-meeting-actions' && !readFeishuCapabilities(getRuntimeEnv)['meeting-actions']) continue;
      const ref: AiRunRef = { accountGroupId: String(row.account_group_id),
        id: String(pending ? row.run_id : row.id), store: pending ? String(row.run_store) as AiRunRef["store"]
          : table === "forge_ai_runs" ? "generic" : "recruitment" };
      try {
        if (pending) await getAiApplyReceiptContext(database, { accountGroupId: ref.accountGroupId, id: String(row.id) });
        else await getAiRunExecutionScope(database, ref, row);
        continue;
      } catch (error) { if (!authorizationFailure(error)) throw error; }
      let liveGuard: { sql: string; bindings: unknown[] } = { sql: "0", bindings: [] };
      try {
        const scope = parseExecutionScope(row, String(pending ? row.reviewer_username : ref.store === "generic" ? row.username : row.created_by));
        const run = pending ? await rawRun(database, ref) : row;
        const actor = tenantMutationGuard(scope);
        const source = run ? await sourceWriteGuard(database,scope, ref, run) : { sql: "0", bindings: [] };
        liveGuard = { sql: `(${actor.sql}) AND (${source.sql})`, bindings: [...actor.bindings, ...source.bindings] };
      } catch (error) { if (!authorizationFailure(error)) throw error; }
      const root = pending ? "forge_ai_apply_receipts" : table;
      const mutation = pending
        ? database.prepare(`UPDATE forge_ai_apply_receipts SET status='failed',error_code='AI_AUTHORIZATION_REVOKED',updated_at=?
          WHERE account_group_id=? AND id=? AND execution_scope=? AND status='pending' AND NOT (${liveGuard.sql})`)
          .bind(now, ref.accountGroupId, row.id, String(row.execution_scope || ""), ...liveGuard.bindings)
        : database.prepare(`UPDATE ${root} SET status='failed',error_code='AI_AUTHORIZATION_REVOKED',
          error_message='企业权限或数据访问权限已变化，请刷新权限后重新发起；原始材料已保留。',
          progress_phase='failed',progress_percent=100,lease_token='',lease_expires_at='',heartbeat_at=?,completed_at=?,updated_at=?
          WHERE account_group_id=? AND id=? AND execution_scope=? AND status=? AND NOT (${liveGuard.sql})`)
          .bind(now, now, now, ref.accountGroupId, row.id, String(row.execution_scope || ""), row.status, ...liveGuard.bindings);
      const performanceDraftFailure = !pending && table === "forge_ai_runs" && row.surface === "performance"
        ? database.prepare(`UPDATE performance_ai_drafts SET state='failed',updated_at=?
          WHERE account_group_id=? AND run_id=? AND state='running'`).bind(now, ref.accountGroupId, ref.id)
        : null;
      await database.batch([...(performanceDraftFailure ? [performanceDraftFailure] : []), mutation, eventInsertAfterChange(database, { ref, createdAt: now, actorUsername: "system:authorization-recovery",
        eventType: pending ? "apply_authorization_revoked" : "execution_authorization_revoked", fromStatus: String(row.status), toStatus: "failed",
        payload: pending ? { receiptId: row.id } : {} })]);
    }
  }
}

const TERMINAL_RUN_STATUSES = [
  "canceled",
  "cancelled",
  "failed",
  "succeeded",
  "completed",
  "partial",
  "needs_review",
  "reviewed",
  "rejected",
  "applied",
  "audited",
] as const;

const TERMINAL_RUN_STATUS_SQL = TERMINAL_RUN_STATUSES.map(() => "?").join(",");

const AI_RUN_RETENTION_MS = 24 * 60 * 60 * 1_000;

function retentionCutoff(referenceAt?: string) {
  const reference = referenceAt ? Date.parse(referenceAt) : Date.now();
  if (!Number.isFinite(reference)) {
    throw new AiRunRepositoryError("AI_RUN_INVALID", "AI 运行保留时间无效。");
  }
  return new Date(reference - AI_RUN_RETENTION_MS).toISOString();
}

const RECRUITMENT_RETAINED_STATUSES = [
  "succeeded",
  "completed",
  "partial",
  "needs_review",
  "reviewed",
  "applied",
  "audited",
] as const;

const RECRUITMENT_RETAINED_SQL = RECRUITMENT_RETAINED_STATUSES.map(status => `'${status}'`).join(",");

// Keep text-only emptiness consistent with String.trim() in analysisPublic.
const REPORT_WHITESPACE_SQL = "char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)";

function recruitmentReportHasOutput(column: string) {
  return `(CASE WHEN json_valid(${column}) THEN json_type(${column})='object' AND EXISTS(
    SELECT 1 FROM json_tree(${column}) part
    WHERE part.type IN ('integer','real','true','false')
      OR (part.type='text' AND trim(part.atom,${REPORT_WHITESPACE_SQL})<>'')
  ) ELSE 0 END)`;
}

const RECRUITMENT_LATEST_SUCCESS_PREDICATE = `(
  recruitment_ai_analysis_runs.status IN (${RECRUITMENT_RETAINED_SQL})
  AND ${recruitmentReportHasOutput("recruitment_ai_analysis_runs.output_snapshot")}
  AND NOT EXISTS(
    SELECT 1 FROM recruitment_ai_analysis_runs newer
    WHERE newer.account_group_id=recruitment_ai_analysis_runs.account_group_id
      AND newer.analysis_type=recruitment_ai_analysis_runs.analysis_type
      AND newer.subject_type=recruitment_ai_analysis_runs.subject_type
      AND newer.subject_id=recruitment_ai_analysis_runs.subject_id
      AND newer.status IN (${RECRUITMENT_RETAINED_SQL})
      AND ${recruitmentReportHasOutput("newer.output_snapshot")}
      AND (
        newer.version > recruitment_ai_analysis_runs.version
        OR (newer.version = recruitment_ai_analysis_runs.version AND newer.id > recruitment_ai_analysis_runs.id)
      )
  )
)`;

async function isLatestSuccessfulRecruitmentReport(database: D1Database, accountGroupId: string, runId: string) {
  return Boolean(await database.prepare(`SELECT 1 FROM recruitment_ai_analysis_runs
    WHERE account_group_id=? AND id=? AND ${RECRUITMENT_LATEST_SUCCESS_PREDICATE}`)
    .bind(accountGroupId, runId).first());
}

async function domainRunRetention(database: D1Database, store: AiRunRef['store']) {
  if (store === 'recruitment') {
    // 同一候选人/岗位/申请/面试仅永久保留最新一份成功的分析报告，
    // 更早的 superseded 历史版本与失败/取消记录仍按 24 小时留存策略自动回收，避免冗余占用空间。
    return `AND NOT ${RECRUITMENT_LATEST_SUCCESS_PREDICATE}`;
  }
  // 已关联业务记录的运行遵循各域的保留期限，并保留运行终态。
  // 各域独立清理私有快照，保留结果链接。
  const references = [
    ['feishu_assistant_requests', 'central_run_id'],
    ['project_meeting_extractions', 'central_run_id'],
  ] as const;
  // 旧版本数据库和迁移测试数据可能缺少部分业务表。
  const tables = await database.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN (${references.map(() => '?').join(',')})`)
    .bind(...references.map(([table]) => table)).all<{ name: string }>();
  const present = new Set(tables.results.map(row => row.name));
  return references.filter(([table]) => present.has(table)).map(([table, column]) =>
    `AND NOT EXISTS(SELECT 1 FROM ${table} retained_domain WHERE retained_domain.account_group_id=forge_ai_runs.account_group_id AND retained_domain.${column}=forge_ai_runs.id)`
  ).join(' ');
}

async function terminalDeletionStatements(database: D1Database, ref: AiRunRef, cutoff?: string) {
  const accountGroupId = ref.accountGroupId;
  if (!accountGroupId) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "AI 清理缺少企业上下文。");
  const table = ref.store === "generic" ? "forge_ai_runs" : "recruitment_ai_analysis_runs";
  const retention=await domainRunRetention(database,ref.store);
  return [
      database.prepare(`DELETE FROM ${table} WHERE account_group_id=? AND id=?
        ${cutoff ? "AND COALESCE(NULLIF(completed_at,''),NULLIF(updated_at,''),NULLIF(started_at,''),queued_at)<=?" : ""}
        ${retention} AND status IN (${TERMINAL_RUN_STATUS_SQL}) AND NOT EXISTS(
          SELECT 1 FROM forge_ai_apply_receipts r WHERE r.account_group_id=? AND r.run_store=? AND r.run_id=? AND r.status='pending'
        ) RETURNING id`).bind(accountGroupId, ref.id, ...(cutoff ? [cutoff] : []), ...TERMINAL_RUN_STATUSES, accountGroupId, ref.store, ref.id),
      database.prepare("DELETE FROM forge_ai_run_events WHERE account_group_id=? AND run_store=? AND run_id=?")
        .bind(accountGroupId, ref.store, ref.id),
      database.prepare("DELETE FROM forge_ai_apply_receipts WHERE account_group_id=? AND run_store=? AND run_id=?")
        .bind(accountGroupId, ref.store, ref.id),
      ...(ref.store === "generic" ? [database.prepare("DELETE FROM forge_search_documents WHERE account_group_id=? AND doc_key=?")
        .bind(accountGroupId, `ai-run:${ref.id}`)] : []),
    ];
}

async function deleteRunRefs(database: D1Database, scope: TenantScope, refs: AiRunRef[], relaxedGuard = false) {
  let generic = 0;
  let recruitment = 0;
  for (const requested of refs) {
    const ref = scopedRef(requested, scope);
    const statements = await terminalDeletionStatements(database, ref);
    // 终态清理校验当前管理权限，输入时效在执行时校验。
    const results = await runAiTransaction(database, scope, ref, statements, { requiredChanges: [0], preserveStaleInput: true, relaxedSurfaceGuard: relaxedGuard });
    if (ref.store === "generic") generic += changes(results[0]);
    else recruitment += changes(results[0]);
  }
  return { generic, recruitment, total: generic + recruitment };
}

/** 运行关联的策略或干系人已删除时，记录所属人或企业管理员仍可清理终态记录。 */
async function canDeleteTerminalRun(database: D1Database, actor: AiRunActor, row: AiRunRow) {
  if (row.account_group_id !== requireTenantScope(actor).accountGroupId) return false;
  if ((row.surface === 'compensation' || row.surface === 'specialist-compensation')
    && !await canRead(database, actor, { id: String(row.id), store: 'generic' }, row)) return false;
  if (hasOwnerPermissions(actor.role)) return true;
  const created = String(row.username || "").toLowerCase();
  if (created && created === actor.username.toLowerCase()) return true;
  const projectId = String(row.project_id || "");
  return projectId ? projectRunAccess(database, actor, row, "update") : false;
}

export async function deleteAuthorizedTerminalRun(
  database: D1Database,
  actor: AiRunActor,
  ref: AiRunRef,
) {
  const scope = await aiActorScope(database, actor);
  ref = scopedRef(ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  const salary = row.surface === 'compensation' || row.surface === 'specialist-compensation';
  if (salary ? !await canDeleteTerminalRun(database, actor, row)
    : !await canWrite(database, actor, ref, row) && !await canDeleteTerminalRun(database, actor, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权删除该 AI 运行。");
  }
  if (!TERMINAL_RUN_STATUSES.includes(String(row.status) as typeof TERMINAL_RUN_STATUSES[number])) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "运行中的 AI 任务必须先取消，不能直接删除。");
  }
  if (
    ref.store === "recruitment" &&
    await isLatestSuccessfulRecruitmentReport(database, scope.accountGroupId, ref.id)
  ) {
    throw new AiRunRepositoryError(
      "AI_RUN_CONFLICT",
      "最新的招聘分析报告已永久留存，请仅从浮窗收起，不可在此删除原报告。",
    );
  }
  const removed = await deleteRunRefs(database, scope, [ref], true);
  if (removed.total !== 1) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行状态已变化，请刷新后重试。");
  }
  return removed;
}

async function clearTerminalRuns(database: D1Database, actor: AiRunActor, cutoff?: string) {
  const scope = await aiActorScope(database, actor);
  const removed = { generic: 0, recruitment: 0, total: 0 };
  for (const store of ["generic", "recruitment"] as const) {
    const table = store === "generic" ? "forge_ai_runs" : "recruitment_ai_analysis_runs";
    const retention=await domainRunRetention(database,store);
    let cursor = "";
    for (;;) {
      const result = await database.prepare(`SELECT * FROM ${table}
        WHERE account_group_id=? AND status IN (${TERMINAL_RUN_STATUS_SQL}) AND id>? ${retention}
        AND NOT EXISTS(SELECT 1 FROM forge_ai_apply_receipts r
          WHERE r.account_group_id=${table}.account_group_id AND r.run_store=? AND r.run_id=${table}.id AND r.status='pending')
        ${cutoff ? "AND COALESCE(NULLIF(completed_at,''),NULLIF(updated_at,''),NULLIF(started_at,''),queued_at)<=?" : ""}
        ORDER BY id LIMIT 100`)
        .bind(scope.accountGroupId, ...TERMINAL_RUN_STATUSES, cursor, store, ...(cutoff ? [cutoff] : [])).all<AiRunRow>();
      const rows = result.results ?? [];
      if (!rows.length) break;
      cursor = String(rows.at(-1)?.id || cursor);
      const allowed: AiRunRef[] = [];
      for (const row of rows) {
        const ref: AiRunRef = { accountGroupId: scope.accountGroupId, id: String(row.id), store };
        // 批量清理沿用单条删除的权限。企业 Owner、创建者或当前项目经理可清理已删除来源的终态记录。
        const salary = row.surface === 'compensation' || row.surface === 'specialist-compensation';
        if (salary ? await canDeleteTerminalRun(database, actor, row)
          : await canWrite(database, actor, ref, row) || await canDeleteTerminalRun(database, actor, row)) allowed.push(ref);
      }
      const batch = await deleteRunRefs(database, scope, allowed, true);
      removed.generic += batch.generic;
      removed.recruitment += batch.recruitment;
      removed.total += batch.total;
      if (rows.length < 100) break;
    }
  }
  return removed;
}

export async function purgeExpiredAiRuns(database: D1Database, actor: AiRunActor, referenceAt?: string) {
  return clearTerminalRuns(database, actor, retentionCutoff(referenceAt));
}

/** 定时任务以系统身份枚举元数据，按明确的租户范围删除终态记录，不向请求方返回租户内容。 */
export async function purgeExpiredAiRunsSystem(database: D1Database, referenceAt?: string) {
  const cutoff = retentionCutoff(referenceAt);
  const groups = await database.prepare("SELECT id FROM account_groups WHERE status='active' ORDER BY id").all<{ id: string }>();
  const removed = { generic: 0, recruitment: 0, total: 0 };
  for (const group of groups.results ?? []) {
    for (const store of ["generic", "recruitment"] as const) {
      const table = store === "generic" ? "forge_ai_runs" : "recruitment_ai_analysis_runs";
      const retention=await domainRunRetention(database,store);
      let cursor = "";
      for (;;) {
        const rows = await database.prepare(`SELECT id FROM ${table} WHERE account_group_id=? AND id>?
          AND status IN (${TERMINAL_RUN_STATUS_SQL}) ${retention}
          AND COALESCE(NULLIF(completed_at,''),NULLIF(updated_at,''),NULLIF(started_at,''),queued_at)<=?
          AND NOT EXISTS(SELECT 1 FROM forge_ai_apply_receipts r WHERE r.account_group_id=${table}.account_group_id
            AND r.run_store=? AND r.run_id=${table}.id AND r.status='pending')
          ORDER BY id LIMIT 100`).bind(group.id, cursor, ...TERMINAL_RUN_STATUSES, cutoff, store).all<{ id: string }>();
        if (!rows.results.length) break;
        for (const row of rows.results) {
          cursor = row.id;
          const statements = await terminalDeletionStatements(database, { accountGroupId: group.id, id: row.id, store }, cutoff);
          const results = await database.batch([
            tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active')", group.id),
            statements[0], tenantRequireChanges(database), ...statements.slice(1),
          ]);
          removed[store] += changes(results[1]);
          removed.total += changes(results[1]);
        }
        if (rows.results.length < 100) break;
      }
    }
  }
  return removed;
}

export async function clearAuthorizedTerminalRuns(database: D1Database, actor: AiRunActor) {
  return clearTerminalRuns(database, actor);
}
