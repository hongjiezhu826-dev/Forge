import { requireAssessmentOwner } from './assessmentAccess';
import { revalidateTenantScope } from '../app/auth/accountGroupContext';
import type { TenantScope } from './accountGroupTypes';
import { tenantMutationGuard } from './tenantScope';
import { runTenantTransaction } from './tenantTransactions';
import { parseAnswers, type AssessmentAnswers, type AssessmentReport } from '../lib/assessment/contracts';
import { assessPotentialTier } from '../lib/assessment/potentialTier';
import {
  assessCeilingTier,
  buildCrossDiagnosis,
  parseCeilingAnswers,
  type CeilingReport,
  type CrossDiagnosis,
} from '../lib/assessment/ceiling/contracts';
import {
  buildCombinedSourceSnapshot,
  COMBINED_ASSESSMENT_MODEL,
  type CombinedAssessmentRecord,
  type CombinedAssessmentReport,
  type CombinedAssessmentSummary,
  type CombinedEligibility,
  type CombinedOwnerExport,
  type CombinedOwnerSummary,
} from '../lib/assessment/combined/contracts';
import { assessmentFailure } from '../lib/server/assessmentFailure';
import { buildCombinedScoringPayload } from '../lib/server/combinedPrompts';
import type { CombinedReportModel } from '../lib/server/combinedModel';
import { DomainError, expectedHttpError } from '../lib/server/httpErrors';
import { logServerEvent } from '../lib/server/safeLogger';

type Row = {
  id: string;
  user_id: string;
  fulfillment_assessment_id: string;
  ceiling_assessment_id: string;
  version: number;
  status: CombinedAssessmentRecord['status'];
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

const TABLE = 'potential_combined_assessments';
const FULFILLMENT_TABLE = 'personal_potential_assessments';
const CEILING_TABLE = 'potential_ceiling_assessments';
const controllers = new Map<string, AbortController>();
const workKey = (groupId: string, userId: string, id: string) => `combined:${groupId}:${userId}:${id}`;
const invalid = (message: string) =>
  new DomainError({ code: 'ASSESSMENT_INPUT_INVALID', status: 400, publicMessage: message, reasonCode: 'combined_input_invalid' });

function identity(id: string, version?: number) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || (version !== undefined && (!Number.isSafeInteger(version) || version < 0))) {
    throw expectedHttpError('invalid_request');
  }
}

function parseCombinedReport(raw: string): CombinedAssessmentReport | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CombinedAssessmentReport;
  } catch {
    return null;
  }
}

function parseFulfillmentReport(raw: string): AssessmentReport | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AssessmentReport;
    return parsed && typeof parsed === 'object' && parsed.profile ? parsed : null;
  } catch {
    return null;
  }
}

function parseCeilingReport(raw: string): CeilingReport | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CeilingReport;
    return parsed && typeof parsed === 'object' && parsed.profile ? parsed : null;
  } catch {
    return null;
  }
}

function toRecord(row: Row): CombinedAssessmentRecord {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    fulfillmentAssessmentId: row.fulfillment_assessment_id,
    ceilingAssessmentId: row.ceiling_assessment_id,
    report: parseCombinedReport(row.report_json),
    model: row.model,
    error: row.error,
    startedAt: row.started_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function writeStmt(db: D1Database, scope: TenantScope, statement: D1PreparedStatement, required = true) {
  await runTenantTransaction(db, scope, [statement], { requiredChanges: required ? [0] : [] });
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

async function loadLatestPairForUser(
  db: D1Database,
  scope: TenantScope,
  targetUserId: string,
  fulfillmentId?: string,
  ceilingId?: string,
) {
  const guard = tenantMutationGuard(scope);
  const [fRow, cRow] = await Promise.all([
    fulfillmentId
      ? db
          .prepare(
            `SELECT id,answers_json,report_json,updated_at FROM ${FULFILLMENT_TABLE}
             WHERE account_group_id=? AND user_id=? AND id=? AND status='completed' AND (${guard.sql})`,
          )
          .bind(scope.accountGroupId, targetUserId, fulfillmentId, ...guard.bindings)
          .first<{ id: string; answers_json: string; report_json: string; updated_at: string }>()
      : db
          .prepare(
            `SELECT id,answers_json,report_json,updated_at FROM ${FULFILLMENT_TABLE}
             WHERE account_group_id=? AND user_id=? AND status='completed' AND (${guard.sql})
             ORDER BY updated_at DESC, id DESC LIMIT 1`,
          )
          .bind(scope.accountGroupId, targetUserId, ...guard.bindings)
          .first<{ id: string; answers_json: string; report_json: string; updated_at: string }>(),
    ceilingId
      ? db
          .prepare(
            `SELECT id,answers_json,report_json,updated_at FROM ${CEILING_TABLE}
             WHERE account_group_id=? AND user_id=? AND id=? AND status='completed' AND (${guard.sql})`,
          )
          .bind(scope.accountGroupId, targetUserId, ceilingId, ...guard.bindings)
          .first<{ id: string; answers_json: string; report_json: string; updated_at: string }>()
      : db
          .prepare(
            `SELECT id,answers_json,report_json,updated_at FROM ${CEILING_TABLE}
             WHERE account_group_id=? AND user_id=? AND status='completed' AND (${guard.sql})
             ORDER BY updated_at DESC, id DESC LIMIT 1`,
          )
          .bind(scope.accountGroupId, targetUserId, ...guard.bindings)
          .first<{ id: string; answers_json: string; report_json: string; updated_at: string }>(),
  ]);
  return { fRow, cRow };
}

export async function getCombinedEligibility(db: D1Database, scope: TenantScope): Promise<CombinedEligibility> {
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const [{ fRow, cRow }, latestCombined] = await Promise.all([
    loadLatestPairForUser(db, scope, scope.actorUserId),
    db
      .prepare(
        `SELECT fulfillment_assessment_id,ceiling_assessment_id FROM ${TABLE}
         WHERE account_group_id=? AND user_id=? AND status='completed' AND (${guard.sql})
         ORDER BY created_at DESC, id DESC LIMIT 1`,
      )
      .bind(scope.accountGroupId, scope.actorUserId, ...guard.bindings)
      .first<{ fulfillment_assessment_id: string; ceiling_assessment_id: string }>(),
  ]);

  const fRep = fRow ? parseFulfillmentReport(fRow.report_json) : null;
  const cRep = cRow ? parseCeilingReport(cRow.report_json) : null;
  let crossDiagnosis: CrossDiagnosis | null = null;
  if (fRep?.profile && cRep) {
    const fTier = assessPotentialTier(fRep.profile);
    const cTier = cRep.tier ?? assessCeilingTier(cRep.profile.dimensions);
    crossDiagnosis = buildCrossDiagnosis(cTier, fTier);
  }
  const eligible = Boolean(fRow && cRow && fRep?.profile && cRep);
  const latestCombinedMatchesCurrentPair = Boolean(
    eligible &&
      latestCombined &&
      latestCombined.fulfillment_assessment_id === fRow!.id &&
      latestCombined.ceiling_assessment_id === cRow!.id,
  );
  return {
    eligible,
    latestFulfillmentId: fRow?.id ?? null,
    latestFulfillmentAt: fRow?.updated_at ?? null,
    latestCeilingId: cRow?.id ?? null,
    latestCeilingAt: cRow?.updated_at ?? null,
    crossDiagnosis,
    latestCombinedMatchesCurrentPair,
  };
}

export async function combinedAssessmentActivity(
  db: D1Database,
  scope: TenantScope,
): Promise<{
  id: string;
  version: number;
  status: CombinedAssessmentRecord['status'];
  createdAt: string;
  updatedAt: string;
  startedAt: string;
  error: string;
} | null> {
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
  const item = await getCombinedAssessment(db, scope, row.id);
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

export async function listCombinedAssessments(
  db: D1Database,
  scope: TenantScope,
  offset = 0,
): Promise<{
  items: CombinedAssessmentSummary[];
  total: number;
  activeId: string | null;
  eligibility: CombinedEligibility;
}> {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw expectedHttpError('invalid_request');
  await revalidateTenantScope(db, scope);
  const guard = tenantMutationGuard(scope);
  const clause = `account_group_id=? AND user_id=? AND (${guard.sql})`;
  const bindings = [scope.accountGroupId, scope.actorUserId, ...guard.bindings];

  // Recover any stale analyzing job silently
  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
       WHERE ${clause} AND status='analyzing' AND lease_until<?`,
    )
    .bind('综合报告生成已中断或超时，两份独立报告不受影响，可重新生成。', now, ...bindings, now)
    .run();

  const [rows, totalRow, activeRow, eligibility] = await Promise.all([
    db
      .prepare(
        `SELECT id,version,status,fulfillment_assessment_id,ceiling_assessment_id,report_json,created_at,updated_at,started_at
         FROM ${TABLE} WHERE ${clause} ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET ?`,
      )
      .bind(...bindings, offset)
      .all<
        Pick<
          Row,
          | 'id'
          | 'version'
          | 'status'
          | 'fulfillment_assessment_id'
          | 'ceiling_assessment_id'
          | 'report_json'
          | 'created_at'
          | 'updated_at'
          | 'started_at'
        >
      >(),
    db.prepare(`SELECT count(*) AS n FROM ${TABLE} WHERE ${clause}`).bind(...bindings).first<{ n: number }>(),
    db.prepare(`SELECT id FROM ${TABLE} WHERE ${clause} AND status='analyzing' LIMIT 1`).bind(...bindings).first<{ id: string }>(),
    getCombinedEligibility(db, scope),
  ]);

  const items: CombinedAssessmentSummary[] = rows.results.map(r => {
    const rep = parseCombinedReport(r.report_json);
    return {
      id: r.id,
      version: r.version,
      status: r.status,
      fulfillmentAssessmentId: r.fulfillment_assessment_id,
      ceilingAssessmentId: r.ceiling_assessment_id,
      ...(rep
        ? {
            quadrantTitle: rep.snapshot.crossDiagnosis.title,
            isMisfitAlert: rep.snapshot.crossDiagnosis.isMisfitAlert,
            ceilingAverage: rep.snapshot.crossDiagnosis.ceilingAverage,
            fulfillmentAverage: rep.snapshot.crossDiagnosis.fulfillmentAverage,
          }
        : {}),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      startedAt: r.started_at,
    };
  });

  return { items, total: Number(totalRow?.n ?? 0), activeId: activeRow?.id ?? null, eligibility };
}

export async function getCombinedAssessment(
  db: D1Database,
  scope: TenantScope,
  id: string,
): Promise<CombinedAssessmentRecord> {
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
          '综合报告生成已中断或超时，两份独立报告不受影响，可以重试。',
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

export type CombinedJob = {
  item: CombinedAssessmentRecord;
  targetUserId: string;
  token: string;
};

async function createJobForUser(
  db: D1Database,
  scope: TenantScope,
  targetUserId: string,
  fulfillmentId?: string,
  ceilingId?: string,
): Promise<CombinedJob> {
  const guard = tenantMutationGuard(scope);
  // Check if an active analyzing job already exists for this user
  const existing = await db
    .prepare(
      `SELECT * FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND status='analyzing' AND (${guard.sql}) LIMIT 1`,
    )
    .bind(scope.accountGroupId, targetUserId, ...guard.bindings)
    .first<Row>();
  if (existing && existing.lease_until >= new Date().toISOString()) {
    return { item: toRecord(existing), targetUserId, token: existing.run_token };
  }
  if (existing) {
    await writeStmt(
      db,
      scope,
      db
        .prepare(
          `UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
           WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing'`,
        )
        .bind('上一次综合报告生成已超时，正在重新生成。', new Date().toISOString(), scope.accountGroupId, targetUserId, existing.id),
      false,
    );
  }

  const { fRow, cRow } = await loadLatestPairForUser(db, scope, targetUserId, fulfillmentId, ceilingId);
  if (!fRow || !cRow) {
    throw invalid('需要同时完成「潜能发挥度测评」和「潜能上限与方向测评」后，才能生成双测综合报告。');
  }
  const fRep = parseFulfillmentReport(fRow.report_json);
  const cRep = parseCeilingReport(cRow.report_json);
  if (!fRep?.profile || !cRep) {
    throw invalid('部分独立报告缺少结构化评分，暂无法合并生成综合报告。');
  }

  const id = crypto.randomUUID();
  const token = crypto.randomUUID();
  const now = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + 1200000).toISOString();

  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `INSERT INTO ${TABLE}(
           account_group_id,user_id,id,fulfillment_assessment_id,ceiling_assessment_id,
           status,model,run_token,lease_until,provider_started,attempts,started_at,created_at,updated_at
         ) VALUES(?,?,?,?,?,'analyzing',?,?,?,0,1,?,?,?)`,
      )
      .bind(
        scope.accountGroupId,
        targetUserId,
        id,
        fRow.id,
        cRow.id,
        COMBINED_ASSESSMENT_MODEL,
        token,
        leaseUntil,
        now,
        now,
        now,
      ),
  );

  const created = await db
    .prepare(`SELECT * FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=?`)
    .bind(scope.accountGroupId, targetUserId, id)
    .first<Row>();
  if (!created) throw expectedHttpError('resource_not_found');
  return { item: toRecord(created), targetUserId, token };
}

export async function startCombinedAssessment(
  db: D1Database,
  scope: TenantScope,
  input?: { fulfillmentId?: string; ceilingId?: string },
): Promise<CombinedJob> {
  await revalidateTenantScope(db, scope);
  if (input?.fulfillmentId) identity(input.fulfillmentId);
  if (input?.ceilingId) identity(input.ceilingId);
  return createJobForUser(db, scope, scope.actorUserId, input?.fulfillmentId, input?.ceilingId);
}

export async function executeCombinedAssessment(
  db: D1Database,
  scope: TenantScope,
  job: CombinedJob,
  model: CombinedReportModel,
): Promise<void> {
  const id = job.item.id;
  const targetUserId = job.targetUserId;
  const key = workKey(scope.accountGroupId, targetUserId, id);
  const controller = new AbortController();
  let claimed = false;
  let stage: 'generation' | 'storage' = 'generation';

  try {
    await revalidateTenantScope(db, scope);
    const guard = tenantMutationGuard(scope);
    const row = await db
      .prepare(`SELECT * FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=? AND (${guard.sql})`)
      .bind(scope.accountGroupId, targetUserId, id, ...guard.bindings)
      .first<Row>();
    if (!row || row.status !== 'analyzing' || row.run_token !== job.token || row.provider_started || row.lease_until < new Date().toISOString()) {
      return;
    }

    const claim = await runTenantTransaction(
      db,
      scope,
      [
        db
          .prepare(
            `UPDATE ${TABLE} SET provider_started=1
             WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND provider_started=0`,
          )
          .bind(scope.accountGroupId, targetUserId, id, job.token),
      ],
      { requiredChanges: [0] },
    );
    if (!claim.length) return;
    claimed = true;
    controllers.set(key, controller);

    const { fRow, cRow } = await loadLatestPairForUser(
      db,
      scope,
      targetUserId,
      row.fulfillment_assessment_id,
      row.ceiling_assessment_id,
    );
    if (!fRow || !cRow) throw invalid('关联的独立报告已不存在，无法生成综合报告。');

    const fulfillmentReport = parseFulfillmentReport(fRow.report_json);
    const ceilingReport = parseCeilingReport(cRow.report_json);
    if (!fulfillmentReport?.profile || !ceilingReport) {
      throw invalid('关联的独立报告缺少有效评分。');
    }

    let fulfillmentAnswers: AssessmentAnswers | null = null;
    try {
      fulfillmentAnswers = parseAnswers(JSON.parse(fRow.answers_json), false);
    } catch {
      fulfillmentAnswers = null;
    }
    const ceilingAnswers = parseCeilingAnswers(JSON.parse(cRow.answers_json), false);

    const fulfillmentTier = assessPotentialTier(fulfillmentReport.profile);
    const ceilingTier = ceilingReport.tier ?? assessCeilingTier(ceilingReport.profile.dimensions);
    const crossDiagnosis = buildCrossDiagnosis(ceilingTier, fulfillmentTier);
    const snapshot = buildCombinedSourceSnapshot({
      fulfillmentId: fRow.id,
      fulfillmentCompletedAt: fRow.updated_at,
      fulfillmentProfile: fulfillmentReport.profile,
      fulfillmentTier,
      ceilingId: cRow.id,
      ceilingCompletedAt: cRow.updated_at,
      ceilingReport,
      crossDiagnosis,
    });

    const payload = buildCombinedScoringPayload({
      snapshot,
      fulfillmentAnswers,
      fulfillmentReport,
      ceilingAnswers,
      ceilingReport,
    });

    const report = await model(payload, controller.signal);
    stage = 'storage';
    const now = new Date().toISOString();
    await runTenantTransaction(db, scope, [
      db
        .prepare(
          `UPDATE ${TABLE} SET status='completed',report_json=?,version=version+1,run_token='',lease_until='',updated_at=?
           WHERE account_group_id=? AND user_id=? AND id=? AND status='analyzing' AND run_token=? AND lease_until>?`,
        )
        .bind(JSON.stringify(report), now, scope.accountGroupId, targetUserId, id, job.token, now),
    ]);
  } catch (error) {
    if (!claimed) return;
    const failure = assessmentFailure(error, stage);
    logServerEvent('error', {
      event: 'combined_assessment.report.failed',
      requestId: job.token,
      route: '/api/combined-assessment',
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
          .bind(failure.message, new Date().toISOString(), scope.accountGroupId, targetUserId, id, job.token),
        false,
      );
    } catch {
      /* Revoked account stops background writes cleanly */
    }
  } finally {
    if (controllers.get(key) === controller) controllers.delete(key);
  }
}

export async function cancelCombinedAssessment(
  db: D1Database,
  scope: TenantScope,
  id: string,
  expectedVersion: number,
): Promise<CombinedAssessmentRecord> {
  identity(id, expectedVersion);
  const row = await ownedRow(db, scope, id);
  if (row.status === 'failed' && row.version === expectedVersion + 1) return toRecord(row);
  await writeStmt(
    db,
    scope,
    db
      .prepare(
        `UPDATE ${TABLE} SET status='failed',error=?,version=version+1,run_token='',lease_until='',updated_at=?
         WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status='analyzing'`,
      )
      .bind('已取消综合报告生成，两份独立报告不受影响。', new Date().toISOString(), scope.accountGroupId, scope.actorUserId, id, expectedVersion),
  );
  controllers.get(workKey(scope.accountGroupId, scope.actorUserId, id))?.abort();
  return getCombinedAssessment(db, scope, id);
}

export async function deleteCombinedAssessment(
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
      .prepare(
        `DELETE FROM ${TABLE} WHERE account_group_id=? AND user_id=? AND id=? AND version=? AND status<>'analyzing'`,
      )
      .bind(scope.accountGroupId, scope.actorUserId, id, expectedVersion),
  );
}

/* ==================== Owner Governance ==================== */

export async function listCombinedForOwner(
  db: D1Database,
  scope: TenantScope,
  offset = 0,
  q = '',
): Promise<{ items: CombinedOwnerSummary[]; total: number }> {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw expectedHttpError('invalid_request');
  const guard = await requireAssessmentOwner(db, scope);
  const baseSql = `FROM ${TABLE} a JOIN forge_users u ON u.id=a.user_id
    WHERE a.account_group_id=? AND a.status IN ('completed','analyzing') AND (${guard.sql})`;
  const bindings: unknown[] = [scope.accountGroupId, ...guard.bindings];
  const filterSql = q
    ? `${baseSql} AND (instr(lower(u.display_name),lower(?))>0 OR instr(lower(u.username),lower(?))>0)`
    : baseSql;
  if (q) bindings.push(q, q);

  const [page, count] = await db.batch([
    db
      .prepare(
        `SELECT a.id,a.user_id,coalesce(nullif(u.display_name,''),u.username) AS displayName,u.username,
           a.status,a.fulfillment_assessment_id,a.ceiling_assessment_id,a.report_json,a.updated_at AS completedAt
         ${filterSql} ORDER BY a.updated_at DESC, a.id DESC LIMIT 20 OFFSET ?`,
      )
      .bind(...bindings, offset),
    db.prepare(`SELECT count(*) AS total ${filterSql}`).bind(...bindings),
  ]);

  const rows = (page.results ?? []) as Array<{
    id: string;
    user_id: string;
    displayName: string;
    username: string;
    status: CombinedAssessmentRecord['status'];
    fulfillment_assessment_id: string;
    ceiling_assessment_id: string;
    report_json: string;
    completedAt: string;
  }>;

  const items: CombinedOwnerSummary[] = rows.map(r => {
    const rep = parseCombinedReport(r.report_json);
    return {
      id: r.id,
      userId: r.user_id,
      username: r.username,
      displayName: r.displayName,
      status: r.status,
      fulfillmentAssessmentId: r.fulfillment_assessment_id,
      ceilingAssessmentId: r.ceiling_assessment_id,
      quadrantTitle: rep?.snapshot.crossDiagnosis.title ?? (r.status === 'analyzing' ? '生成中' : '综合报告'),
      isMisfitAlert: Boolean(rep?.snapshot.crossDiagnosis.isMisfitAlert),
      ceilingAverage: rep?.snapshot.crossDiagnosis.ceilingAverage ?? null,
      fulfillmentAverage: rep?.snapshot.crossDiagnosis.fulfillmentAverage ?? null,
      completedAt: r.completedAt,
    };
  });

  const total = Number(((count.results?.[0] as { total?: number } | undefined)?.total) ?? 0);
  return { items, total };
}

export async function getCombinedForOwner(
  db: D1Database,
  scope: TenantScope,
  id: string,
): Promise<{ item: CombinedOwnerExport }> {
  identity(id);
  const guard = await requireAssessmentOwner(db, scope);
  const row = await db
    .prepare(
      `SELECT a.id,a.user_id,coalesce(nullif(u.display_name,''),u.username) AS displayName,u.username,
         a.status,a.fulfillment_assessment_id,a.ceiling_assessment_id,a.report_json,a.updated_at AS completedAt
       FROM ${TABLE} a JOIN forge_users u ON u.id=a.user_id
       WHERE a.account_group_id=? AND a.id=? AND a.status='completed' AND (${guard.sql})`,
    )
    .bind(scope.accountGroupId, id, ...guard.bindings)
    .first<{
      id: string;
      user_id: string;
      displayName: string;
      username: string;
      status: 'completed';
      fulfillment_assessment_id: string;
      ceiling_assessment_id: string;
      report_json: string;
      completedAt: string;
    }>();
  if (!row) throw expectedHttpError('resource_not_found');
  const report = parseCombinedReport(row.report_json);
  if (!report) throw expectedHttpError('resource_not_found');

  return {
    item: {
      id: row.id,
      userId: row.user_id,
      username: row.username,
      displayName: row.displayName,
      status: 'completed',
      fulfillmentAssessmentId: row.fulfillment_assessment_id,
      ceilingAssessmentId: row.ceiling_assessment_id,
      quadrantTitle: report.snapshot.crossDiagnosis.title,
      isMisfitAlert: report.snapshot.crossDiagnosis.isMisfitAlert,
      ceilingAverage: report.snapshot.crossDiagnosis.ceilingAverage,
      fulfillmentAverage: report.snapshot.crossDiagnosis.fulfillmentAverage,
      completedAt: row.completedAt,
      report,
    },
  };
}

export async function startCombinedForOwner(
  db: D1Database,
  scope: TenantScope,
  targetUserId: string,
): Promise<CombinedJob> {
  identity(targetUserId);
  await requireAssessmentOwner(db, scope);
  const member = await db
    .prepare(
      `SELECT 1 FROM account_group_memberships WHERE account_group_id=? AND user_id=? AND status='active'`,
    )
    .bind(scope.accountGroupId, targetUserId)
    .first();
  if (!member) throw expectedHttpError('resource_not_found');
  return createJobForUser(db, scope, targetUserId);
}

export async function deleteCombinedForOwner(
  db: D1Database,
  scope: TenantScope,
  id: string,
  completedAt: string,
): Promise<void> {
  identity(id);
  const guard = await requireAssessmentOwner(db, scope);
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
