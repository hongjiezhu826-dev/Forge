import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { hasOwnerPermissions } from "../../app/auth/roles";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck, tenantRequireChanges } from "../tenantTransactions";
import { probationHireOutcomeStatements } from "../recruitment/hireOutcomes";
import { employeeDirectoryRows, enabledArchiveSource, type EmployeeDirectory } from "./archiveRoster";
import { includesRosterFields, requireEditableRosterFields } from "./rosterFields";
import { boundedInteger, clip, json, managerScopeFromRow, scopeFromRow } from "./mappers";
import { createEmployeeQueries } from "./queries";
import type { EmployeeRepository } from "./repository";
import type { EmployeeRecord } from "./types";

// This closed map owns SQL column names; request keys never become SQL structure.
function mutableValues(e: EmployeeRecord, writeRosterFields = true) {
  return {
    ...(writeRosterFields && { employee_no: e.employeeNo, name: e.name, center_id: e.centerId, center_name: e.centerName,
      department_id: e.departmentId, department_name: e.departmentName, position: e.position,
      hire_date: e.hireDate, employment_status: e.employmentStatus }),
    email: e.email, job_level: e.jobLevel, current_salary: e.currentSalary,
    salary_currency: e.salaryCurrency || "CNY", fixed_salary: e.fixedSalary, performance_salary: e.performanceSalary,
    has_commission: e.hasCommission ? 1 : 0, salary_standard: e.salaryStandard, current_job_grade: e.currentJobGrade,
    qualification_level: e.qualificationLevel, qualification_result: e.qualificationResult,
    qualification_history_payload: json(e.qualificationHistory), qualification_materials_payload: json(e.qualificationMaterials),
    idp_plan_payload: json(e.idpPlan ?? {}), idp_progress: boundedInteger(e.idpProgress),
    performance_history_payload: json(e.performanceHistory), talent_review_payload: json(e.talentReviews),
  };
}

/** Request-bound writes. Scope, relationship checks, mutations and audit commit atomically. */
export function createTenantEmployeeRepository(database: D1Database, scope: TenantScope, directory: EmployeeDirectory = "master"): EmployeeRepository {
  const queries = createEmployeeQueries(database, scope, directory);
  const group = scope.accountGroupId;
  const actor = scope.actorUsername;
  const sql = (text: string, ...bindings: unknown[]) => database.prepare(text).bind(...bindings);
  const assertion = (predicate: string, ...bindings: unknown[]) =>
    tenantTransactionCheck(database, predicate, ...bindings);
  const changed = () => tenantRequireChanges(database);
  const resignation = (before: EmployeeRecord, next: EmployeeRecord, now: string) =>
    before.employmentStatus === "probation" && next.employmentStatus === "leave"
      ? probationHireOutcomeStatements(database, scope, { employeeId: before.id, outcome: "resigned_in_probation", at: now })
      : [];
  const owner = () => { if (scope.effectiveRole !== "owner") throw expectedHttpError("access_denied"); };
  const editor = () => { if (!hasOwnerPermissions(scope.effectiveRole)) throw expectedHttpError("access_denied"); };
  const transact = (statements: D1PreparedStatement[]) => runTenantTransaction(database, scope, statements);
  const manualIntakeChecks = () => directory === "archive" ? [assertion(`NOT EXISTS(${enabledArchiveSource})`, group)] : [];
  const archiveMemberChecks = (id: string) => directory === "archive"
    ? [assertion(`EXISTS(SELECT 1 FROM ${employeeDirectoryRows("archive")} WHERE account_group_id=? AND id=?)`, group, id)] : [];
  const organization = (centerId: string, departmentId: string) => assertion(`EXISTS(
    SELECT 1 FROM forge_organization_options c WHERE c.account_group_id=? AND c.id=? AND c.kind='center' AND c.status='active'
    AND (?='' OR EXISTS(SELECT 1 FROM forge_organization_options d WHERE d.account_group_id=c.account_group_id
      AND d.center_id=c.id AND d.id=? AND d.kind='department' AND d.status='active')))`, group, centerId, departmentId, departmentId);
  const editChecks = (employee: EmployeeRecord, patch: Partial<EmployeeRecord>) => {
    requireEditableRosterFields(employee, patch);
    return [
      ...archiveMemberChecks(employee.id),
      ...(includesRosterFields(patch) ? manualIntakeChecks() : []),
      ...(employee.rosterNumber ? [] : [organization(patch.centerId ?? employee.centerId, patch.departmentId ?? employee.departmentId)]),
    ];
  };
  const revision = (e: EmployeeRecord) => assertion(`EXISTS(SELECT 1 FROM employee_records
    WHERE account_group_id=? AND id=? AND version=? AND status=?)`, group, e.id, e.version, e.status);
  const audit = (id: string, action: string, before: unknown, after: unknown, detail: string, now: string) =>
    sql(`INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`, group, crypto.randomUUID(), id, actor, action, clip(detail, 1_200), json(before), json(after), now);
  const insertStatement = (e: EmployeeRecord) => {
    const row = { account_group_id: group, id: e.id, ...mutableValues(e), source_candidate_id: e.sourceCandidateId,
      source_application_id: e.sourceApplicationId, qualification_employee_id: e.qualificationEmployeeId,
      version: e.version, status: e.status, deleted_at: e.deletedAt, deleted_by: e.deletedBy,
      created_by: actor, created_at: e.createdAt, updated_by: actor, updated_at: e.updatedAt };
    return sql(`INSERT INTO employee_records(${Object.keys(row).join(",")}) VALUES(${Object.keys(row).map(() => "?").join(",")})`, ...Object.values(row));
  };
  const updateStatement = (e: EmployeeRecord, version: number, now: string, writeRosterFields = true) => {
    const row = mutableValues(e, writeRosterFields);
    return sql(`UPDATE employee_records SET ${Object.keys(row).map((key) => `${key}=?`).join(",")},
      version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='active'`,
    ...Object.values(row), actor, now, group, e.id, version);
  };
  const requireEmployee = async (id: string, status: EmployeeRecord["status"] = "active") => {
    const e = await queries.findById(id);
    if (!e || e.status !== status) throw expectedHttpError("resource_not_found");
    return e;
  };
  const insert: EmployeeRepository["insert"] = async (e) => {
    editor();
    await transact([...manualIntakeChecks(), organization(e.centerId, e.departmentId), insertStatement(e), changed(),
      audit(e.id, "create", {}, e, "新建员工档案", e.updatedAt)]);
    return requireEmployee(e.id);
  };
  const update: EmployeeRepository["update"] = async (id, version, patch, updatedAt) => {
    editor();
    const before = await requireEmployee(id);
    const next = { ...before, ...patch, id: before.id, status: before.status };
    const now = clip(updatedAt, 64) || new Date().toISOString();
    await transact([...editChecks(before, patch), updateStatement(next, version, now, includesRosterFields(patch)), changed(),
      ...resignation(before, next, now),
      audit(id, "update", before, { ...next, version: version + 1 }, "更新员工档案", now)]);
    return requireEmployee(id);
  };
  const apply: EmployeeRepository["apply"] = async ({ type, input }) => {
    await revalidateTenantScope(database, scope);
    const now = clip(input.now, 64) || new Date().toISOString();
    if (type === "create") {
      if (!input.employee || typeof input.employee !== "object") throw expectedHttpError("invalid_request");
      return { employee: await insert(input.employee as EmployeeRecord) };
    }
    if (type === "update") {
      return { employee: await update(clip(input.employeeId, 80), Number(input.expectedVersion),
        input.patch as Partial<EmployeeRecord>, now) };
    }
    if (type === "bulk-import") {
      editor();
      if (!input.items.length) throw expectedHttpError("invalid_request");
      const statements: D1PreparedStatement[] = manualIntakeChecks();
      for (const item of input.items) {
        const e = item.employee;
        statements.push(organization(e.centerId, e.departmentId));
        if (item.mode === "update") {
          const before = await requireEmployee(e.id);
          statements.push(updateStatement(e, item.expectedVersion ?? e.version, now), changed(), ...resignation(before, e, now));
        } else statements.push(insertStatement(e), changed());
        statements.push(audit(e.id, item.mode === "update" ? "bulk_import_update" : "bulk_import_create",
          item.before ?? {}, e, `员工档案批量导入，第 ${item.row} 行`, now));
      }
      await transact(statements);
      return { created: input.items.filter((item) => item.mode === "create").length,
        updated: input.items.filter((item) => item.mode === "update").length, total: input.items.length };
    }
    if (type === "submit-change") {
      if (scope.effectiveRole !== "hrbp") throw expectedHttpError("access_denied");
      const r = input.request;
      const employee = await requireEmployee(r.employeeId);
      const next = { ...employee, ...r.patch };
      await transact([
        ...editChecks(employee, r.patch), revision({ ...employee, version: r.baseVersion }),
        assertion(`EXISTS(SELECT 1 FROM employee_hrbp_scopes s
          JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
          LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active'
          WHERE s.account_group_id=? AND lower(s.username)=lower(?) AND s.status='active' AND s.center_id=?
            AND (s.department_id='' OR (s.department_id=? AND d.id IS NOT NULL)))
          OR EXISTS(SELECT 1 FROM recruitment_memberships WHERE account_group_id=? AND lower(username)=lower(?)
            AND role='hrbp' AND status='active' AND (business_unit='*' OR lower(business_unit)=lower(?)))`,
        group, actor, employee.centerId, employee.departmentId, group, actor, employee.centerName),
        sql(`INSERT INTO employee_change_requests(account_group_id,id,employee_id,requested_by,requestor_role,business_unit_scope,
          base_version,patch_payload,reason,status,created_at,updated_at) VALUES(?,?,?,?,'hrbp',?,?,?,?,'pending',?,?)`,
        group, r.id, employee.id, actor, employee.centerName, r.baseVersion, json(r.patch), r.reason, now, now), changed(),
        audit(employee.id, "submit_change", employee, next, r.reason, now),
      ]);
      return { request: await queries.findChangeRequest(r.id) };
    }
    if (type === "review-change") {
      editor();
      const r = await queries.findChangeRequest(clip(input.requestId, 80));
      if (!r || r.status !== "pending") throw expectedHttpError("resource_not_found");
      const e = await requireEmployee(r.employeeId);
      const decision = clip(input.decision, 20);
      if (decision !== "approved" && decision !== "rejected") throw expectedHttpError("invalid_request");
      const note = clip(input.note, 1_200);
      const statements = [revision(e), assertion(`EXISTS(SELECT 1 FROM employee_change_requests
        WHERE account_group_id=? AND id=? AND employee_id=? AND status='pending' AND base_version=?)`, group, r.id, e.id, r.baseVersion)];
      const patch = input.patch as Partial<EmployeeRecord> ?? r.patch;
      const next = decision === "approved" ? { ...e, ...patch, id: e.id } : e;
      if (decision === "approved") {
        requireEditableRosterFields(e, r.patch);
        statements.push(...editChecks(e, patch), updateStatement(next, r.baseVersion, now, includesRosterFields(patch)), changed(),
          ...resignation(e, next, now));
      } else statements.push(...archiveMemberChecks(e.id));
      statements.push(sql(`UPDATE employee_change_requests SET status=?,reviewed_by=?,reviewed_at=?,review_note=?,updated_at=?
        WHERE account_group_id=? AND id=? AND employee_id=? AND status='pending'`, decision, actor, now, note, now, group, r.id, e.id), changed(),
      audit(e.id, decision === "approved" ? "change_approved" : "change_rejected", e,
        decision === "approved" ? { ...next, version: r.baseVersion + 1 } : e, note, now));
      await transact(statements);
      return { reviewed: true };
    }
    if (type === "trash" || type === "restore" || type === "purge") {
      editor();
      const e = await requireEmployee(clip(input.employeeId, 80), type === "trash" ? "active" : "deleted");
      if (type === "purge") {
        const cutoff = clip(input.purgeBefore, 64) || new Date(new Date(now).valueOf() - 30 * 86400_000).toISOString();
        await transact([
          ...archiveMemberChecks(e.id), revision(e), assertion("?<>'' AND ?<=?", e.deletedAt, e.deletedAt, cutoff),
          sql("DELETE FROM employee_change_requests WHERE account_group_id=? AND employee_id=?", group, e.id),
          sql("DELETE FROM employee_audit_events WHERE account_group_id=? AND employee_id=?", group, e.id),
          sql("DELETE FROM employee_records WHERE account_group_id=? AND id=? AND version=? AND status='deleted'", group, e.id, e.version), changed(),
          audit(e.id, "purge", {}, {}, "员工档案已彻底删除", now),
        ]);
        return { purged: true };
      }
      const trash = type === "trash";
      const statements = [...archiveMemberChecks(e.id), revision(e), sql(`UPDATE employee_records SET status=?,deleted_at=?,deleted_by=?,
        version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status=?`,
      trash ? "deleted" : "active", trash ? now : "", trash ? actor : "", actor, now, group, e.id, e.version, e.status), changed()];
      if (trash) statements.push(sql(`UPDATE employee_change_requests SET status='rejected',reviewed_by=?,reviewed_at=?,
        review_note='员工档案已进入回收站',updated_at=? WHERE account_group_id=? AND employee_id=? AND status='pending'`, actor, now, now, group, e.id));
      statements.push(audit(e.id, trash ? "delete" : "restore", e,
        { ...e, status: trash ? "deleted" : "active", deletedAt: trash ? now : "", deletedBy: trash ? actor : "", version: e.version + 1 },
        trash ? "移入员工回收站" : "从员工回收站恢复", now));
      await transact(statements);
      return trash ? { trashed: true } : { restored: true };
    }
    if (type === "grant-hrbp-scope" || type === "grant-manager-scope") {
      owner();
      const manager = type === "grant-manager-scope";
      const centerId = clip(input.centerId, 80), departmentId = clip(input.departmentId, 80);
      const target = manager ? await queries.findActiveAccount({ userId: clip(input.userId, 80) })
        : await queries.findActiveAccount({ username: clip(input.username, 80) });
      const eligibleRoles = manager ? [departmentId ? "department_manager" : "owner"] : ["hrbp", "owner"];
      if (!target || !eligibleRoles.includes(target.role)) throw expectedHttpError("invalid_request");
      const targetGuard = assertion(`EXISTS(SELECT 1 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
        WHERE m.account_group_id=? AND u.id=? AND m.role=? AND m.status='active' AND u.status='active'
        AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at=''))`, group, target.id, target.role);
      const grant = manager
        ? sql(`INSERT INTO employee_manager_scopes(account_group_id,id,user_id,username_snapshot,center_id,department_id,status,assigned_by_user_id,assigned_by_username,created_at,updated_at)
          VALUES(?,?,?,?,?,?,'active',?,?,?,?) ON CONFLICT(account_group_id,user_id,center_id,department_id) DO UPDATE SET
          username_snapshot=excluded.username_snapshot,status='active',assigned_by_user_id=excluded.assigned_by_user_id,
          assigned_by_username=excluded.assigned_by_username,updated_at=excluded.updated_at
          WHERE employee_manager_scopes.account_group_id=excluded.account_group_id`, group, clip(input.id, 80), target.id, target.username, centerId, departmentId, scope.actorUserId, actor, now, now)
        : sql(`INSERT INTO employee_hrbp_scopes(account_group_id,id,username,center_id,department_id,status,assigned_by,created_at,updated_at)
          VALUES(?,?,?,?,?,'active',?,?,?) ON CONFLICT(account_group_id,username,center_id,department_id) DO UPDATE SET
          status='active',assigned_by=excluded.assigned_by,updated_at=excluded.updated_at
          WHERE employee_hrbp_scopes.account_group_id=excluded.account_group_id`, group, clip(input.id, 80), target.username, centerId, departmentId, actor, now, now);
      await transact([organization(centerId, departmentId), targetGuard, grant, changed()]);
      const row = manager
        ? await sql(`SELECT s.*,s.username_snapshot AS username,c.label AS center_name,coalesce(d.label,'全部部门') AS department_name FROM employee_manager_scopes s
          JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id
          LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.center_id=c.id
          WHERE s.account_group_id=? AND s.user_id=? AND s.center_id=? AND s.department_id=?`, group, target.id, centerId, departmentId).first<Record<string, unknown>>()
        : await sql(`SELECT s.*,c.label AS center_name,d.label AS department_name FROM employee_hrbp_scopes s
          JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id
          LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id AND d.center_id=c.id
          WHERE s.account_group_id=? AND lower(s.username)=lower(?) AND s.center_id=? AND s.department_id=?`, group, target.username, centerId, departmentId).first<Record<string, unknown>>();
      return row ? (manager ? managerScopeFromRow(row) : scopeFromRow(row)) as unknown as Record<string, unknown> : null;
    }
    if (type === "revoke-hrbp-scope" || type === "revoke-manager-scope") {
      owner();
      const manager = type === "revoke-manager-scope";
      const table = manager ? "employee_manager_scopes" : "employee_hrbp_scopes";
      const id = clip(input.id, 80);
      if (!await sql(`SELECT 1 FROM ${table} WHERE account_group_id=? AND id=? AND status='active'`, group, id).first()) throw expectedHttpError("resource_not_found");
      await transact([manager
        ? sql("UPDATE employee_manager_scopes SET status='revoked',assigned_by_user_id=?,assigned_by_username=?,updated_at=? WHERE account_group_id=? AND id=? AND status='active'", scope.actorUserId, actor, now, group, id)
        : sql("UPDATE employee_hrbp_scopes SET status='revoked',assigned_by=?,updated_at=? WHERE account_group_id=? AND id=? AND status='active'", actor, now, group, id), changed()]);
      return { revoked: true };
    }
    if (type === "revoke-account-scopes") {
      owner();
      const target = await queries.findAccountById(clip(input.userId, 80));
      if (!target) throw expectedHttpError("resource_not_found");
      await transact([
        sql("UPDATE employee_manager_scopes SET status='revoked',assigned_by_user_id=?,assigned_by_username=?,updated_at=? WHERE account_group_id=? AND user_id=? AND status='active'", scope.actorUserId, actor, now, group, target.id),
        sql("UPDATE employee_hrbp_scopes SET status='revoked',assigned_by=?,updated_at=? WHERE account_group_id=? AND lower(username)=lower(?) AND status='active'", actor, now, group, target.username),
        sql("UPDATE qualification_reviewer_pool SET status='inactive',maintained_by=?,updated_at=? WHERE account_group_id=? AND reviewer_user_id=? AND status='active'", actor, now, group, target.id),
      ]);
      return { revoked: true };
    }
    if (type === "sync-qualification") {
      if (!managesTalentDevelopment(scope.effectiveRole) && scope.effectiveRole !== "hrbp") throw expectedHttpError("access_denied");
      const e = await queries.findQualificationTarget(clip(input.employeeId, 80));
      if (!e) return { updated: 0, skippedUnlinked: 1, skippedDeleted: 0 };
      if (e.status === "deleted") return { updated: 0, skippedUnlinked: 0, skippedDeleted: 1 };
      const p = input.projection && typeof input.projection === "object" ? input.projection as Record<string, unknown> : null;
      if (!p) throw expectedHttpError("invalid_request");
      const before = { qualificationMaterials: e.qualificationMaterials, idpPlan: e.idpPlan, idpProgress: e.idpProgress };
      const next = {
        qualificationMaterials: Array.isArray(p.qualificationMaterials) ? p.qualificationMaterials.slice(0, 80) : [],
        idpPlan: p.idpPlan && typeof p.idpPlan === "object" && !Array.isArray(p.idpPlan) ? p.idpPlan : null,
        idpProgress: boundedInteger(p.idpProgress) };
      const keepTalentIdp = e.idpPlan?.source && typeof e.idpPlan.source === "object"
        && "type" in e.idpPlan.source && e.idpPlan.source.type === "talent_assessment";
      if (keepTalentIdp) {
        next.idpPlan = e.idpPlan;
        next.idpProgress = e.idpProgress;
      }
      if (JSON.stringify(before) === JSON.stringify(next)) return { updated: 0, skippedUnlinked: 0, skippedDeleted: 0 };
      const statements = [revision(e)];
      if (scope.effectiveRole === "hrbp") statements.push(assertion(`EXISTS(SELECT 1 FROM employee_hrbp_scopes
        WHERE account_group_id=? AND lower(username)=lower(?) AND status='active' AND center_id=? AND (department_id='' OR department_id=?))
        OR EXISTS(SELECT 1 FROM recruitment_memberships WHERE account_group_id=? AND lower(username)=lower(?)
          AND role='hrbp' AND status='active' AND (business_unit='*' OR lower(business_unit)=lower(?)))`,
      group, actor, e.centerId, e.departmentId, group, actor, e.centerName));
      statements.push(sql(`UPDATE employee_records SET qualification_materials_payload=?,idp_plan_payload=CASE WHEN ? THEN idp_plan_payload ELSE ? END,idp_progress=?,version=version+1,updated_by=?,updated_at=?
        WHERE account_group_id=? AND id=? AND version=? AND status='active'`,
      json(next.qualificationMaterials), keepTalentIdp ? 1 : 0, json(next.idpPlan ?? {}), next.idpProgress, `qualification-sync:${actor}`, now, group, e.id, e.version),
      changed(), audit(e.id, "qualification_sync", before, next, "任职资格与 IDP 自动同步到员工档案", now));
      await transact(statements);
      return { updated: 1, skippedUnlinked: 0, skippedDeleted: 0 };
    }
    // Recruiting callers migrate with their request-bound repository; no unscoped fallback.
    throw expectedHttpError("invalid_request");
  };
  return { ...queries, insert, update, apply };
}
