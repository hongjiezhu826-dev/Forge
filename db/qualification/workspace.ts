import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import type { QualificationTrashItem, QualificationWorkspaceData } from "../../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import { expectedHttpError, unexpectedDomainError } from "../../lib/server/httpErrors";
import { hashLogSubject, logServerEvent } from "../../lib/server/safeLogger";
import type { TenantScope } from "../accountGroupTypes";
import { employeeDirectoryRows } from "../employee/archiveRoster";
import { ensureOrgPosition, qualificationOrgFields } from "../orgPositionBridge";
import { syncQualificationWorkspaceToEmployees } from "../employeeGovernance";
import { qualificationMaterialReferenceChecks, qualificationReferenceKeys } from "../qualificationFiles";
import { standardWriteStatements } from "../roleStandardStorage";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { runTenantTransaction, tenantRequireChanges, tenantTransactionCheck } from "../tenantTransactions";
import { createQualificationDemoWorkspace } from "./demoWorkspace";
import { hasWorkspaceShape, qualificationSourceFromRows, readStoredWorkspace, upgradeWorkspace } from "./legacyCompat";
import { latestTimestamp, QualificationWorkspaceConflictError, rowFor, scopedDatabase } from "./shared";
import type { OwnerQualificationWorkspacePatch, QualificationEmployeeBindingScope, QualificationSession, QualificationWorkspaceRow } from "./types";

export async function getQualificationWorkspace(session: QualificationSession) {
  const { database, scope, key } = await scopedDatabase(session);
  return sharedQualificationWorkspace(database, scope, key);
}

export async function sharedQualificationWorkspace(database: D1Database, scope: TenantScope, key = QUALIFICATION_SHARED_WORKSPACE_KEY) {
  let row = await rowFor(database, scope, key);
  if (!row) {
    const legacyRows = await database.prepare("SELECT username,payload,version,updated_at FROM qualification_workspaces WHERE account_group_id=? AND username<>? ORDER BY username")
      .bind(scope.accountGroupId, key).all<QualificationWorkspaceRow>();
    const workspace = qualificationSourceFromRows(legacyRows.results);
    const snapshotSql = "SELECT coalesce(json_group_array(json_object('username',username,'payload',payload,'version',version)),'[]') AS snapshot FROM (SELECT username,payload,version FROM qualification_workspaces WHERE account_group_id=? AND username<>? ORDER BY username)";
    const snapshot = JSON.stringify(legacyRows.results.map(value => ({username:value.username,payload:value.payload,version:value.version})));
    const updatedAt = new Date().toISOString();
    await runTenantTransaction(database, scope, [database
      .prepare("INSERT INTO qualification_workspaces (account_group_id, username, payload, version, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_group_id,username) DO NOTHING")
      .bind(scope.accountGroupId, key, JSON.stringify(workspace), workspace.version, updatedAt)], { checks: [tenantTransactionCheck(database, `(${snapshotSql})=?`, scope.accountGroupId, key, snapshot)] });
    row = await rowFor(database, scope, key);
  }
  if (!row) throw unexpectedDomainError();
  return readStoredWorkspace(row);
}

export async function getOwnerQualificationWorkspace(session: QualificationSession) {
  return getQualificationWorkspace(session);
}

function validateEmployeeRecordBindings(
  workspace: QualificationWorkspaceData,
  current: QualificationWorkspaceData,
  bindingScope?: QualificationEmployeeBindingScope,
) {
  if (!bindingScope) return;
  const previousLinks = new Map(current.employees.map((employee) => [employee.id, employee.employeeRecordId ?? ""]));
  const linked = new Set<string>();
  for (const employee of workspace.employees) {
    const employeeRecordId = typeof employee.employeeRecordId === "string" ? employee.employeeRecordId.trim().slice(0, 160) : "";
    if (!employeeRecordId) continue;
    if (!bindingScope.canBind || !bindingScope.allowedEmployeeRecordIds.has(employeeRecordId)) {
      if (previousLinks.get(employee.id) !== employeeRecordId) {
        throw expectedHttpError("access_denied");
      }
    }
    if (linked.has(employeeRecordId)) {
      throw expectedHttpError("state_conflict");
    }
    linked.add(employeeRecordId);
  }
}

function patchItems<T extends { id: string }>(current: T[], incoming: T[] | undefined, removed: string[] | undefined) {
  const items = new Map(current.map((item) => [item.id, item]));
  for (const id of removed ?? []) items.delete(id);
  for (const item of incoming ?? []) {
    if (item && typeof item.id === "string" && item.id) items.set(item.id, item);
  }
  return [...items.values()];
}

function trashPatchKey(item: QualificationTrashItem) {
  return `${item.entityType}:${item.entityId}`;
}

export async function saveOwnerQualificationWorkspacePatch(
  session: QualificationSession,
  patch: OwnerQualificationWorkspacePatch,
  expectedVersion?: number,
  bindingScope?: QualificationEmployeeBindingScope,
) {
  const current = await getQualificationWorkspace(session);
  const requestedVersion = Number(expectedVersion);
  if (Number.isFinite(requestedVersion) && requestedVersion > 0 && requestedVersion !== current.version) {
    throw new QualificationWorkspaceConflictError();
  }
  const trash = new Map(current.trash.map((item) => [trashPatchKey(item), item]));
  for (const keyToRemove of patch.removedTrash ?? []) trash.delete(String(keyToRemove));
  for (const item of patch.trash ?? []) {
    if (item && typeof item.entityId === "string" && typeof item.entityType === "string") trash.set(trashPatchKey(item), item);
  }
  const audit = new Map(current.audit.map((item) => [item.id, item]));
  for (const item of patch.audit ?? []) {
    if (item && typeof item.id === "string" && item.id) audit.set(item.id, item);
  }
  const next: QualificationWorkspaceData = {
    ...current,
    standardGroupOrder: Array.isArray(patch.standardGroupOrder) ? patch.standardGroupOrder.map(String) : current.standardGroupOrder,
    standards: patchItems(current.standards, patch.standards, patch.removed?.standards),
    employees: patchItems(current.employees, patch.employees, patch.removed?.employees),
    reviews: patchItems(current.reviews, patch.reviews, patch.removed?.reviews),
    idps: patchItems(current.idps, patch.idps, patch.removed?.idps),
    trash: [...trash.values()],
    audit: [...audit.values()].sort((left, right) => latestTimestamp(right.createdAt) - latestTimestamp(left.createdAt)).slice(0, 1_200),
  };
  return saveQualificationWorkspace(session, next, current.version, bindingScope);
}

export async function saveQualificationWorkspace(
  session: QualificationSession,
  input: QualificationWorkspaceData,
  expectedVersion?: number,
  bindingScope?: QualificationEmployeeBindingScope,
) {
  const { database, scope, key } = await scopedDatabase(session);
  if (!hasQualificationOwnerAuthority(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const current = await getQualificationWorkspace(session);
  const requestedVersion = Number(expectedVersion ?? input.version);
  if (Number.isFinite(requestedVersion) && requestedVersion > 0 && requestedVersion !== current.version) {
    throw new QualificationWorkspaceConflictError();
  }
  if (!hasWorkspaceShape(input)) throw expectedHttpError("invalid_request");
  const next: QualificationWorkspaceData = {
    ...upgradeWorkspace(input),
    version: current.version + 1,
  };
  // 人才发展计划通过独立事务写入。拦截资格工作区对计划及其删除记录的
  // 修改、复制和删除。
  const talentState = (workspace: QualificationWorkspaceData) => JSON.stringify({
    plans: workspace.idps.filter((plan) => plan.source?.type === "talent_assessment").sort((a, b) => a.id.localeCompare(b.id)),
    trash: workspace.trash.filter((item) => item.entityType === "idp" && item.snapshot.source?.type === "talent_assessment").sort((a, b) => a.id.localeCompare(b.id)),
  });
  if (talentState(current) !== talentState(next)) throw expectedHttpError("access_denied");
  const changedIdps = new Set<string>();
  for (const plan of [...current.idps, ...next.idps]) {
    if (JSON.stringify(current.idps.filter((item) => item.id === plan.id)) !== JSON.stringify(next.idps.filter((item) => item.id === plan.id))) changedIdps.add(plan.id);
  }
  for (const item of [...current.trash, ...next.trash]) {
    if (item.entityType === "idp" && JSON.stringify(current.trash.filter((entry) => entry.id === item.id)) !== JSON.stringify(next.trash.filter((entry) => entry.id === item.id))) changedIdps.add(item.entityId);
  }
  // 从存储中确认受保护的计划标识，拦截通过移除来源字段绕过校验的
  // 工作区副本和删除记录。
  const talentChecks = changedIdps.size ? [tenantTransactionCheck(database, `NOT EXISTS (
    SELECT 1 FROM qualification_workspaces w, json_each(w.payload,'$.idps') p
    WHERE w.account_group_id=? AND json_extract(p.value,'$.source.type')='talent_assessment'
      AND json_extract(p.value,'$.id') IN (SELECT value FROM json_each(?))
    UNION ALL
    SELECT 1 FROM qualification_workspaces w, json_each(w.payload,'$.trash') p
    WHERE w.account_group_id=? AND json_extract(p.value,'$.entityType')='idp'
      AND json_extract(p.value,'$.snapshot.source.type')='talent_assessment'
      AND json_extract(p.value,'$.entityId') IN (SELECT value FROM json_each(?))
    UNION ALL
    SELECT 1 FROM employee_records e WHERE e.account_group_id=?
      AND json_extract(e.idp_plan_payload,'$.source.type')='talent_assessment'
      AND json_extract(e.idp_plan_payload,'$.id') IN (SELECT value FROM json_each(?))
  )`, scope.accountGroupId, JSON.stringify([...changedIdps]), scope.accountGroupId, JSON.stringify([...changedIdps]), scope.accountGroupId, JSON.stringify([...changedIdps]))] : [];
  validateEmployeeRecordBindings(next, current, bindingScope);
  const priorBindings = new Set(current.employees.map((employee) => employee.employeeRecordId).filter(Boolean));
  for (const employee of next.employees) {
    if (!employee.employeeRecordId || priorBindings.has(employee.employeeRecordId)) continue;
    const target = await database.prepare(`SELECT 1 FROM ${employeeDirectoryRows("archive")} WHERE account_group_id=? AND id=? AND status='active'`)
      .bind(scope.accountGroupId, employee.employeeRecordId).first();
    if (!target) throw expectedHttpError("resource_not_found");
  }
  const previousStandards = new Map(current.standards.map(standard => [standard.id, standard]));
  const isChanged = (standard: QualificationWorkspaceData["standards"][number]) =>
    JSON.stringify(previousStandards.get(standard.id)) !== JSON.stringify(standard);
  const changedStandards = next.standards.filter(isChanged);
  for (const standard of changedStandards) {
    if (standard.status !== "retired" && standard.position.trim()) {
      const previous = previousStandards.get(standard.id);
      Object.assign(standard, qualificationOrgFields(await ensureOrgPosition(database, scope, {
        ...standard, orgPositionId: standard.positionId || (previous?.position === standard.position ? previous.positionId : undefined),
        title: standard.position, fallbackFamily: standard.jobFamily,
      })));
    }
  }
  const payload = JSON.stringify(next);
  if (payload.length > 2_000_000) throw expectedHttpError("payload_too_large");
  const remaining = new Set(next.standards.map(standard => standard.id));
  const removedStandards = current.standards.filter(standard => !remaining.has(standard.id)).map(standard => standard.id);
  const standardStatements: D1PreparedStatement[] = standardWriteStatements(database,scope.accountGroupId,changedStandards);
  if (removedStandards.length) standardStatements.push(database.prepare("DELETE FROM role_standards WHERE account_group_id=? AND id IN (SELECT value FROM json_each(?))").bind(scope.accountGroupId,JSON.stringify(removedStandards)));
  await runTenantTransaction(database, scope, [database
    .prepare("UPDATE qualification_workspaces SET payload = ?, version = ?, updated_at = ? WHERE account_group_id=? AND username = ? AND version = ?")
    .bind(payload, next.version, new Date().toISOString(), scope.accountGroupId, key, current.version), tenantRequireChanges(database), ...standardStatements], { checks: [...talentChecks, ...qualificationMaterialReferenceChecks(database, scope, qualificationReferenceKeys(next))] });
  // 事务内紧随更新的 tenantRequireChanges 校验排除版本触发器的影响。
  // 成员可以编辑共享工作区，员工主档的同步仍取决于角色。
  if (!managesTalentDevelopment(scope.effectiveRole) && scope.effectiveRole !== "hrbp") return next;
  const projectionWorkspace = bindingScope
    ? {
        ...next,
        employees: next.employees.map((employee) => (
          !employee.employeeRecordId || bindingScope.allowedEmployeeRecordIds.has(employee.employeeRecordId)
            ? employee
            : { ...employee, employeeRecordId: undefined }
        )),
      }
    : next;
  const projection = await syncQualificationWorkspaceToEmployees(database, projectionWorkspace, scope.actorUsername, scope);
  if (projection.skippedUnlinked || projection.skippedDeleted) {
    logServerEvent("warn", {
      event: "qualification.projection.skipped",
      requestId: crypto.randomUUID(),
      route: "/api/qualification",
      outcome: "failed",
      reasonCode: "employee_projection_skipped",
      subjectHash: await hashLogSubject(key),
      errorName: "StorageError",
    });
  }
  return next;
}

export async function resetQualificationDemoWorkspace(session: QualificationSession) {
  const current = await getQualificationWorkspace(session);
  const demo = createQualificationDemoWorkspace();
  demo.version = current.version;
  return saveQualificationWorkspace(session, demo, current.version);
}
