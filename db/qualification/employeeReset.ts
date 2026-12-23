import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import type { QualificationIdp, QualificationWorkspaceData } from "../../app/qualification/types";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { hashLogSubject } from "../../lib/server/safeLogger";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { parseWorkspace } from "./legacyCompat";
import { QualificationWorkspaceConflictError, rowFor, scopedDatabase } from "./shared";
import type { QualificationWorkspaceRow } from "./types";
import { getQualificationWorkspace } from "./workspace";

type QualificationEmployeeResetInput = {
  qualificationEmployeeId?: unknown;
  employeeRecordId?: unknown;
  expectedWorkspaceVersion?: unknown;
};

type ResetCaseRow = {
  id: string;
  status: string;
  version: number;
};

const RESET_ACTIVE_CASE_STATUSES = new Set([
  "awaiting_ai_pre_review",
  "awaiting_distribution",
  "in_review",
  "ready_for_synthesis",
]);
const RESET_ARCHIVE_CASE_STATUSES = new Set(["recommended", "completed", "rejected"]);

function resetInputText(value: unknown, maximum = 160) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function versionPairPredicate(column: string, values: ReadonlyArray<{ id: string; version: number }>) {
  return values.map(() => `(${column}=? AND version=?)`).join(" OR ");
}

function versionPairBindings(values: ReadonlyArray<{ id: string; version: number }>) {
  return values.flatMap((value) => [value.id, value.version]);
}

export async function resetQualificationEmployeeState(
  session: AuthenticatedUser,
  input: QualificationEmployeeResetInput,
) {
  if (!hasQualificationOwnerAuthority(session.role)) throw expectedHttpError("access_denied");
  const qualificationEmployeeId = resetInputText(input.qualificationEmployeeId);
  const employeeRecordId = resetInputText(input.employeeRecordId);
  const expectedWorkspaceVersion = Number(input.expectedWorkspaceVersion);
  if (!qualificationEmployeeId || !employeeRecordId
    || !Number.isInteger(expectedWorkspaceVersion) || expectedWorkspaceVersion <= 0) {
    throw expectedHttpError("invalid_request");
  }

  const { database, scope, key: actorKey } = await scopedDatabase(session);
  await getQualificationWorkspace(session);
  const actorRow = await rowFor(database, scope, actorKey);
  if (!actorRow || Number(actorRow.version) !== expectedWorkspaceVersion) {
    throw new QualificationWorkspaceConflictError();
  }
  const master = await database.prepare(`SELECT id,center_id,department_id,current_job_grade,current_salary,
      qualification_employee_id,qualification_level,qualification_result,qualification_history_payload,
      qualification_materials_payload,idp_plan_payload,idp_progress,version,status
    FROM employee_records WHERE account_group_id=? AND id=? LIMIT 1`).bind(scope.accountGroupId, employeeRecordId).first<Record<string, unknown>>();
  if (!master || String(master.status) !== "active") throw expectedHttpError("state_conflict");
  const workspaceRows = await database.prepare(`SELECT username,payload,version,updated_at
    FROM qualification_workspaces WHERE account_group_id=? ORDER BY username`).bind(scope.accountGroupId).all<QualificationWorkspaceRow>();
  const parsedRows = (workspaceRows.results ?? []).flatMap((row) => {
    const workspace = parseWorkspace(row);
    return workspace ? [{ row, workspace }] : [];
  });
  const exactSources = parsedRows.filter(({ workspace }) => workspace.employees.some((employee) => (
    employee.id === qualificationEmployeeId && employee.employeeRecordId === employeeRecordId
  )));
  const masterQualificationEmployeeId = String(master.qualification_employee_id || "");
  if (!exactSources.length
    && qualificationEmployeeId !== masterQualificationEmployeeId
    && qualificationEmployeeId !== `EMP-SYNC-${employeeRecordId}`) throw expectedHttpError("state_conflict");
  const affectedRows = parsedRows.filter(({ workspace }) => workspace.employees.some((employee) => (
    employee.employeeRecordId === employeeRecordId
  )));

  const formalCasesResult = await database.prepare(`SELECT id,status,version FROM qualification_review_cases
    WHERE account_group_id=? AND employee_record_id=? AND status<>'cancelled' AND COALESCE(archived_at,'')='' ORDER BY created_at,id`)
    .bind(scope.accountGroupId, employeeRecordId).all<ResetCaseRow>();
  const formalCases = formalCasesResult.results ?? [];
  if (formalCases.some((item) => !RESET_ACTIVE_CASE_STATUSES.has(item.status) && !RESET_ARCHIVE_CASE_STATUSES.has(item.status))) {
    throw expectedHttpError("state_conflict");
  }
  const activeCases = formalCases.filter((item) => RESET_ACTIVE_CASE_STATUSES.has(item.status));
  const archiveCases = formalCases.filter((item) => RESET_ARCHIVE_CASE_STATUSES.has(item.status));
  const caseIds = formalCases.map((item) => item.id);
  const casePlaceholders = caseIds.map(() => "?").join(",");
  const actionAssignees = caseIds.length
    ? await database.prepare(`SELECT DISTINCT assigned_to FROM forge_action_items
        WHERE account_group_id=? AND source_type IN ('qualification_review_assignment','qualification_review_synthesis','qualification_review_decision')
          AND deleted_at='' AND (source_id IN (${casePlaceholders}) OR json_extract(metadata,'$.caseId') IN (${casePlaceholders}))`)
      .bind(scope.accountGroupId, ...caseIds, ...caseIds).all<{ assigned_to: string }>()
    : { results: [] as Array<{ assigned_to: string }> };

  const resetAt = new Date().toISOString();
  const resetAuditId = crypto.randomUUID();
  const employeeIdHash = await hashLogSubject(employeeRecordId);
  let removedReviews = 0;
  let removedIdps = 0;
  // 此操作仅复位任职资格状态。人才发展计划使用独立来源，
  // 原样保留其投影、进度和其他元数据。
  const existingIdpPayload = String(master.idp_plan_payload || "{}");
  let keepTalentIdp = false;
  try {
    keepTalentIdp = (JSON.parse(existingIdpPayload) as QualificationIdp | null)?.source?.type === "talent_assessment";
  } catch {
    throw expectedHttpError("state_conflict");
  }
  const resetIdpPayload = keepTalentIdp ? existingIdpPayload : "{}";
  const resetIdpProgress = keepTalentIdp ? Number(master.idp_progress || 0) : 0;
  const workspaceUpdates = affectedRows.map(({ row, workspace }) => {
    const linkedEmployees = workspace.employees.filter((employee) => employee.employeeRecordId === employeeRecordId);
    const linkedEmployeeIds = new Set(linkedEmployees.map((employee) => employee.id));
    const reviews = workspace.reviews.filter((review) => linkedEmployeeIds.has(review.employeeId));
    const resettableIdp = (idp: QualificationIdp) => idp.source?.type !== "talent_assessment" && linkedEmployeeIds.has(idp.employeeId);
    const idps = workspace.idps.filter(resettableIdp);
    removedReviews += reviews.length;
    removedIdps += idps.length;
    const resetTrash = [
      ...reviews.map((review) => ({
        id: `QTR-${crypto.randomUUID()}`,
        entityId: review.id,
        entityType: "review" as const,
        title: `${linkedEmployees.find((employee) => employee.id === review.employeeId)?.name || "员工"} · ${review.targetLevel} AI 预评`,
        snapshot: review,
        deletedAt: resetAt,
        deletedBy: session.username,
      })),
      ...idps.map((idp) => ({
        id: `QTR-${crypto.randomUUID()}`,
        entityId: idp.id,
        entityType: "idp" as const,
        title: `${linkedEmployees.find((employee) => employee.id === idp.employeeId)?.name || "员工"} · 发展计划`,
        snapshot: idp,
        deletedAt: resetAt,
        deletedBy: session.username,
      })),
    ];
    const next: QualificationWorkspaceData = {
      ...workspace,
      version: Number(row.version) + 1,
      employees: workspace.employees.map((employee) => employee.employeeRecordId === employeeRecordId ? {
        ...employee,
        currentLevel: "",
        targetLevel: "",
        qualificationProfileStatus: "pending",
        qualificationHistory: [],
        updatedAt: resetAt,
      } : employee),
      reviews: workspace.reviews.filter((review) => !linkedEmployeeIds.has(review.employeeId)),
      idps: workspace.idps.filter((idp) => !resettableIdp(idp)),
      trash: [...resetTrash, ...workspace.trash],
      audit: [{
        id: resetAuditId,
        actor: session.username,
        action: "qualification_employee_reset",
        entityType: "employee" as const,
        entityId: linkedEmployees[0]?.id || qualificationEmployeeId,
        detail: `复位员工任职资格；材料、当前职级、正式快照与审计保留。员工标识 ${employeeIdHash}`,
        createdAt: resetAt,
      }, ...workspace.audit.filter((item) => item.id !== resetAuditId)].slice(0, 1_200),
    };
    const payload = JSON.stringify(next);
    if (payload.length > 2_000_000) throw expectedHttpError("payload_too_large");
    return { row, next, payload };
  });

  const workspaceVersionPairs = workspaceUpdates.map(({ row }) => ({ id: row.username, version: Number(row.version) }));
  const caseVersionPairs = formalCases.map((item) => ({ id: item.id, version: Number(item.version) }));
  const masterVersion = Number(master.version);
  const guardConditions = [
    `EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=? AND username=? AND version=?)`,
    `EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND version=? AND status='active')`,
    ...(workspaceVersionPairs.length
      ? [`(SELECT COUNT(*) FROM qualification_workspaces WHERE account_group_id=? AND (${versionPairPredicate("username", workspaceVersionPairs)}))=?`]
      : []),
    ...(caseVersionPairs.length
      ? [`(SELECT COUNT(*) FROM qualification_review_cases WHERE account_group_id=? AND (${versionPairPredicate("id", caseVersionPairs)}))=?`]
      : []),
  ];
  const guardBindings = [
    scope.accountGroupId,
    actorKey,
    expectedWorkspaceVersion,
    scope.accountGroupId,
    employeeRecordId,
    masterVersion,
    ...(workspaceVersionPairs.length ? [scope.accountGroupId, ...versionPairBindings(workspaceVersionPairs), workspaceVersionPairs.length] : []),
    ...(caseVersionPairs.length ? [scope.accountGroupId, ...versionPairBindings(caseVersionPairs), caseVersionPairs.length] : []),
  ];
  const statements: D1PreparedStatement[] = [
    tenantTransactionCheck(database, guardConditions.join(" AND "), ...guardBindings),
    database.prepare(`UPDATE employee_records SET qualification_level='',qualification_result='',
      qualification_history_payload='[]',idp_plan_payload=?,idp_progress=?,
      version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='active' RETURNING id`)
      .bind(resetIdpPayload, resetIdpProgress, `qualification-reset:${session.username}`, resetAt, scope.accountGroupId, employeeRecordId, masterVersion),
    ...workspaceUpdates.map(({ row, next, payload }) => database.prepare(`UPDATE qualification_workspaces
      SET payload=?,version=?,updated_at=? WHERE account_group_id=? AND username=? AND version=? RETURNING username`)
      .bind(payload, next.version, resetAt, scope.accountGroupId, row.username, row.version)),
  ];
  const caseUpdateIndex = caseVersionPairs.length ? statements.length : -1;
  if (caseVersionPairs.length) {
    statements.push(database.prepare(`UPDATE qualification_review_cases SET
      status=CASE WHEN status IN ('awaiting_ai_pre_review','awaiting_distribution','in_review','ready_for_synthesis') THEN 'cancelled' ELSE status END,
      archived_at=CASE WHEN status IN ('recommended','completed','rejected') THEN ? ELSE archived_at END,
      archived_by=CASE WHEN status IN ('recommended','completed','rejected') THEN ? ELSE archived_by END,
      version=version+1,updated_at=? WHERE account_group_id=? AND (${versionPairPredicate("id", caseVersionPairs)}) RETURNING id`)
      .bind(resetAt, session.username, resetAt, scope.accountGroupId, ...versionPairBindings(caseVersionPairs)));
  }
  if (activeCases.length) {
    const placeholders = activeCases.map(() => "?").join(",");
    statements.push(database.prepare(`UPDATE qualification_review_assignments
      SET status='cancelled',version=version+1,updated_at=?
      WHERE account_group_id=? AND case_id IN (${placeholders}) AND status IN ('assigned','draft')`)
      .bind(resetAt, scope.accountGroupId, ...activeCases.map((item) => item.id)));
  }
  if (caseIds.length) {
    statements.push(database.prepare(`UPDATE forge_action_items SET status='rejected',updated_at=?,version=version+1
      WHERE account_group_id=? AND source_type IN ('qualification_review_assignment','qualification_review_synthesis','qualification_review_decision')
        AND deleted_at='' AND status IN ('pending','snoozed')
        AND (source_id IN (${casePlaceholders}) OR json_extract(metadata,'$.caseId') IN (${casePlaceholders}))`)
      .bind(resetAt, scope.accountGroupId, ...caseIds, ...caseIds));
    for (const item of formalCases) {
      statements.push(database.prepare(`INSERT INTO qualification_review_audit_events
        (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES(?,?,?,?,?,?,?,?)`)
        .bind(
          scope.accountGroupId,
          crypto.randomUUID(),
          item.id,
          session.userId,
          session.username,
          RESET_ACTIVE_CASE_STATUSES.has(item.status) ? "case_cancelled" : "case_archived",
          JSON.stringify({ previousStatus: item.status, reason: "qualification_employee_reset", resetAuditId }),
          resetAt,
        ));
    }
  }
  statements.push(
    database.prepare(`INSERT INTO qualification_review_audit_events
      (account_group_id,id,case_id,actor_user_id,actor_username,action,detail,created_at) VALUES(?,?,'',?,?,?,?,?)`)
      .bind(scope.accountGroupId, resetAuditId, session.userId, session.username, "qualification_employee_reset", JSON.stringify({
        employeeIdHash,
        previousMasterVersion: masterVersion,
        affectedWorkspaces: workspaceUpdates.length,
        cancelledCases: activeCases.length,
        archivedCases: archiveCases.length,
        removedReviews,
        removedIdps,
      }), resetAt),
    database.prepare(`INSERT INTO employee_audit_events(
      account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at
    ) VALUES(?,?,?,?,?,?,?,?,?)`).bind(
      scope.accountGroupId,
      crypto.randomUUID(),
      employeeRecordId,
      session.username,
      "qualification_employee_reset",
      "清空当前有效任职资格状态；保留员工身份、岗位、职级、材料、正式快照与审计。",
      JSON.stringify({
        qualificationLevel: String(master.qualification_level || ""),
        qualificationResult: String(master.qualification_result || ""),
        qualificationHistory: String(master.qualification_history_payload || "[]"),
        idpPlan: String(master.idp_plan_payload || "{}"),
        idpProgress: Number(master.idp_progress || 0),
      }),
      JSON.stringify({ qualificationLevel: "", qualificationResult: "", qualificationHistory: "[]", idpPlan: resetIdpPayload, idpProgress: resetIdpProgress }),
      resetAt,
    ),
  );
  statements.push(await prepareTenantUserSummaryInvalidation(database, scope, {
    directUsernames: [session.username, ...(actionAssignees.results ?? []).map((item) => item.assigned_to)],
  }));

  let results: D1Result<unknown>[];
  try {
    results = await runTenantTransaction(database, scope, statements);
  } catch (error) {
    const [latestActor, latestMaster] = await Promise.all([
      rowFor(database, scope, actorKey),
      database.prepare("SELECT version FROM employee_records WHERE account_group_id=? AND id=? AND status='active'")
        .bind(scope.accountGroupId, employeeRecordId).first<{ version: number }>(),
    ]);
    if (Number(latestActor?.version) !== expectedWorkspaceVersion || Number(latestMaster?.version) !== masterVersion) {
      throw new QualificationWorkspaceConflictError();
    }
    throw error;
  }
  if (results[1]?.results.length !== 1
    || workspaceUpdates.some((_, index) => results[index + 2]?.results.length !== 1)
    || (caseUpdateIndex >= 0 && results[caseUpdateIndex]?.results.length !== formalCases.length)) {
    throw new QualificationWorkspaceConflictError();
  }
  return {
    affectedWorkspaces: workspaceUpdates.length,
    cancelledCases: activeCases.length,
    archivedCases: archiveCases.length,
    removedReviews,
    removedIdps,
  };
}
