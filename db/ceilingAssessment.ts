import { requireAssessmentOwner } from './assessmentAccess';
import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import type { TenantScope } from './accountGroupTypes';
import { tenantMutationGuard } from './tenantScope';
import { runTenantTransaction } from './tenantTransactions';
import { prepareTenantUserSummaryInvalidation } from './userSummaryInvalidation';
import { completeCeilingDirectoryInvitation } from './talentMap/assessmentDirectory';
import { ASSESSMENT_SOURCE } from '../lib/operations/workItemPolicy';
import { assessPotentialTier } from '../lib/assessment/potentialTier';
import {
  assessCeilingTier,
  buildCrossDiagnosis,
  CEILING_ASSESSMENT_MODEL,
  createEmptyCeilingAnswers,
  mergeClientCeilingAnswers,
  parseCeilingAnswers,
  type CeilingAnswers,
  type CeilingOwnerExport,
  type CeilingOwnerSummary,
  type CeilingRecord,
  type CeilingReport,
  type CeilingSummary,
  type CrossDiagnosis,
} from '../lib/assessment/ceiling/contracts';
import {
  assessOpenAnswerGap,
  CEILING_OPEN_QUESTION_MAP,
  CEILING_OPEN_QUESTIONS,
  isOpenAnswerReady,
  type CeilingOpenQuestionSpec,
} from '../lib/assessment/ceiling/openQuestions';
import { CEILING_SCENARIO_MAP } from '../lib/assessment/ceiling/scenarios';
import { assessmentFailure } from '../lib/server/assessmentFailure';
import type {
  CeilingOpenFollowUpGenerator,
  CeilingReportModel,
  CeilingShockGenerator,
} from '../lib/server/ceilingModel';
import { DomainError, expectedHttpError } from '../lib/server/httpErrors';
import { logServerEvent } from '../lib/server/safeLogger';

type Row = {
  id: string;
  version: number;
  status: CeilingRecord['status'];
  instrument_version: string;
  answers_json: string;
  report_json: string;
  model: string;
  error: string;
  run_token: string;
  lease_until: string;
  provider_started: number;
  attempts: number;
  started_at: string;
  created_at: string;
  updated_at: string;
};

const TABLE = 'potential_ceiling_assessments';
const FULFILLMENT_TABLE = 'personal_potential_assessments';
const controllers = new Map<string, AbortController>();
const workKey = (scope: TenantScope, id: string) => `ceiling:${scope.accountGroupId}:${scope.actorUserId}:${id}`;
const invalid = (message: string) =>
  new DomainError({ code: 'ASSESSMENT_INPUT_INVALID', status: 400, publicMessage: message, reasonCode: 'ceiling_input_invalid' });

function identity(id: string, version?: number) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || (version !== undefined && (!Number.isSafeInteger(version) || version < 0))) {
    throw expectedHttpError('invalid_request');
  }
}

function parseReport(raw: string): CeilingReport | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CeilingReport;
  } catch {
    return null;
  }
}

/** 兼容全部历史与现行版本的工具一已完成报告，提取 profile 交由 assessPotentialTier 严格校验分档 */
function extractFulfillmentProfile(raw: string): unknown | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { profile?: unknown };
    return parsed && typeof parsed === 'object' && parsed.profile && typeof parsed.profile === 'object'
      ? parsed.profile
      : null;
  } catch {
    return null;
  }
}

function toRecord(row: Row): CeilingRecord {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    instrumentVersion: row.instrument_version,
    answers: parseCeilingAnswers(JSON.parse(row.answers_json), false),
    report: parseReport(row.report_json),
    model: row.model,
    error: row.error,
    startedAt: row.started_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function ownedRow(db: D1Database, scope: TenantScope, id: string): Promise<Row> {
  identity(id);
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const row = await db
    .prepare(`SELECT * FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=? AND (${guard.sql})`)
    .bind(scope.accountGroupId, scope.actorUserId, id, ...guard.bindings)
    .first<Row>();
  if (!row) throw expectedHttpError('resource_not_found');
  return row;
}

async function writeStmt(db: D1Database, scope: TenantScope, statement: D1PreparedStatement, required = true) {
  await runTenantTransaction(db, scope, [statement], { requiredChanges: required ? [0] : [] });
}

export async function getSelfCrossDiagnosis(db: D1Database, scope: TenantScope): Promise<CrossDiagnosis | null> {
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const [ceilingRow, fulfillRow] = await Promise.all([
    db
      .prepare(
        `SELECT report_json FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND status='completed' AND (${guard.sql}) ORDER BY updated_at DESC, id DESC LIMIT 1`,
      )
      .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings)
      .first<{ report_json: string }>(),
    db
      .prepare(
        `SELECT report_json FROM ${FULFILLMENT_TABLE} WHERE account_group_id=? AND user_id=? AND status='completed' AND (${guard.sql}) ORDER BY updated_at DESC, id DESC LIMIT 1`,
      )
      .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings)
      .first<{ report_json: string }>(),
  ]);
  if (!ceilingRow?.report_json || !fulfillRow?.report_json) return null;
  const ceilingReport = parseReport(ceilingRow.report_json);
  if (!ceilingReport) return null;
  const fulfillProfile = extractFulfillmentProfile(fulfillRow.report_json);
  if (!fulfillProfile) return null;
  const fTier = assessPotentialTier(fulfillProfile);
  const cTier = ceilingReport.tier ?? assessCeilingTier(ceilingReport.profile.dimensions);
  return buildCrossDiagnosis(cTier, fTier);
}

export async function getCeilingAssessment(db: D1Database, scope: TenantScope, id: string): Promise<CeilingRecord> {
  let row = await ownedRow(db, scope, id);
  if (row.status === 'analyzing' && row.lease_until < new Date().toISOString()) {
    await writeStmt(
      db,
      scope,
      db
        .prepare(
          `UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
           WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND lease_until<?`,
        )
        .bind(
          '本次分析已中断或超时，作答已保留，可以重试。',
          new Date().toISOString(),
          scope.accountGroupId,
          scope.actorUserId,
          id,
          row.run_token,
          new Date().toISOString(),
        ),
      false,
    );
    row = await ownedRow(db, scope, id);
  }
  return toRecord(row);
}

export async function ceilingAssessmentActivity(
  db: D1Database,
  scope: TenantScope,
): Promise<(CeilingSummary & { error: string }) | null> {
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const row = await db
    .prepare(
      `SELECT id FROM ${TABLE}
       WHERE account_group_id=? AND user_id=? AND started_at<>'' AND (${guard.sql})
       ORDER BY started_at DESC LIMIT 1`,
    )
    .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings)
    .first<{ id: string }>();
  if (!row) return null;
  const item = await getCeilingAssessment(db, scope, row.id);
  if (item.status !== 'analyzing' && Date.parse(item.updatedAt) < Date.now() - 86400000) return null;
  return {
    id: item.id,
    version: item.version,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    startedAt: item.startedAt,
    error: item.error,
  };
}

export async function listCeilingAssessments(
  db: D1Database,
  scope: TenantScope,
  offset = 0,
): Promise<{ items: CeilingSummary[]; total: number; activeId: string | null; crossDiagnosis: CrossDiagnosis | null }> {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw expectedHttpError('invalid_request');
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const clause = `account_group_id=? AND user_id=? AND (${guard.sql})`;
  const bindings = [scope.accountGroupId, scope.actorUserId, ...guard.bindings];
  const [rows, totalRow, activeRow, crossDiagnosis] = await Promise.all([
    db
      .prepare(`SELECT id,version,status,report_json,created_at,updated_at,started_at FROM ${TABLE} WHERE ${clause} ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET ?`)
      .bind(...bindings, offset)
      .all<Pick<Row, 'id' | 'version' | 'status' | 'report_json' | 'created_at' | 'updated_at' | 'started_at'>>(),
    db.prepare(`SELECT count(*) AS n FROM ${TABLE} WHERE ${clause}`).bind(...bindings).first<{ n: number }>(),
    db.prepare(`SELECT id FROM ${TABLE} WHERE ${clause} AND status<>'completed' LIMIT 1`).bind(...bindings).first<{ id: string }>(),
    getSelfCrossDiagnosis(db, scope),
  ]);
  const items: CeilingSummary[] = rows.results.map(r => {
    const rep = parseReport(r.report_json);
    return {
      id: r.id,
      version: r.version,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      startedAt: r.started_at,
      ...(rep ? { tierLabel: rep.tier.label, averageScore: rep.tier.averageScore } : {}),
    };
  });
  return { items, total: Number(totalRow?.n ?? 0), activeId: activeRow?.id ?? null, crossDiagnosis };
}

export async function createCeilingAssessment(db: D1Database, scope: TenantScope): Promise<CeilingRecord> {
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const existing = await db
    .prepare(`SELECT id FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND status<>'completed' AND (${guard.sql}) LIMIT 1`)
    .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings)
    .first<{ id: string }>();
  if (existing) return getCeilingAssessment(db, scope, existing.id);

  const id = crypto.randomUUID();
  const answers = createEmptyCeilingAnswers();
  const now = new Date().toISOString();
  try {
    await writeStmt(
      db,
      scope,
      db
        .prepare(`INSERT INTO ${TABLE}(account_group_id,user_id,id,instrument_version,answers_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`)
        .bind(scope.accountGroupId, scope.actorUserId, id, answers.instrumentVersion, JSON.stringify(answers), now, now),
    );
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint/.test(error.message)) {
      const active = await db
        .prepare(`SELECT id FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND status<>'completed' AND (${guard.sql}) LIMIT 1`)
        .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings)
        .first<{ id: string }>();
      if (active) return getCeilingAssessment(db, scope, active.id);
    }
    throw error;
  }
  return getCeilingAssessment(db, scope, id);
}

export async function saveCeilingAssessment(
  db: D1Database,
  scope: TenantScope,
  input: { id: string; expectedVersion: number; answers: unknown },
): Promise<CeilingRecord> {
  identity(input.id, input.expectedVersion);
  const row = await ownedRow(db, scope, input.id);
  if (row.version !== input.expectedVersion || !['draft', 'failed'].includes(row.status)) {
    throw expectedHttpError('state_conflict');
  }
  const existing = parseCeilingAnswers(JSON.parse(row.answers_json), false);
  let incoming: CeilingAnswers;
  try {
    incoming = parseCeilingAnswers(input.answers, false);
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : '测评作答无效。');
  }
  let merged: CeilingAnswers;
  try {
    merged = mergeClientCeilingAnswers(existing, incoming);
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : '测评作答无法保存。');
  }
  const now = new Date().toISOString();
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`,
      )
      .bind(JSON.stringify(merged), now, scope.accountGroupId, scope.actorUserId, input.id, input.expectedVersion),
  );
  return getCeilingAssessment(db, scope, input.id);
}

/** 锁定微场景 Step 1 答案，并触发动态（或标准兜底）Step 2 前提反转追问 */
export async function lockScenarioAndGenerateShock(
  db: D1Database,
  scope: TenantScope,
  input: { id: string; expectedVersion: number; scenarioId: string; step1Answer: string },
  signal: AbortSignal,
  generator: CeilingShockGenerator,
): Promise<CeilingRecord> {
  identity(input.id, input.expectedVersion);
  const row = await ownedRow(db, scope, input.id);
  if (row.version !== input.expectedVersion || !['draft', 'failed'].includes(row.status)) {
    throw expectedHttpError('state_conflict');
  }
  const existing = parseCeilingAnswers(JSON.parse(row.answers_json), false);
  if (!existing.scenarioIds.includes(input.scenarioId)) throw invalid('当前测评不包含该微场景。');
  const spec = CEILING_SCENARIO_MAP.get(input.scenarioId)!;
  const prevScenario = existing.scenarios[input.scenarioId];
  if (prevScenario?.step1LockedAt) return toRecord(row);

  const step1Answer = typeof input.step1Answer === 'string' ? input.step1Answer.trim() : '';
  if (step1Answer.length < 30) throw invalid('请先写清第一步推演思路（至少 30 字），再锁定进入前提反转。');
  if (step1Answer.length > 3000) throw invalid('第一步推演请控制在 3000 字以内。');

  let shock: { prompt: string; source: 'ai' | 'fallback' };
  try {
    shock = await generator(spec, step1Answer, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    shock = { prompt: spec.fallbackStep2Prompt, source: 'fallback' };
  }
  const now = new Date().toISOString();
  const next: CeilingAnswers = {
    ...existing,
    scenarios: {
      ...existing.scenarios,
      [input.scenarioId]: {
        scenarioId: input.scenarioId,
        step1Answer,
        step1LockedAt: now,
        step2Prompt: shock.prompt,
        step2Source: shock.source,
        step2Answer: prevScenario?.step2Answer ?? '',
      },
    },
  };
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`,
      )
      .bind(JSON.stringify(next), now, scope.accountGroupId, scope.actorUserId, input.id, input.expectedVersion),
  );
  return getCeilingAssessment(db, scope, input.id);
}

/** 解锁已锁定的微场景 Step 1，保留原初判文本以便修改，同时重置本场景前提反转题与 Step 2 作答 */
export async function unlockCeilingScenario(
  db: D1Database,
  scope: TenantScope,
  input: { id: string; expectedVersion: number; scenarioId: string },
): Promise<CeilingRecord> {
  identity(input.id, input.expectedVersion);
  const row = await ownedRow(db, scope, input.id);
  if (row.version !== input.expectedVersion || !['draft', 'failed'].includes(row.status)) {
    throw expectedHttpError('state_conflict');
  }
  const existing = parseCeilingAnswers(JSON.parse(row.answers_json), false);
  if (!existing.scenarioIds.includes(input.scenarioId)) throw invalid('当前测评不包含该微场景。');
  const prevScenario = existing.scenarios[input.scenarioId];
  if (!prevScenario?.step1LockedAt) return toRecord(row);

  const now = new Date().toISOString();
  const next: CeilingAnswers = {
    ...existing,
    scenarios: {
      ...existing.scenarios,
      [input.scenarioId]: {
        scenarioId: input.scenarioId,
        step1Answer: prevScenario.step1Answer,
        step2Answer: '',
      },
    },
  };
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`,
      )
      .bind(JSON.stringify(next), now, scope.accountGroupId, scope.actorUserId, input.id, input.expectedVersion),
  );
  return getCeilingAssessment(db, scope, input.id);
}

/** 为单道开放题生成最多 1 轮 AI 轻追问（手动触发，兼容已有调用） */
export async function addCeilingOpenFollowUp(
  db: D1Database,
  scope: TenantScope,
  input: { id: string; expectedVersion: number; questionId: string; answer: string },
  signal: AbortSignal,
  generator: CeilingOpenFollowUpGenerator,
): Promise<CeilingRecord> {
  identity(input.id, input.expectedVersion);
  const row = await ownedRow(db, scope, input.id);
  if (row.version !== input.expectedVersion || !['draft', 'failed'].includes(row.status)) {
    throw expectedHttpError('state_conflict');
  }
  const spec = CEILING_OPEN_QUESTION_MAP.get(input.questionId as CeilingOpenQuestionSpec['id']);
  if (!spec) throw invalid('开放题编号无效。');
  const existing = parseCeilingAnswers(JSON.parse(row.answers_json), false);
  const prev = existing.openAnswers[spec.id];
  if (prev?.followUpPrompt) return toRecord(row);

  const answer = typeof input.answer === 'string' ? input.answer.trim() : '';
  if (answer.length < 30) throw invalid('请先写清至少 30 字的真实回答，再生成补充追问。');
  if (answer.length > 4000) throw invalid('开放题作答请控制在 4000 字以内。');

  const gap = assessOpenAnswerGap(spec, { answer, subAnswers: prev?.subAnswers });
  const followUpPrompt = await generator(spec, answer, signal, gap.missingHints);
  const now = new Date().toISOString();
  const next: CeilingAnswers = {
    ...existing,
    openAnswers: {
      ...existing.openAnswers,
      [spec.id]: {
        answer,
        ...(prev?.subAnswers ? { subAnswers: prev.subAnswers } : {}),
        followUpPrompt,
        followUpSource: 'ai',
        followUpAnswer: prev?.followUpAnswer ?? '',
        followUpChecked: true,
      },
    },
  };
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`,
      )
      .bind(JSON.stringify(next), now, scope.accountGroupId, scope.actorUserId, input.id, input.expectedVersion),
  );
  return getCeilingAssessment(db, scope, input.id);
}

/** 条件自动触发开放题追问：批量检测尚未核验的已完成开放题，仅对存在证据缺口的题目并行生成 1 句追问（超时自动降级兜底，绝不阻塞提交） */
export async function checkCeilingOpenFollowUps(
  db: D1Database,
  scope: TenantScope,
  input: { id: string; expectedVersion: number },
  signal: AbortSignal,
  generator: CeilingOpenFollowUpGenerator,
): Promise<{ item: CeilingRecord; triggeredIds: CeilingOpenQuestionSpec['id'][] }> {
  identity(input.id, input.expectedVersion);
  const row = await ownedRow(db, scope, input.id);
  if (row.version !== input.expectedVersion || !['draft', 'failed'].includes(row.status)) {
    throw expectedHttpError('state_conflict');
  }
  const existing = parseCeilingAnswers(JSON.parse(row.answers_json), false);
  const candidates = CEILING_OPEN_QUESTIONS.filter(spec => {
    const st = existing.openAnswers[spec.id];
    return !st?.followUpPrompt && !st?.followUpChecked && isOpenAnswerReady(spec, st);
  });

  if (candidates.length === 0) {
    return { item: toRecord(row), triggeredIds: [] };
  }

  const nextOpenAnswers = { ...existing.openAnswers };
  const triggeredIds: CeilingOpenQuestionSpec['id'][] = [];

  const results = await Promise.all(
    candidates.map(async spec => {
      const prev = existing.openAnswers[spec.id];
      const gap = assessOpenAnswerGap(spec, prev);
      if (!gap.needsFollowUp) {
        return { spec, prev, triggered: false as const };
      }
      const timeout = AbortSignal.timeout(15_000);
      const combined = AbortSignal.any([signal, timeout]);
      try {
        const prompt = await generator(spec, prev.answer, combined, gap.missingHints);
        return { spec, prev, triggered: true as const, prompt, source: 'ai' as const };
      } catch (error) {
        if (signal.aborted) throw error;
        return { spec, prev, triggered: true as const, prompt: spec.fallbackFollowUpPrompt, source: 'fallback' as const };
      }
    }),
  );

  for (const res of results) {
    if (res.triggered) {
      triggeredIds.push(res.spec.id);
      nextOpenAnswers[res.spec.id] = {
        ...res.prev,
        followUpPrompt: res.prompt,
        followUpSource: res.source,
        followUpAnswer: res.prev.followUpAnswer ?? '',
        followUpChecked: true,
      };
    } else {
      nextOpenAnswers[res.spec.id] = {
        ...res.prev,
        followUpChecked: true,
      };
    }
  }

  const now = new Date().toISOString();
  const next: CeilingAnswers = {
    ...existing,
    openAnswers: nextOpenAnswers,
  };
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET answers_json=?,version=version+1,status='draft',error='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`,
      )
      .bind(JSON.stringify(next), now, scope.accountGroupId, scope.actorUserId, input.id, input.expectedVersion),
  );
  return { item: await getCeilingAssessment(db, scope, input.id), triggeredIds };
}

export type CeilingJob = { item: CeilingRecord; token: string };

export async function startCeilingAssessment(
  db: D1Database,
  scope: TenantScope,
  id: string,
  expectedVersion: number,
): Promise<CeilingJob> {
  identity(id, expectedVersion);
  const row = await ownedRow(db, scope, id);
  if (row.status === 'analyzing') return { item: await getCeilingAssessment(db, scope, id), token: row.run_token };
  if (row.version !== expectedVersion || !['draft', 'failed'].includes(row.status)) {
    throw expectedHttpError('state_conflict');
  }
  try {
    parseCeilingAnswers(JSON.parse(row.answers_json), true);
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : '请先完成全部必答题后再提交。');
  }
  if (row.attempts >= 10) throw invalid('该测评已尝试分析 10 次，请保留作答并联系管理员检查 AI 服务。');

  const token = crypto.randomUUID();
  const now = new Date().toISOString();
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET status='analyzing',version=version+1,run_token=?,lease_until=?,provider_started=0,attempts=attempts+1,error='',model=?,started_at=?,updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status IN('draft','failed')`,
      )
      .bind(
        token,
        new Date(Date.now() + 1_200_000).toISOString(),
        CEILING_ASSESSMENT_MODEL,
        now,
        now,
        scope.accountGroupId,
        scope.actorUserId,
        id,
        expectedVersion,
      ),
  );
  return { item: await getCeilingAssessment(db, scope, id), token };
}

export async function executeCeilingAssessment(
  db: D1Database,
  scope: TenantScope,
  job: CeilingJob,
  model: CeilingReportModel,
): Promise<void> {
  const id = job.item.id;
  const key = workKey(scope, id);
  const controller = new AbortController();
  let claimed = false;
  let stage: 'generation' | 'storage' = 'generation';
  try {
    const row = await ownedRow(db, scope, id);
    if (row.status !== 'analyzing' || row.run_token !== job.token || row.provider_started || row.lease_until < new Date().toISOString()) {
      return;
    }
    const claim = await runTenantTransaction(
      db,
      scope,
      [
        db
          .prepare(
            `UPDATE ${TABLE} SET provider_started=1 WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND provider_started=0`,
          )
          .bind(scope.accountGroupId, scope.actorUserId, id, job.token),
      ],
      { requiredChanges: [0] },
    );
    if (!claim.length) return;
    claimed = true;
    controllers.set(key, controller);

    const answers = parseCeilingAnswers(JSON.parse(row.answers_json), true);
    const report = await model(answers, controller.signal);
    stage = 'storage';
    const now = new Date().toISOString();
    await runTenantTransaction(db, scope, [
      db
        .prepare(
          `UPDATE ${TABLE} SET status='completed',report_json=?,version=version+1,run_token='',lease_until='',updated_at=?
           WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND lease_until>?`,
        )
        .bind(JSON.stringify(report), now, scope.accountGroupId, scope.actorUserId, id, job.token, now),
      db
        .prepare(
          `UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1
           WHERE changes()=1 AND account_group_id=? AND source_type=? AND source_id=? AND lower(assigned_to)=lower(?)
             AND deleted_at='' AND status='pending' AND created_at<=?
             AND (json_extract(metadata,'$.assessmentScope')='ceiling'
               OR (json_extract(metadata,'$.assessmentScope')='both' AND EXISTS(
                 SELECT 1 FROM personal_potential_assessments f
                 WHERE f.account_group_id=forge_action_items.account_group_id AND f.user_id=? AND f.status='completed' AND f.updated_at>=forge_action_items.created_at
               )))`,
        )
        .bind(now, scope.accountGroupId, ASSESSMENT_SOURCE, scope.actorUserId, scope.actorUsername, row.started_at, scope.actorUserId),
      completeCeilingDirectoryInvitation(db, scope, row, now),
      prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [scope.actorUsername] }),
    ]);
  } catch (error) {
    if (!claimed) return;
    const failure = assessmentFailure(error, stage);
    logServerEvent('error', {
      event: 'ceiling_assessment.report.failed',
      requestId: job.token,
      route: '/api/ceiling-assessment',
      outcome: 'failed',
      reasonCode: failure.reasonCode,
    });
    try {
      await writeStmt(
        db,
        scope,
        db
          .prepare(
            `UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
             WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=?`,
          )
          .bind(failure.message, new Date().toISOString(), scope.accountGroupId, scope.actorUserId, id, job.token),
        false,
      );
    } catch {
      /* Account revocation stops background writes cleanly */
    }
  } finally {
    if (controllers.get(key) === controller) controllers.delete(key);
  }
}

export async function cancelCeilingAssessment(
  db: D1Database,
  scope: TenantScope,
  id: string,
  expectedVersion: number,
): Promise<CeilingRecord> {
  identity(id, expectedVersion);
  const row = await ownedRow(db, scope, id);
  if (row.status === 'draft' && row.version === expectedVersion + 1) return toRecord(row);
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET status='draft',version=version+1,run_token='',lease_until='',error='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status='analyzing'`,
      )
      .bind(new Date().toISOString(), scope.accountGroupId, scope.actorUserId, id, expectedVersion),
  );
  controllers.get(workKey(scope, id))?.abort();
  return getCeilingAssessment(db, scope, id);
}

export async function deleteCeilingAssessment(
  db: D1Database,
  scope: TenantScope,
  id: string,
  expectedVersion: number,
): Promise<void> {
  identity(id, expectedVersion);
  await ownedRow(db, scope, id);
  await writeStmt(
    db,
    scope,
    db
      .prepare(`DELETE FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status<>'analyzing'`)
      .bind(scope.accountGroupId, scope.actorUserId, id, expectedVersion),
  );
}

// ==================== Owner 治理与双测交叉诊断 ====================

async function requireOwnerScope(db: D1Database, scope: TenantScope) {
  const guard = await requireAssessmentOwner(db, scope);
  return {
    sql: `FROM ${TABLE} a JOIN forge_users u ON u.id=a.user_id
          WHERE a.account_group_id=? AND a.status='completed' AND (${guard.sql})`,
    bindings: [scope.accountGroupId, ...guard.bindings] as unknown[],
    guard,
  };
}

export async function listCeilingSummariesForOwner(
  db: D1Database,
  scope: TenantScope,
  offset: number,
  q: string,
): Promise<{ items: CeilingOwnerSummary[]; total: number }> {
  const { sql, bindings } = await requireOwnerScope(db, scope);
  const source = q ? `${sql} AND (instr(lower(u.display_name),lower(?))>0 OR instr(lower(u.username),lower(?))>0)` : sql;
  const queryBindings = q ? [...bindings, q, q] : bindings;
  const [page, count] = await db.batch([
    db
      .prepare(`SELECT a.id,a.user_id,u.username,u.display_name,a.updated_at,a.report_json ${source} ORDER BY a.updated_at DESC,a.id DESC LIMIT 20 OFFSET ?`)
      .bind(...queryBindings, offset),
    db.prepare(`SELECT count(*) AS total ${source}`).bind(...queryBindings),
  ]);
  const rows = (page.results ?? []) as Array<{
    id: string;
    user_id: string;
    username: string;
    display_name: string;
    updated_at: string;
    report_json: string;
  }>;
  const items: CeilingOwnerSummary[] = rows.map(r => {
    const rep = parseReport(r.report_json);
    return {
      id: r.id,
      userId: r.user_id,
      username: r.username,
      displayName: r.display_name,
      completedAt: r.updated_at,
      tierLabel: rep?.tier.label ?? '信息不足',
      averageScore: rep?.tier.averageScore ?? null,
    };
  });
  const total = Number(((count.results?.[0] as { total?: number } | undefined)?.total) ?? 0);
  return { items, total };
}

export async function getCeilingResultForOwner(
  db: D1Database,
  scope: TenantScope,
  id: string,
): Promise<{ item: CeilingOwnerExport; crossDiagnosis: CrossDiagnosis | null }> {
  identity(id);
  const { sql, bindings, guard } = await requireOwnerScope(db, scope);
  const row = await db
    .prepare(`SELECT a.id,a.user_id,u.username,u.display_name,a.updated_at,a.answers_json,a.report_json ${sql} AND a.id=?`)
    .bind(...bindings, id)
    .first<{
      id: string;
      user_id: string;
      username: string;
      display_name: string;
      updated_at: string;
      answers_json: string;
      report_json: string;
    }>();
  if (!row) throw expectedHttpError('resource_not_found');
  const report = parseReport(row.report_json);
  if (!report) throw expectedHttpError('resource_not_found');
  const answers = parseCeilingAnswers(JSON.parse(row.answers_json), false);

  let crossDiagnosis: CrossDiagnosis | null = null;
  const fulfillRow = await db
    .prepare(
      `SELECT report_json FROM ${FULFILLMENT_TABLE} WHERE account_group_id=? AND user_id=? AND status='completed' AND (${guard.sql}) ORDER BY updated_at DESC, id DESC LIMIT 1`,
    )
    .bind(scope.accountGroupId, row.user_id, ...guard.bindings)
    .first<{ report_json: string }>();
  if (fulfillRow?.report_json) {
    const fulfillProfile = extractFulfillmentProfile(fulfillRow.report_json);
    if (fulfillProfile) {
      crossDiagnosis = buildCrossDiagnosis(report.tier, assessPotentialTier(fulfillProfile));
    }
  }

  return {
    item: {
      id: row.id,
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      completedAt: row.updated_at,
      tierLabel: report.tier.label,
      averageScore: report.tier.averageScore,
      answers,
      report,
    },
    crossDiagnosis,
  };
}

export async function deleteCeilingForOwner(
  db: D1Database,
  scope: TenantScope,
  id: string,
  completedAt: string,
): Promise<void> {
  identity(id);
  await requireOwnerScope(db, scope);
  const guard = tenantMutationGuard(scope);
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `DELETE FROM ${TABLE} WHERE account_group_id=? AND id=? AND status='completed' AND updated_at=? AND (${guard.sql})`,
      )
      .bind(scope.accountGroupId, id, completedAt, ...guard.bindings),
  );
}

export type TeamCrossDiagnosisRow = {
  userId: string;
  username: string;
  displayName: string;
  ceilingId: string;
  ceilingCompletedAt: string;
  fulfillmentId: string;
  fulfillmentCompletedAt: string;
  combinedId: string | null;
  combinedStatus: 'completed' | 'analyzing' | 'none';
  diagnosis: CrossDiagnosis;
};

/** Owner 团队双测交叉雷达：仅列出同时完成工具一与工具二的成员，岗位压制/错配预警自动置顶 */
export async function listCrossDiagnosisForOwner(
  db: D1Database,
  scope: TenantScope,
): Promise<TeamCrossDiagnosisRow[]> {
  const { guard } = await requireOwnerScope(db, scope);
  const [ceilingRes, fulfillRes, combinedRes] = await Promise.all([
    db
      .prepare(
        `SELECT a.id,a.user_id,a.updated_at,a.report_json,u.username,u.display_name
         FROM ${TABLE} a JOIN forge_users u ON u.id=a.user_id
         WHERE a.account_group_id=? AND a.status='completed' AND (${guard.sql})
         ORDER BY a.updated_at DESC, a.id DESC`,
      )
      .bind(scope.accountGroupId, ...guard.bindings)
      .all<{ id: string; user_id: string; updated_at: string; report_json: string; username: string; display_name: string }>(),
    db
      .prepare(
        `SELECT a.id,a.user_id,a.updated_at,a.report_json
         FROM ${FULFILLMENT_TABLE} a
         WHERE a.account_group_id=? AND a.status='completed' AND (${guard.sql})
         ORDER BY a.updated_at DESC, a.id DESC`,
      )
      .bind(scope.accountGroupId, ...guard.bindings)
      .all<{ id: string; user_id: string; updated_at: string; report_json: string }>(),
    db
      .prepare(
        `SELECT a.id,a.user_id,a.status,a.updated_at
         FROM potential_combined_assessments a
         WHERE a.account_group_id=? AND a.status IN ('completed','analyzing') AND (${guard.sql})
         ORDER BY a.updated_at DESC, a.id DESC`,
      )
      .bind(scope.accountGroupId, ...guard.bindings)
      .all<{ id: string; user_id: string; status: 'completed' | 'analyzing'; updated_at: string }>(),
  ]);

  const latestFulfill = new Map<string, { id: string; updated_at: string; report_json: string }>();
  for (const row of fulfillRes.results) {
    if (!latestFulfill.has(row.user_id)) latestFulfill.set(row.user_id, row);
  }
  const latestCombined = new Map<string, { id: string; status: 'completed' | 'analyzing' }>();
  for (const row of combinedRes.results) {
    if (!latestCombined.has(row.user_id)) latestCombined.set(row.user_id, { id: row.id, status: row.status });
  }

  const seenUser = new Set<string>();
  const rows: TeamCrossDiagnosisRow[] = [];
  for (const cRow of ceilingRes.results) {
    if (seenUser.has(cRow.user_id)) continue;
    const fRow = latestFulfill.get(cRow.user_id);
    if (!fRow) continue;
    const cRep = parseReport(cRow.report_json);
    if (!cRep) continue;
    const fulfillProfile = extractFulfillmentProfile(fRow.report_json);
    if (!fulfillProfile) continue;
    seenUser.add(cRow.user_id);
    const diagnosis = buildCrossDiagnosis(cRep.tier, assessPotentialTier(fulfillProfile));
    const cb = latestCombined.get(cRow.user_id);
    rows.push({
      userId: cRow.user_id,
      username: cRow.username,
      displayName: cRow.display_name,
      ceilingId: cRow.id,
      ceilingCompletedAt: cRow.updated_at,
      fulfillmentId: fRow.id,
      fulfillmentCompletedAt: fRow.updated_at,
      combinedId: cb?.id ?? null,
      combinedStatus: cb?.status ?? 'none',
      diagnosis,
    });
  }

  rows.sort((a, b) => {
    if (a.diagnosis.isMisfitAlert !== b.diagnosis.isMisfitAlert) return a.diagnosis.isMisfitAlert ? -1 : 1;
    return b.ceilingCompletedAt.localeCompare(a.ceilingCompletedAt);
  });
  return rows;
}
