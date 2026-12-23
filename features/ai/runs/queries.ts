import { readFeishuCapabilities } from "../../../lib/feishu/features";
import { getRuntimeEnv } from "../../../app/runtimeEnv";
import { hasOwnerPermissions } from "../../../app/auth/roles";
import { revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import type { TenantScope } from "../../../db/accountGroupTypes";
import { filterRecruitmentAiRows } from "../recruitmentRunAccess";
import { toGenericAiRunView, toRecruitmentAiRunView, type AiRunRow } from "../runAdapters";
import type { AiRunRef, AiRunView } from "../runTypes";
import type { AiRunActor } from "./types";
import { AiRunRepositoryError, rawRun } from "./shared";
import { recruitmentActor, aiActorScope, scopedRef, getAiRunExecutionScope, canRead } from "./access";
import { latestReceipt } from "./applyReceipts";
import { adapt, statusView } from "./chunks";
import { settleExpiredRunCancellation } from "./lifecycle";

export async function getRunForExecution(database: D1Database, ref: AiRunRef): Promise<AiRunView | null> {
  const row = await rawRun(database, ref);
  if (row) await getAiRunExecutionScope(database, ref, row);
  return row ? await adapt(database, row, ref, await latestReceipt(database, ref)) : null;
}

export async function isRunCancellationRequested(
  database: D1Database,
  ref: AiRunRef,
  leaseToken = "",
): Promise<boolean> {
  const row = await rawRun(database, ref);
  if (!row) return true;
  try { await getAiRunExecutionScope(database, ref, row); }
  catch (error) {
    if (error instanceof AiRunRepositoryError && error.code === "AI_RUN_ACCESS_DENIED") return true;
    if (error && typeof error === "object" && "status" in error && [401, 403, 404, 409].includes(Number(error.status))) return true;
    throw error;
  }
  const status = String(row.status || "");
  if (["canceling", "canceled", "cancelled"].includes(status) || String(row.cancel_requested_at || "")) return true;
  return Boolean(leaseToken && String(row.lease_token || "") !== leaseToken);
}

export async function listRecoverableRunRefs(
  database: D1Database,
  before: string,
  limit = 25,
): Promise<AiRunRef[]> {
  const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
  const capabilities = readFeishuCapabilities(getRuntimeEnv);
  const query = (table: "forge_ai_runs" | "recruitment_ai_analysis_runs") => database.prepare(`SELECT id,account_group_id,
      COALESCE(NULLIF(queued_at,''),NULLIF(started_at,''),updated_at) AS recovery_at
    FROM ${table}
    WHERE account_group_id IS NOT NULL AND execution_scope<>'' AND
      (status='queued' OR (status IN ('running','canceling') AND (lease_expires_at='' OR lease_expires_at<?)))
      ${table === 'forge_ai_runs' ? "AND (surface<>'feishu-assistant' OR ?=1) AND (surface<>'feishu-meeting-actions' OR ?=1)" : ''}
    ORDER BY recovery_at,id LIMIT ?`).bind(before, ...(table === 'forge_ai_runs' ? [Number(capabilities.assistant), Number(capabilities['meeting-actions'])] : []), boundedLimit).all<{ id: string; account_group_id: string; recovery_at: string }>();
  const [generic, recruitment] = await Promise.all([
    query("forge_ai_runs"),
    query("recruitment_ai_analysis_runs"),
  ]);
  return [
    ...(generic.results ?? []).map((row) => ({ accountGroupId: row.account_group_id, id: row.id, recoveryAt: row.recovery_at, store: "generic" as const })),
    ...(recruitment.results ?? []).map((row) => ({ accountGroupId: row.account_group_id, id: row.id, recoveryAt: row.recovery_at, store: "recruitment" as const })),
  ]
    .sort((left, right) => left.recoveryAt.localeCompare(right.recoveryAt) || left.id.localeCompare(right.id))
    .slice(0, boundedLimit)
    .map(({ accountGroupId, id, store }) => ({ accountGroupId, id, store }));
}

export async function getUnifiedRun(database: D1Database, actor: AiRunActor, ref: AiRunRef): Promise<AiRunView | null> {
  const scope = await aiActorScope(database, actor);
  ref = scopedRef(ref, scope);
  let row = await rawRun(database, ref);
  if (!row || !await canRead(database, actor, ref, row)) return null;
  const current = statusView(row, ref);
  if (current.status === "canceling" && !["compensation","project-stakeholder-strategy"].includes(current.surface)) {
    await settleExpiredRunCancellation(database, ref, undefined, scope);
    row = await rawRun(database, ref) ?? row;
  }
  const receipt=await latestReceipt(database,ref);
  if(['feishu-meeting-actions','feishu-assistant','project-deliverable-lens','project-stakeholder-strategy'].includes(String(row.surface))&&!await canRead(database,actor,ref,row))return null;
  const result=await adapt(database, row, ref, receipt);
  // 长输入需要分多次读取，拼装完成后再次校验访问权限。
  await aiActorScope(database, actor);
  const fresh=await rawRun(database,ref);
  if(!fresh||fresh.input_snapshot!==row.input_snapshot||!await canRead(database,actor,ref,fresh))return null;
  return result.surface==='project-stakeholder-strategy'?{...result,inputSnapshot:null}:result;
}

/** 搜索沿用详情的来源权限，只读取权限判断所需的字段。 */
export async function readableGenericAiRunIds(database: D1Database, accountGroup: TenantScope, values: string[]) {
  const ids = [...new Set(values.filter(Boolean))];
  if (!ids.length) return new Set<string>();
  const actor = { accountGroup, username: accountGroup.actorUsername, role: accountGroup.effectiveRole };
  const scope = await aiActorScope(database, actor);
  const { results } = await database.prepare(`SELECT account_group_id,id,username,surface,source_id,project_id
    FROM forge_ai_runs WHERE account_group_id=? AND id IN(SELECT value FROM json_each(?))`)
    .bind(scope.accountGroupId, JSON.stringify(ids)).all<AiRunRow>();
  const allowed = new Set<string>();
  let cursor = 0;
  // 纪要权限可能需要远程核验文档。限制并发，每个 ID 只核验一次。
  await Promise.all(Array.from({ length: Math.min(4, results.length) }, async () => {
    while (cursor < results.length) {
      const row = results[cursor++], id = String(row.id);
      if (await canRead(database, actor, { accountGroupId: scope.accountGroupId, store: 'generic', id }, row)) allowed.add(id);
    }
  }));
  await revalidateTenantScope(database, scope);
  return allowed;
}

const GENERIC_RUN_SUMMARY_COLUMNS = `account_group_id,id,username,surface,source_id,project_id,source_path,status,model,
  prompt_version,schema_version,queued_at,progress_phase,progress_percent,heartbeat_at,cancel_requested_at,
  review_status,reviewed_by,review_note,retry_of_run_id,error_message,started_at,completed_at,updated_at`;

const RECRUITMENT_RUN_SUMMARY_COLUMNS = `account_group_id,id,analysis_type,subject_type,subject_id,requisition_id,application_id,
  model,prompt_version,schema_version,version,status,queued_at,progress_phase,progress_percent,heartbeat_at,
  cancel_requested_at,review_status,reviewed_by,review_note,supersedes_run_id,error_message,created_by,
  started_at,completed_at,updated_at`;

const RUN_SORT_EXPRESSION = "COALESCE(NULLIF(updated_at,''),NULLIF(completed_at,''),NULLIF(started_at,''),queued_at)";

type AiRunListPosition = { at: string; store: "generic" | "recruitment"; id: string };

function readAiRunListPosition(cursor: string): AiRunListPosition | null {
  if (!cursor) return null;
  try {
    const position = JSON.parse(decodeURIComponent(cursor)) as AiRunListPosition;
    if (!position || !/^\d{4}-\d{2}-\d{2}T/u.test(position.at) || !Number.isFinite(Date.parse(position.at))
      || !["generic", "recruitment"].includes(position.store) || typeof position.id !== "string" || !position.id || position.id.length > 512) throw new Error();
    return position;
  } catch { throw new AiRunRepositoryError("AI_RUN_INVALID", "AI 运行分页标识无效。"); }
}

export function aiRunListCursor(run: AiRunView) {
  return encodeURIComponent(JSON.stringify({ at: run.updatedAt, store: run.ref.store, id: run.ref.id }));
}

function runListBefore(position: AiRunListPosition | null, store: AiRunListPosition["store"]) {
  return position ? {
    sql: `AND (${RUN_SORT_EXPRESSION}<? OR (${RUN_SORT_EXPRESSION}=? AND (?<? OR (?=? AND id<?))))`,
    bindings: [position.at, position.at, store, position.store, store, position.store, position.id],
  } : { sql: "", bindings: [] };
}

const independentlyGuardedSurfaces = ["feishu-meeting-actions", "feishu-assistant", "project-deliverable-lens", "project-stakeholder-strategy", "compensation", "specialist-compensation", "performance"];

async function authorizedGenericRows(database: D1Database, actor: AiRunActor, scope: TenantScope, boundedLimit: number, before: AiRunListPosition | null) {
  const privileged = hasOwnerPermissions(actor.role);
  const accepted: AiRunRow[] = [];
  const pageSize = Math.max(50, boundedLimit);
  let position = before;
  while (accepted.length < boundedLimit) {
    const boundary = runListBefore(position, "generic");
    const page = await database.prepare(`SELECT ${GENERIC_RUN_SUMMARY_COLUMNS} FROM forge_ai_runs
      WHERE account_group_id=? AND surface NOT IN ('talent-development','compensation','specialist-compensation','performance') AND (${privileged ? `project_id='' OR EXISTS (
        SELECT 1 FROM project_hubs project
        WHERE project.account_group_id=forge_ai_runs.account_group_id AND project.id=forge_ai_runs.project_id AND project.deleted_at=''
       )` : `(project_id='' AND lower(username)=lower(?)) OR (project_id<>'' AND EXISTS (
        SELECT 1 FROM project_hubs project
        INNER JOIN project_members membership ON membership.account_group_id=project.account_group_id AND membership.project_id=project.id
          AND lower(membership.username)=lower(?) AND membership.status='active'
        WHERE project.account_group_id=forge_ai_runs.account_group_id AND project.id=forge_ai_runs.project_id AND project.deleted_at=''
      ))`}) ${boundary.sql} ORDER BY ${RUN_SORT_EXPRESSION} DESC,id DESC LIMIT ?`)
      .bind(scope.accountGroupId, ...(privileged ? [] : [actor.username, actor.username]), ...boundary.bindings, pageSize).all<AiRunRow>();
    const rows = page.results ?? [];
    for (const row of rows) {
      if (!independentlyGuardedSurfaces.includes(String(row.surface)) || await canRead(database, actor, { id: String(row.id), store: "generic" }, row)) accepted.push(row);
    }
    if (rows.length < pageSize) break;
    const last = rows.at(-1);
    position = { at: String(last?.updated_at || last?.completed_at || last?.started_at || last?.queued_at || ""), id: String(last?.id || ""), store: "generic" };
    if (!position.at || !position.id) break;
  }
  return accepted.slice(0, boundedLimit);
}

async function authorizedRecruitmentRows(database: D1Database, actor: AiRunActor, boundedLimit: number, before: AiRunListPosition | null = null) {
  const scope = await aiActorScope(database, actor);
  const accepted: AiRunRow[] = [];
  const pageSize = Math.max(50, boundedLimit);
  let position = before;
  while (accepted.length < boundedLimit) {
    const boundary = runListBefore(position, "recruitment");
    const page = await database.prepare(`SELECT ${RECRUITMENT_RUN_SUMMARY_COLUMNS} FROM recruitment_ai_analysis_runs
      WHERE account_group_id=? ${boundary.sql}
      ORDER BY ${RUN_SORT_EXPRESSION} DESC,id DESC LIMIT ?`)
      .bind(scope.accountGroupId, ...boundary.bindings, pageSize).all<AiRunRow>();
    const rows = page.results ?? [];
    if (!rows.length) break;
    accepted.push(...await filterRecruitmentAiRows(database, recruitmentActor(actor), rows));
    if (rows.length < pageSize) break;
    const last = rows.at(-1);
    position = { at: String(last?.updated_at || last?.completed_at || last?.started_at || last?.queued_at || ""), id: String(last?.id || ""), store: "recruitment" };
    if (!position.at || !position.id) break;
  }
  return accepted.slice(0, boundedLimit);
}

export async function listUnifiedRuns(
  database: D1Database,
  actor: AiRunActor,
  limit = 100,
  cursor = "",
): Promise<AiRunView[]> {
  const scope = await aiActorScope(database, actor);
  const boundedLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  const before = readAiRunListPosition(cursor);
  const [generic, recruitment, developmentReads] = await Promise.all([
    authorizedGenericRows(database, actor, scope, boundedLimit, before),
    authorizedRecruitmentRows(database, actor, boundedLimit, before),
    Promise.resolve([] as D1PreparedStatement[]),
  ]);
  // 列表查询期间若有权限撤销，在最后一次异步读取时排除对应人才记录。
  const development=developmentReads.length?await database.batch<AiRunRow>(developmentReads):[];
  const candidates = [
    ...generic.map((row) => ({ ref: { id: String(row.id), store: "generic" } as const, row })),
    ...recruitment.map((row) => ({ ref: { id: String(row.id), store: "recruitment" } as const, row })),
    ...development.flatMap(result=>result.results).map(row=>({ref:{id:String(row.id),store:'generic'} as const,row})),
  ];
  const visible=[];
  for(const candidate of candidates){if(!independentlyGuardedSurfaces.includes(String(candidate.row.surface))||await canRead(database,actor,candidate.ref,candidate.row))visible.push(candidate);}
  await revalidateTenantScope(database, scope);
  return visible
    .map(({ ref, row }) => ref.store === "generic" ? toGenericAiRunView(row) : toRecruitmentAiRunView(row))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)
      || (left.ref.store === right.ref.store ? 0 : left.ref.store < right.ref.store ? 1 : -1)
      || (left.ref.id === right.ref.id ? 0 : left.ref.id < right.ref.id ? 1 : -1))
    .slice(0, boundedLimit);
}
