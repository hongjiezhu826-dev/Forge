import {
  canTransitionAiRun,
  type AiReviewDecision,
  type AiRunRef,
  type AiRunStatus,
  type AiRunView,
} from "../runTypes";
import type { AiRunActor } from "./types";
import { AiRunRepositoryError, nowIso, clip, json, changes, rawRun } from "./shared";
import { aiActorScope, scopedRef, canWrite, runAiTransaction } from "./access";
import { adapt } from "./chunks";

type RunEventInput = {
    actorUsername?: string;
    createdAt: string;
    eventType: string;
    fromStatus?: string;
    payload?: unknown;
    ref: AiRunRef;
    toStatus?: string;
};

function eventBindings(input: RunEventInput) {
  return [
    input.ref.accountGroupId,
    crypto.randomUUID(),
    input.ref.store,
    input.ref.id,
    clip(input.eventType, 80),
    clip(input.fromStatus, 40),
    clip(input.toStatus, 40),
    clip(input.actorUsername, 160),
    json(input.payload ?? {}),
    input.createdAt,
  ] as const;
}

export function eventInsertAfterChange(database: D1Database, input: RunEventInput) {
  return database.prepare(`INSERT INTO forge_ai_run_events(
    account_group_id,id,run_store,run_id,event_type,from_status,to_status,actor_username,payload,created_at
  ) SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()=1`).bind(...eventBindings(input));
}

export async function evaluateRun(database: D1Database, actor: AiRunActor, id: string, evaluation: string) {
  const scope = await aiActorScope(database, actor);
  const ref = scopedRef({ store: "generic", id }, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  if (!await canWrite(database, actor, ref, row)) throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权评价该 AI 运行。");
  const now = nowIso();
  await runAiTransaction(database, scope, ref, [
    database.prepare("UPDATE forge_ai_runs SET evaluation=? WHERE account_group_id=? AND id=? AND username=? AND project_id=?")
      .bind(clip(evaluation, 40), scope.accountGroupId, id, row.username, String(row.project_id || "")),
    eventInsertAfterChange(database, { actorUsername: scope.actorUsername, createdAt: now, eventType: "evaluated",
      ref, payload: { evaluation: clip(evaluation, 40) } }),
  ], { requiredChanges: [0, 1] });
  return true;
}

export async function reviewRun(
  database: D1Database,
  actor: AiRunActor,
  ref: AiRunRef,
  decision: AiReviewDecision,
  note = "",
  reviewedAt?: string,
): Promise<AiRunView> {
  const scope = await aiActorScope(database, actor);
  ref = scopedRef(ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  if (!await canWrite(database, actor, ref, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权复核该 AI 运行。");
  }
  if(row.surface==='feishu-meeting-actions')throw new AiRunRepositoryError('AI_RUN_INVALID','请在项目纪要中重新提取或确认行动项。');
  if(row.surface==='feishu-assistant')throw new AiRunRepositoryError('AI_RUN_INVALID','请重新发送问 FORGE 发起新的查询。');
  if(['project-deliverable-lens','project-stakeholder-strategy'].includes(String(row.surface)))throw new AiRunRepositoryError('AI_RUN_INVALID',row.surface==='project-stakeholder-strategy'?'请在干系人策略中处理这次运行。':'请在交付物核对中重试或人工确认。');
  const current = await adapt(database, row, ref);
  const target: AiRunStatus = decision === "reject" ? "rejected" : "reviewed";
  if (!canTransitionAiRun(current.status, target)) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "当前状态不能复核。");
  }
  const now = nowIso(reviewedAt);
  const update = ref.store === "generic"
    ? database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE forge_ai_runs SET status=?,review_status=?,reviewed_by=?,review_note=?,updated_at=?
        WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status=? RETURNING id`).bind(ref.accountGroupId, target, decision, actor.username, clip(note, 4_000), now, ref.id, String(row.status))
    : database.prepare(`WITH ai_tenant AS (SELECT ? AS id)
      UPDATE recruitment_ai_analysis_runs SET status=?,review_status=?,reviewed_by=?,review_note=?,updated_at=?
        WHERE account_group_id=(SELECT id FROM ai_tenant) AND id=? AND status=? RETURNING id`).bind(ref.accountGroupId, target, decision, actor.username, clip(note, 4_000), now, ref.id, String(row.status));
  const results = await runAiTransaction(database, scope, ref, [
    update,
    eventInsertAfterChange(database, {
      actorUsername: actor.username,
      createdAt: now,
      eventType: `review_${decision}`,
      fromStatus: current.status,
      payload: { note: clip(note, 4_000) },
      ref,
      toStatus: target,
    }),
  ]);
  if (changes(results[0]) !== 1) throw new AiRunRepositoryError("AI_RUN_CONFLICT", "AI 运行状态已变化。");
  const updated = await rawRun(database, ref);
  if (!updated) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  return await adapt(database, updated, ref);
}
