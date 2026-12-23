import { requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { hasCapability } from "../../app/auth/capabilities";
import { synchronizeQualificationEmployees } from "../../app/qualification/employeeRecordPicker.mjs";
import type { QualificationEmployee, QualificationIdp, QualificationStandard } from "../../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { employeeFromRow } from "../employee/mappers";
import { upgradeEmployee, upgradeStandard } from "./legacyCompat";
import { getD1 } from "./shared";
import type { QualificationSession } from "./types";

export async function getMyQualification(session: QualificationSession) {
  const scope = requireTenantScope(session);
  if (scope.actorUserId !== session.userId || scope.effectiveRole !== session.role || scope.actorUsername !== session.username
    || !hasCapability(scope.effectiveRole, "qualification.self.read")) throw expectedHttpError("access_denied");
  const database = getD1();
  await revalidateTenantScope(database, scope);
  const binding = `FROM employee_records e JOIN employee_account_bindings b ON b.account_group_id=e.account_group_id AND b.employee_id=e.id
    WHERE b.account_group_id=? AND b.user_id=? AND e.status='active' AND e.deleted_at=''`;
  const master = await database.prepare(`SELECT e.id,e.name,e.employee_no,e.center_id,e.center_name,e.department_id,e.department_name,
    e.version,e.position,e.current_job_grade,e.qualification_history_payload,e.qualification_employee_id,e.updated_at,b.version AS binding_version
    ${binding}`).bind(scope.accountGroupId, scope.actorUserId).first<Record<string, unknown>>();
  if (!master) throw expectedHttpError("resource_not_found");
  // 优先读取共享工作区。首次管理保存前，先选取各记录的最新历史版本，
  // 再按发布状态和归属筛选。
  async function visibleEntries<T>(collection: string, entityType: string, predicate: string, bindings: unknown[]) {
    const { results } = await database.prepare(`WITH sources AS (
      SELECT w.username,w.payload FROM qualification_workspaces w WHERE w.account_group_id=?
        AND (w.username=? OR NOT EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=w.account_group_id AND username=?))
    ), revisions AS (
      SELECT item.value,ROW_NUMBER() OVER (PARTITION BY json_extract(item.value,'$.id')
        ORDER BY julianday(json_extract(item.value,'$.updatedAt')) DESC,w.username,item.key) AS revision
      FROM sources w,json_each(w.payload,?) item
    )
    SELECT value FROM revisions WHERE revision=1 AND (${predicate})
      AND NOT EXISTS(SELECT 1 FROM sources w,json_each(w.payload,'$.trash') trash
        WHERE json_extract(trash.value,'$.entityType')=? AND json_extract(trash.value,'$.entityId')=json_extract(revisions.value,'$.id')
          AND julianday(json_extract(trash.value,'$.deletedAt'))>=julianday(json_extract(revisions.value,'$.updatedAt')))`)
      .bind(scope.accountGroupId, QUALIFICATION_SHARED_WORKSPACE_KEY, QUALIFICATION_SHARED_WORKSPACE_KEY, collection, ...bindings, entityType)
      .all<{ value: string }>();
    return results.map(row => JSON.parse(row.value) as T);
  }
  const [ownProfiles, published] = await Promise.all([
    visibleEntries<QualificationEmployee>("$.employees", "employee", "json_extract(value,'$.employeeRecordId')=?", [master.id]),
    visibleEntries<QualificationStandard>("$.standards", "standard", `json_extract(value,'$.status')='published'
      AND json_extract(value,'$.centerId')=? AND json_extract(value,'$.departmentId')=?
      AND CASE WHEN COALESCE(json_extract(value,'$.positionId'),'')='' THEN ?<>'' AND json_extract(value,'$.position')=?
        ELSE EXISTS(SELECT 1 FROM forge_organization_options p WHERE p.account_group_id=? AND p.kind='position' AND p.status='active'
          AND p.center_id=? AND p.department_id=? AND p.label=? AND p.id=json_extract(revisions.value,'$.positionId')) END`,
    [master.center_id, master.department_id, master.position, master.position, scope.accountGroupId, master.center_id, master.department_id, master.position]),
  ]);
  const [profile] = synchronizeQualificationEmployees(ownProfiles.map(upgradeEmployee), [employeeFromRow(master)], { includeUnbound: false }) as QualificationEmployee[];
  const standards = published.map(upgradeStandard);
  const ownPlans = await visibleEntries<QualificationIdp>("$.idps", "idp", `json_extract(value,'$.employeeId')=?
    AND COALESCE(json_extract(value,'$.employeeSnapshot.employeeRecordId'),?)=?
    AND COALESCE(json_extract(value,'$.reviewSnapshot.employeeId'),?)=?`, [profile.id, master.id, master.id, profile.id, profile.id]);
  const idps = [];
  for (const plan of ownPlans) {
    if (plan.source?.type === "talent_assessment") continue;
    // 个人视图提供 IDP 行动项，省略其中的评审和标准快照。
    const idp = { ...plan };
    delete idp.employeeSnapshot;
    delete idp.reviewSnapshot;
    idps.push(idp);
  }
  if (!await database.prepare(`SELECT 1 ${binding} AND e.id=? AND b.version=? AND e.version=?`)
    .bind(scope.accountGroupId, scope.actorUserId, master.id, master.binding_version, master.version).first()) throw expectedHttpError("state_conflict");
  await revalidateTenantScope(database, scope);
  return { profile, standards, idps };
}
