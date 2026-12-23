import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import type { ProbationTrashResult } from "../../lib/probation/trashTypes";
import type { CaseEvent } from "../../lib/probation/types";
import { conflict, invalid, note } from "../../lib/probation/validation";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { parseProbationRecord } from "../../lib/validation/runtimeSchemas";
import type { TenantScope } from "../accountGroupTypes";
import {
  clearProbationTaskStatements,
  probationTaskStatements,
} from "../probationTasks";
import { runTenantTransaction, tenantRequireChanges } from "../tenantTransactions";
import { probationAccess } from "./access";
import { actorName, requireHr } from "./people";
import { hash, recordCaseRequest, requestKey } from "./requests";

type TrashState = {
  employee_id: string;
  revision: number;
  restore_record: string | null;
  deleted_at: string | null;
  payload_hash: string | null;
  result_revision: number | null;
};

type EmployeeMasterState = {
  status: string;
  employmentStatus: string;
  probationEndsOn: string;
  version: number;
};

type StatusTransitionAudit = {
  id: string;
  beforeStatus: string | null;
  afterStatus: string | null;
  probationCaseId: string | null;
  revertedProbationCaseId: string | null;
  restoredProbationCaseId: string | null;
};

async function buildEmploymentStatusSyncStatements(
  db: D1Database,
  scope: TenantScope,
  caseId: string,
  employeeId: string,
  trash: boolean,
  at: string,
): Promise<D1PreparedStatement[]> {
  const group = scope.accountGroupId;
  const statements: D1PreparedStatement[] = [];
  const [employee, latestTransition, otherActiveCase, intakeRow] = await Promise.all([
    db
      .prepare(
        `SELECT status, employment_status AS employmentStatus, probation_ends_on AS probationEndsOn, version
         FROM employee_records WHERE account_group_id=? AND id=? AND deleted_at=''`,
      )
      .bind(group, employeeId)
      .first<EmployeeMasterState>(),
    db
      .prepare(
        `SELECT id,
           json_extract(before_snapshot,'$.employmentStatus') AS beforeStatus,
           json_extract(after_snapshot,'$.employmentStatus') AS afterStatus,
           json_extract(after_snapshot,'$.probationCaseId') AS probationCaseId,
           json_extract(after_snapshot,'$.revertedProbationCaseId') AS revertedProbationCaseId,
           json_extract(after_snapshot,'$.restoredProbationCaseId') AS restoredProbationCaseId
         FROM employee_audit_events
         WHERE account_group_id=? AND employee_id=?
           AND json_valid(before_snapshot) AND json_valid(after_snapshot)
           AND json_extract(before_snapshot,'$.employmentStatus') IS NOT NULL
           AND json_extract(after_snapshot,'$.employmentStatus') IS NOT NULL
           AND json_extract(before_snapshot,'$.employmentStatus') <> json_extract(after_snapshot,'$.employmentStatus')
         ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .bind(group, employeeId)
      .first<StatusTransitionAudit>(),
    db
      .prepare(
        `SELECT 1 AS hasOther FROM probation_cases
         WHERE account_group_id=? AND employee_id=? AND id<>? AND deleted_at IS NULL LIMIT 1`,
      )
      .bind(group, employeeId, caseId)
      .first<{ hasOther: number }>(),
    trash
      ? db
          .prepare(
            `SELECT id FROM probation_intake_queue
             WHERE account_group_id=? AND employee_id=? AND probation_case_id=? AND status='converted' LIMIT 1`,
          )
          .bind(group, employeeId, caseId)
          .first<{ id: string }>()
      : db
          .prepare(
            `SELECT id FROM probation_intake_queue
             WHERE account_group_id=? AND employee_id=? AND probation_case_id='' AND status='pending' LIMIT 1`,
          )
          .bind(group, employeeId)
          .first<{ id: string }>(),
  ]);

  if (trash) {
    // 仅当员工主档的最近一次在职状态变更是由本试用期档案（转正/不予录用或其恢复）写入，
    // 且之后不存在其他人工状态调整或未删除试用档案时，才将员工安全回退回试用期。
    const causedByThisCase =
      latestTransition !== null &&
      latestTransition.beforeStatus === "probation" &&
      (latestTransition.afterStatus === "active" || latestTransition.afterStatus === "leave") &&
      (latestTransition.probationCaseId === caseId || latestTransition.restoredProbationCaseId === caseId);
    if (
      causedByThisCase &&
      employee &&
      employee.status === "active" &&
      employee.employmentStatus === latestTransition.afterStatus &&
      !otherActiveCase
    ) {
      const auditId = crypto.randomUUID();
      const before = {
        employmentStatus: employee.employmentStatus,
        probationEndsOn: employee.probationEndsOn,
        version: employee.version,
      };
      const after = {
        employmentStatus: "probation",
        probationEndsOn: employee.probationEndsOn,
        version: employee.version + 1,
        revertedProbationCaseId: caseId,
        sourceAuditId: latestTransition.id,
      };
      statements.push(
        db
          .prepare(
            `UPDATE employee_records SET employment_status='probation',version=version+1,updated_by=?,updated_at=?
             WHERE account_group_id=? AND id=? AND version=? AND status='active' AND deleted_at='' AND employment_status=?`,
          )
          .bind(scope.actorUsername, at, group, employeeId, employee.version, employee.employmentStatus),
        tenantRequireChanges(db),
        db
          .prepare(
            `INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
             VALUES(?,?,?,?,'update','删除试用期档案回退试用状态',?,?,?)`,
          )
          .bind(group, auditId, employeeId, scope.actorUsername, JSON.stringify(before), JSON.stringify(after), at),
        tenantRequireChanges(db),
      );
    }
    if (intakeRow) {
      statements.push(
        db
          .prepare(
            `UPDATE probation_intake_queue SET status='pending',probation_case_id='',updated_at=?
             WHERE account_group_id=? AND id=? AND probation_case_id=? AND status='converted'`,
          )
          .bind(at, group, intakeRow.id, caseId),
      );
    }
  } else {
    // 恢复已移入回收站的档案时，若其曾因移入回收站被回退为试用期且期间无其他状态变更，则对称恢复原办理状态。
    const revertedByThisCase =
      latestTransition !== null &&
      latestTransition.revertedProbationCaseId === caseId &&
      latestTransition.afterStatus === "probation" &&
      (latestTransition.beforeStatus === "active" || latestTransition.beforeStatus === "leave");
    if (
      revertedByThisCase &&
      employee &&
      employee.status === "active" &&
      employee.employmentStatus === "probation"
    ) {
      const targetStatus = latestTransition.beforeStatus;
      const auditId = crypto.randomUUID();
      const before = {
        employmentStatus: employee.employmentStatus,
        probationEndsOn: employee.probationEndsOn,
        version: employee.version,
      };
      const after = {
        employmentStatus: targetStatus,
        probationEndsOn: employee.probationEndsOn,
        version: employee.version + 1,
        restoredProbationCaseId: caseId,
        sourceAuditId: latestTransition.id,
      };
      statements.push(
        db
          .prepare(
            `UPDATE employee_records SET employment_status=?,version=version+1,updated_by=?,updated_at=?
             WHERE account_group_id=? AND id=? AND version=? AND status='active' AND deleted_at='' AND employment_status='probation'`,
          )
          .bind(targetStatus, scope.actorUsername, at, group, employeeId, employee.version),
        tenantRequireChanges(db),
        db
          .prepare(
            `INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
             VALUES(?,?,?,?,'update','恢复试用期档案还原办理状态',?,?,?)`,
          )
          .bind(group, auditId, employeeId, scope.actorUsername, JSON.stringify(before), JSON.stringify(after), at),
        tenantRequireChanges(db),
      );
    }
    if (intakeRow) {
      statements.push(
        db
          .prepare(
            `UPDATE probation_intake_queue SET status='converted',probation_case_id=?,updated_at=?
             WHERE account_group_id=? AND id=? AND probation_case_id='' AND status='pending'`,
          )
          .bind(caseId, at, group, intakeRow.id),
      );
    }
  }
  return statements;
}

export async function changeCaseTrash(
  db: D1Database,
  scope: TenantScope,
  id: string,
  action: "trash" | "restore",
  requestId: string,
  expectedRevision: number,
  reason?: unknown,
): Promise<ProbationTrashResult> {
  requireHr(scope);
  requestKey(requestId);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
    throw expectedHttpError("invalid_request");
  const deleteReason = action === "trash" ? note(reason, false, 500) : "";
  const digest = await hash(deleteReason ? [action, id, expectedRevision, deleteReason] : [action, id, expectedRevision]);
  const access = probationAccess(scope, "manage-trash");
  const trash = action === "trash";
  // 读取回执时须复核操作者当前的 HR 权限，并发重试同样适用。
  const state = db
    .prepare(
      `SELECT c.employee_id,c.revision,c.deleted_at,r.payload_hash,json_extract(r.result_json,'$.revision') AS result_revision,
      CASE WHEN ?='restore' AND c.deleted_at IS NOT NULL AND r.request_id IS NULL THEN c.record_json END AS restore_record
    FROM probation_cases c LEFT JOIN probation_requests r ON r.account_group_id=c.account_group_id
      AND r.actor_id=? AND r.request_id=?
    WHERE c.id=? AND (${access.sql})`,
    )
    .bind(action, scope.actorUserId, requestId, id, ...access.bindings);
  const readState = async () => {
    const row = await state.first<TrashState>();
    if (!row) throw expectedHttpError("resource_not_found");
    if (row.payload_hash !== null && row.payload_hash !== digest)
      throw expectedHttpError("state_conflict");
    return row;
  };
  const current = await readState();
  if (current.result_revision !== null)
    return { id, revision: current.result_revision };
  if (
    current.revision !== expectedRevision ||
    trash !== (current.deleted_at === null)
  )
    throw expectedHttpError("state_conflict");
  // 旧删除回执可以按上面的流程重放，新删除须记录原因。
  if (trash && !deleteReason) invalid("请填写删除原因。");

  const at = new Date().toISOString();
  const actor = { id: scope.actorUserId, name: await actorName(db, scope) };
  const event: CaseEvent = {
    id: crypto.randomUUID(),
    at,
    actor,
    action,
    version: null,
    note: deleteReason,
    internal: true,
  };
  const result = { id, revision: expectedRevision + 1 };
  const write = db
    .prepare(
      `UPDATE probation_cases AS c SET deleted_at=?,deleted_by=?,deleted_by_name=?,
      revision=revision+1,record_json=json_set(record_json,'$.revision',revision+1,'$.updatedAt',?,'$.events[#]',json(?))
    WHERE c.id=? AND c.revision=? AND c.deleted_at IS ${trash ? "NULL" : "NOT NULL"} AND (${access.sql})`,
    )
    .bind(
      trash ? at : null,
      trash ? actor.id : null,
      trash ? actor.name : null,
      at,
      JSON.stringify(event),
      id,
      expectedRevision,
      ...access.bindings,
    );
  let tasks: readonly D1PreparedStatement[];
  if (trash) {
    tasks = clearProbationTaskStatements(db, scope.accountGroupId, id);
  } else {
    const record = parseProbationRecord(current.restore_record!);
    record.revision = result.revision;
    record.updatedAt = at;
    record.events.push(event);
    tasks = probationTaskStatements(db, scope.accountGroupId, record);
  }
  const statusSync = await buildEmploymentStatusSyncStatements(
    db,
    scope,
    id,
    current.employee_id,
    trash,
    at,
  );
  try {
    await runTenantTransaction(
      db,
      scope,
      [
        write,
        recordCaseRequest(db, scope, id, requestId, digest, JSON.stringify(result)),
        ...tasks,
        ...statusSync,
        prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true}),
      ],
      { requiredChanges: [0, 1] },
    );
  } catch (error) {
    const latest = await readState();
    if (latest.result_revision !== null)
      return { id, revision: latest.result_revision };
    if (
      !trash &&
      error instanceof Error &&
      /UNIQUE constraint failed: probation_cases\.account_group_id, probation_cases\.employee_id/i.test(error.message)
    )
      conflict("该员工已有进行中的试用期档案。请核对现有档案后再恢复。");
    throw error;
  }
  return result;
}
