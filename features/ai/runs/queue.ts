import { prepareAiInput, readAiInput, aiInputChunkWrites, serializeAiInput, adapt, statusView } from "./chunks";
import { isRemovedModuleAiSurface } from "../removedModuleSurfaces";
import { meetingActionRunGuard } from "../meetingActionRunAccess";
import { meetingDigest } from "../../../lib/feishu/meetingContracts";
import type { MeetingExtractionRow } from "../../../db/feishuMeetingExtraction";
import { assistantFingerprint, assistantRequest, feishuAssistantRunGuard } from "../feishuAssistantRunAccess";
import { hasOwnerPermissions } from "../../../app/auth/roles";
import { requireTenantScope } from "../../../app/auth/accountGroupContext";
import { tenantTransactionCheck } from "../../../db/tenantTransactions";
import { lensDigest } from "../../../db/projectDeliverableLensAccess";
import { strategyDigest } from "../../../lib/projects/stakeholders/strategy";
import { canAccessRecruitmentAiRun, recruitmentAiWriteCheck } from "../recruitmentRunAccess";
import { compensationAiWriteGuard, specialistCompensationAiGuard } from "../compensationRunAccess";
import { qualificationIdpWriteGuard } from "../qualificationIdpRunAccess";
import {
  performanceAiBindDraft,
  performanceAiQueueGuard,
  performanceAiWriteGuard,
} from "../performanceRunAccess";
import { comparisonQueueBinding } from "../comparisonRunAccess";
import { stakeholderStrategyQueueBinding } from "../stakeholderStrategyRunAccess";
import type { AiRunRef, AiRunView } from "../runTypes";
import type { AiRunActor, CreateAiRunInput } from "./types";
import { AiRunRepositoryError, nowIso, clip, rawRun } from "./shared";
import { aiActorScope, scopedRef, canRead, canWrite, runAiTransaction } from "./access";
import { eventInsertAfterChange } from "./events";
import { getUnifiedRun } from "./queries";
import { isRecord, providerInput } from "../surfaces/shared";
import { DEEPSEEK_MODEL, longContextBody } from "../../../lib/ai/longContext.mjs";

export async function createQueuedRun(database: D1Database, input: CreateAiRunInput): Promise<AiRunView> {
  if(input.store==='generic'&&input.surface==='talent-development') throw new AiRunRepositoryError('AI_RUN_INVALID','人才盘点功能已永久移除。');
  if (input.store === "generic" && isRemovedModuleAiSurface(input.surface)) throw new AiRunRepositoryError("AI_RUN_INVALID", "该模块已移除。");
  const context = requireTenantScope(input);
  const scope = await aiActorScope(database, { accountGroup: context, username: input.username,
    role: input.store === "generic" ? input.actorRole ?? context.effectiveRole : context.effectiveRole });
  let id:string = crypto.randomUUID();
  const meeting = input.store === 'generic' && input.surface === 'feishu-meeting-actions';
  let meetingBinding: D1PreparedStatement | null = null;
  let meetingChecks: D1PreparedStatement[] = [];
  if (meeting) {
    const extraction = await database.prepare('SELECT * FROM project_meeting_extractions WHERE account_group_id=? AND id=?')
      .bind(scope.accountGroupId, input.sourceId).first<MeetingExtractionRow>();
    const frozen = extraction && JSON.parse(extraction.input_json) as { providerBody: { model: string } } | null;
    if (!extraction || !frozen || extraction.actor_user_id !== scope.actorUserId || input.requestId !== extraction.id
      || input.projectId !== extraction.project_id || input.retryOf || input.model !== frozen.providerBody.model
      || input.sourcePath !== `/projects?id=${encodeURIComponent(extraction.project_id)}`
      || input.promptVersion !== extraction.prompt_version || input.schemaVersion !== extraction.schema_version
      || serializeAiInput(input.inputSnapshot) !== serializeAiInput(frozen)) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '纪要运行缺少有效来源绑定。');
    id = `meeting-run-${await meetingDigest([scope.accountGroupId, extraction.id])}`;
    const prior = await rawRun(database, { accountGroupId: scope.accountGroupId, store: 'generic', id });
    if (prior) {
      if (!await canRead(database, { accountGroup: scope, username: scope.actorUsername, role: scope.effectiveRole }, { accountGroupId: scope.accountGroupId, store: 'generic', id }, prior)) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '纪要来源已不可访问。');
      return adapt(database, prior, { accountGroupId: scope.accountGroupId, store: 'generic', id });
    }
    const guard = await meetingActionRunGuard(database, scope, { id, source_id: extraction.id, username: scope.actorUsername, project_id: extraction.project_id }, true);
    if (!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '纪要来源权限已变化。');
    meetingChecks = [tenantTransactionCheck(database, guard.sql, ...guard.bindings), tenantTransactionCheck(database,
      "EXISTS(SELECT 1 FROM project_meeting_extractions WHERE account_group_id=? AND id=? AND input_json=? AND status='queued')", scope.accountGroupId, extraction.id, extraction.input_json)];
    meetingBinding = database.prepare("UPDATE project_meeting_extractions SET central_run_id=? WHERE account_group_id=? AND id=? AND central_run_id='' AND status='queued'")
      .bind(id, scope.accountGroupId, extraction.id);
  }
  const assistant = input.store === 'generic' && input.surface === 'feishu-assistant';
  if (assistant) {
    const request = await assistantRequest(database, scope.accountGroupId, input.sourceId);
    if (!request || request.work_id !== input.requestId || request.actor_user_id !== scope.actorUserId || input.projectId
      || input.retryOf || request.model !== input.model || request.input_digest !== await assistantFingerprint(input.inputSnapshot)
      || input.promptVersion !== 'feishu-assistant/v1' || input.schemaVersion !== 'feishu-assistant/v1'
      || input.sourcePath !== `/feishu/assistant/${request.id}`) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '问答运行缺少有效来源绑定。');
    id = `assistant-run-${await assistantFingerprint([scope.accountGroupId, request.work_id])}`;
    const prior = await rawRun(database, { accountGroupId: scope.accountGroupId, store: 'generic', id });
    if (prior) {
      const actor = { accountGroup: scope, username: scope.actorUsername, role: scope.effectiveRole };
      if (!await canRead(database, actor, { accountGroupId: scope.accountGroupId, store: 'generic', id }, prior)) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '问答来源权限已变化。');
      return adapt(database, prior, { accountGroupId: scope.accountGroupId, store: 'generic', id });
    }
  }
  const strategy=input.store==='generic'&&input.surface==='project-stakeholder-strategy';
  const comparison=input.store==='generic'&&input.surface==='project-deliverable-lens';
  if (comparison || strategy) {
    if (!input.requestId) throw new AiRunRepositoryError("AI_RUN_INVALID", "运行缺少来源绑定。");
    const identity = [scope.accountGroupId, input.sourceId, input.requestId];
    id = strategy ? `strategy-${await strategyDigest(identity)}` : `lens-${await lensDigest(identity)}`;
  }
  const createdAt = nowIso(input.now);
  const ref: AiRunRef = { accountGroupId: scope.accountGroupId, id, store: input.store };
  const packed=await prepareAiInput(input.inputSnapshot);
  const replayComparison=async()=>{
    if(!comparison&&!strategy)return null;
    const prior=await rawRun(database,ref);if(!prior)return null;
    const actor={accountGroup:scope,username:scope.actorUsername,role:scope.effectiveRole};
    if(!await canRead(database,actor,ref,prior)||(strategy&&!await canWrite(database,actor,ref,prior)))throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED','运行来源不可访问。');
    if(prior.source_id!==input.sourceId||serializeAiInput(await readAiInput(database,{accountGroupId:scope.accountGroupId,store:ref.store,id:ref.id},prior.input_snapshot))!==serializeAiInput(input.inputSnapshot)||prior.surface!==input.surface||(strategy&&(prior.username!==scope.actorUsername||prior.project_id!==input.projectId||prior.model!==input.model||prior.prompt_version!==input.promptVersion||prior.schema_version!==input.schemaVersion||prior.source_path!==input.sourcePath||input.retryOf)))throw new AiRunRepositoryError('AI_RUN_CONFLICT','运行请求内容已变化。');
    return adapt(database,prior,ref);
  };
  const previousComparison=await replayComparison();if(previousComparison)return previousComparison;
  if (input.retryOf && input.retryOf.store !== input.store) {
    throw new AiRunRepositoryError("AI_RUN_INVALID", "重试记录必须来自同一运行存储。");
  }
  const checks: D1PreparedStatement[] = [...meetingChecks];
  let assistantBind: D1PreparedStatement | null = null;
  if (assistant) {
    const guard = await feishuAssistantRunGuard(database, scope, { id, username: scope.actorUsername, source_id: input.sourceId }, true, true);
    if (!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED', '问答来源权限已变化。');
    checks.push(tenantTransactionCheck(database, guard.sql, ...guard.bindings));
    assistantBind = database.prepare("UPDATE feishu_assistant_requests SET central_run_id=? WHERE account_group_id=? AND id=? AND central_run_id=''")
      .bind(id, scope.accountGroupId, input.sourceId);
  }
  const comparisonBinding=comparison?await comparisonQueueBinding(database,scope,input,id):strategy?await stakeholderStrategyQueueBinding(database,scope,input,id):null;
  if(comparisonBinding)checks.push(...comparisonBinding.checks);
  let performanceBind:D1PreparedStatement|null=null;
  let performancePostCheck:D1PreparedStatement|null=null;
  if (input.store === "generic") {
    const guard = qualificationIdpWriteGuard(scope, { surface: input.surface, input_snapshot: packed.serialized });
    if (guard) {
      if (!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) {
        throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "IDP 来源或 HRBP 职责范围已变化，请重新选择员工。");
      }
      checks.push(tenantTransactionCheck(database, guard.sql, ...guard.bindings));
    }
  }
  if (input.store === "generic" && (input.surface === "compensation" || input.surface === 'specialist-compensation')) {
    const identity = { source_id: clip(input.sourceId, 512), username: input.username, project_id: clip(input.projectId, 160) };
    const guard = input.surface === 'compensation' ? compensationAiWriteGuard(scope, identity)
      : specialistCompensationAiGuard(scope, identity, true);
    if (!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) {
      throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "薪酬 AI 来源不存在或无权访问。");
    }
    checks.push(tenantTransactionCheck(database, guard.sql, ...guard.bindings));
  }
  if(input.store==='generic'&&input.surface==='performance'){
    const draftId=clip(input.sourceId,512),guard=performanceAiQueueGuard(scope,draftId,createdAt);
    if(!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw new AiRunRepositoryError('AI_RUN_ACCESS_DENIED','绩效 AI 草稿、目标版本或当前权限已经变化，请刷新后重试。');
    checks.push(tenantTransactionCheck(database,guard.sql,...guard.bindings));
    performanceBind=performanceAiBindDraft(database,scope,draftId,id,createdAt);
    const post=performanceAiWriteGuard(scope,{surface:'performance',source_id:draftId,id});
    performancePostCheck=tenantTransactionCheck(database,post.sql,...post.bindings);
  }
  if (input.retryOf) {
    const retryRef = scopedRef(input.retryOf, scope);
    const prior = await rawRun(database, retryRef);
    if (!prior) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "重试来源不存在。");
    if (!await canWrite(database, { accountGroup: scope, username: scope.actorUsername, role: scope.effectiveRole }, retryRef, prior)) {
      throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权重试该 AI 运行。");
    }
    const table = retryRef.store === "generic" ? "forge_ai_runs" : "recruitment_ai_analysis_runs";
    checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM ${table} WHERE account_group_id=? AND id=?)`, scope.accountGroupId, retryRef.id));
  }
  if (input.store === "recruitment" && !await canAccessRecruitmentAiRun(database,
    { accountGroup: scope, role: scope.effectiveRole, username: scope.actorUsername },
    { account_group_id: scope.accountGroupId, id, subject_type: clip(input.subjectType, 80), subject_id: clip(input.subjectId, 512),
      requisition_id: clip(input.requisitionId, 160), application_id: clip(input.applicationId, 160) }, true)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "招聘 AI 来源不存在或无权访问。");
  }
  if (input.store === "recruitment") checks.push(recruitmentAiWriteCheck(database, scope,
    { account_group_id: scope.accountGroupId, id, subject_type: clip(input.subjectType, 80), subject_id: clip(input.subjectId, 512),
      analysis_type: input.analysisType, input_snapshot: packed.serialized,
      requisition_id: clip(input.requisitionId, 160), application_id: clip(input.applicationId, 160) }));
  const insert = input.store === "generic"
    ? (() => {
      const projectId = clip(input.projectId, 160);
      const guardedUsername = projectId
        ? `CASE WHEN EXISTS (
            SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND (
              ?=1 OR EXISTS (SELECT 1 FROM project_members m WHERE m.account_group_id=p.account_group_id AND m.project_id=p.id
                AND lower(m.username)=lower(?) AND m.status='active')
            )
          ) THEN ? ELSE NULL END`
        : "?";
      const usernameBindings = projectId
        ? [scope.accountGroupId, projectId, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, clip(input.username, 160), clip(input.username, 160)]
        : [clip(input.username, 160)];
      return database.prepare(`INSERT INTO forge_ai_runs(
        account_group_id,execution_scope,id,username,surface,source_id,project_id,source_path,status,model,prompt_version,schema_version,
        input_snapshot,output_snapshot,queued_at,progress_phase,progress_percent,heartbeat_at,
        cancel_requested_at,review_status,reviewed_by,review_note,retry_of_run_id,lease_token,
        lease_expires_at,error_code,error_message,error_detail,evaluation,started_at,completed_at,duration_ms,updated_at
      ) VALUES(?,?,?,${guardedUsername},?,?,?,?,'queued',?,?,?,?,'',?,'queued',0,?,'','pending','','',?,'','','','','','','','',0,?)`).bind(
        scope.accountGroupId,
        JSON.stringify(scope),
        id,
        ...usernameBindings,
        clip(input.surface, 80),
        clip(input.sourceId, 512),
        projectId,
        clip(input.sourcePath, 500),
        clip(input.model, 160),
        clip(input.promptVersion, 100) || "v1",
        clip(input.schemaVersion, 100) || "v1",
        packed.serialized,
        createdAt,
        createdAt,
        clip(input.retryOf?.id, 512),
        createdAt,
      );
    })()
    : database.prepare(`INSERT INTO recruitment_ai_analysis_runs(
        account_group_id,execution_scope,id,legacy_id,analysis_type,subject_type,subject_id,requisition_id,application_id,model,
        prompt_version,schema_version,version,input_snapshot,output_snapshot,status,queued_at,
        progress_phase,progress_percent,heartbeat_at,cancel_requested_at,review_status,reviewed_by,
        review_note,supersedes_run_id,lease_token,lease_expires_at,error_code,correlation_id,
        error_message,created_by,started_at,completed_at,updated_at
      ) VALUES(?,?,?,'',?,?,?,?,?,?,?,?,
        MAX(?,(SELECT COALESCE(MAX(version),0)+1 FROM recruitment_ai_analysis_runs
          WHERE account_group_id=? AND analysis_type=? AND subject_type=? AND subject_id=?)),
        ?,'{}','queued',?,'queued',0,?,'','pending','','',?,'','','','','',?,'','',?)`).bind(
        scope.accountGroupId,
        JSON.stringify(scope),
        id,
        clip(input.analysisType, 80),
        clip(input.subjectType, 80),
        clip(input.subjectId, 512),
        clip(input.requisitionId, 160),
        clip(input.applicationId, 160),
        clip(input.model, 160),
        clip(input.promptVersion, 100) || "v1",
        clip(input.schemaVersion, 100) || "v1",
        Math.max(1, Math.trunc(input.version)),
        scope.accountGroupId,
        clip(input.analysisType, 80),
        clip(input.subjectType, 80),
        clip(input.subjectId, 512),
        packed.serialized,
        createdAt,
        createdAt,
        clip(input.retryOf?.id, 512),
        clip(input.username, 160),
        createdAt,
      );
  const statements=[
    insert,
    ...(meetingBinding ? [meetingBinding] : []),
    ...(assistantBind ? [assistantBind] : []),
    ...(comparisonBinding?[comparisonBinding.bind]:[]),
    ...(performanceBind&&performancePostCheck?[performanceBind,performancePostCheck]:[]),
    eventInsertAfterChange(database, {
      actorUsername: input.username,
      createdAt,
      eventType: "queued",
      ref,
      toStatus: "queued",
    }),
    ...aiInputChunkWrites(database,{accountGroupId:scope.accountGroupId,store:ref.store,id:ref.id},packed.chunks),
  ];
  try{
    await runAiTransaction(database, scope, ref, statements, {checks,requiredChanges:meetingBinding||assistantBind||comparisonBinding?[0,1]:performanceBind?[0,1,3]:[]});
  }catch(error){
    if (assistant || meeting) {
      const raced = await getUnifiedRun(database, { accountGroup: scope, username: scope.actorUsername, role: scope.effectiveRole }, ref);
      if (raced) return raced;
    }
    if(comparison||strategy){const raced=await replayComparison();if(raced)return raced;}
    throw error;
  }
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行创建后无法读取。");
  return await adapt(database, row, ref);
}

function retryInput(snapshot: unknown, model: string) {
  const wrapped = isRecord(snapshot) && isRecord(snapshot.data);
  const input = wrapped ? snapshot.data : snapshot;
  if (!isRecord(input) || input.contract !== "forge-ai-provider/v1") {
    return { inputSnapshot: snapshot, model };
  }
  const source = providerInput(input);
  const metadata = source.metadata;
  const updated = {
    ...source,
    metadata: isRecord(metadata) && "model" in metadata ? { ...metadata, model: DEEPSEEK_MODEL } : metadata,
    providerBody: longContextBody(source.providerBody),
  };
  return { inputSnapshot: wrapped ? { ...snapshot, data: updated } : updated, model: DEEPSEEK_MODEL };
}

export async function retryRun(
  database: D1Database,
  actor: AiRunActor,
  ref: AiRunRef,
  retriedAt?: string,
): Promise<AiRunView> {
  const scope = await aiActorScope(database, actor);
  ref = scopedRef(ref, scope);
  const row = await rawRun(database, ref);
  if (!row) throw new AiRunRepositoryError("AI_RUN_NOT_FOUND", "AI 运行不存在。");
  if (!await canWrite(database, actor, ref, row)) {
    throw new AiRunRepositoryError("AI_RUN_ACCESS_DENIED", "无权重试该 AI 运行。");
  }
  if(row.surface==='feishu-meeting-actions')throw new AiRunRepositoryError('AI_RUN_INVALID','请在项目纪要中重新提取或确认行动项。');
  if(row.surface==='feishu-assistant')throw new AiRunRepositoryError('AI_RUN_INVALID','请重新发送问 FORGE 发起新的查询。');
  if(['project-deliverable-lens','project-stakeholder-strategy'].includes(String(row.surface)))throw new AiRunRepositoryError('AI_RUN_INVALID',row.surface==='project-stakeholder-strategy'?'请在干系人策略中处理这次运行。':'请在交付物核对中重试或人工确认。');
  const current = statusView(row, ref);
  if (!["canceled", "failed", "rejected"].includes(current.status)) {
    throw new AiRunRepositoryError("AI_RUN_CONFLICT", "当前状态不能重试。");
  }
  const snapshot = await readAiInput(database, { accountGroupId: scope.accountGroupId, store: ref.store, id: ref.id }, row.input_snapshot);
  const retry = retryInput(snapshot, current.model);
  if (ref.store === "generic") {
    return createQueuedRun(database, {
      accountGroup: scope,
      actorRole: actor.role,
      ...retry,
      now: retriedAt,
      projectId: String(row.project_id || ""),
      promptVersion: String(row.prompt_version || ""),
      retryOf: ref,
      schemaVersion: String(row.schema_version || ""),
      sourceId: String(row.source_id || ""),
      sourcePath: String(row.source_path || ""),
      store: "generic",
      surface: current.surface,
      username: actor.username,
    });
  }
  const latestVersion = await database.prepare(`SELECT MAX(version) AS version
    FROM recruitment_ai_analysis_runs WHERE account_group_id=? AND analysis_type=? AND subject_type=? AND subject_id=?`)
    .bind(scope.accountGroupId, String(row.analysis_type || ""), String(row.subject_type || ""), String(row.subject_id || ""))
    .first<{ version: number }>();
  return createQueuedRun(database, {
    accountGroup: scope,
    analysisType: String(row.analysis_type || ""),
    applicationId: String(row.application_id || ""),
    ...retry,
    now: retriedAt,
    promptVersion: String(row.prompt_version || ""),
    requisitionId: String(row.requisition_id || ""),
    retryOf: ref,
    schemaVersion: String(row.schema_version || ""),
    sourceId: String(row.subject_id || ""),
    sourcePath: "/recruitment",
    store: "recruitment",
    subjectId: String(row.subject_id || ""),
    subjectType: String(row.subject_type || ""),
    surface: "recruitment",
    username: actor.username,
    version: Math.max(Number(row.version || 0), Number(latestVersion?.version || 0)) + 1,
  });
}
