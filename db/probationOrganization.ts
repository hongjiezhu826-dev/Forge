import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { ProbationOrganizationData } from "../lib/probation/orgTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";
import { listActiveDirectoryPeople } from "./core/feishuDirectory";
import { directoryGeneration, freshDirectoryGeneration } from "./core/feishuDirectorySql";
import { activeTenantPeople } from "./probation/access";
import { requireHr } from "./probation/people";
import { selfRosterBindings, selfRosterReferencesSql } from "./probation/rosterAccountReview";
import { rosterDirectory, type RosterApps } from "./probationRosterIntake";
import { tenantMutationGuard } from "./tenantScope";

const empty = (
  observedAt: number | null = null,
): ProbationOrganizationData => ({
  available: false,
  observedAt,
  departments: [],
  people: [],
  directManagerId: null,
});

// Match an employee only through a vetted Feishu binding or a recent roster
// identity. Employee numbers are checked with the roster name or recorded alias.
const employeeIdentities = `SELECT DISTINCT p.id,p.leader_id,p.hr_open_id,p.union_id,p.tenant_user_id,p.hr_app,p.web_app,p.tenant_key FROM probation_org_people p
  JOIN probation_org_state s ON ${directoryGeneration}
    AND ${freshDirectoryGeneration}
  JOIN employee_records e ON e.account_group_id=p.account_group_id
  WHERE e.account_group_id=? AND e.id=? AND e.status='active' AND e.deleted_at=''
    AND (
      EXISTS(SELECT 1 FROM employee_account_bindings b JOIN feishu_bindings f
        ON f.account_group_id=b.account_group_id AND f.user_id=b.user_id
        WHERE b.account_group_id=e.account_group_id AND b.employee_id=e.id AND f.enabled=1
          AND f.tenant_key=p.tenant_key AND f.app_id IN (p.hr_app,p.web_app)
          AND ((f.app_id=p.hr_app AND f.open_id=p.hr_open_id) OR
              (f.verified_binding_id=f.id AND f.verified_union_id<>'' AND f.verified_union_id=p.union_id))
          AND (f.app_id<>p.hr_app OR f.open_id=p.hr_open_id)
          AND (f.verified_binding_id<>f.id OR f.verified_union_id IN ('',p.union_id)))
      OR EXISTS(SELECT 1 FROM probation_roster_candidates r
        WHERE r.account_group_id=e.account_group_id AND r.conflict=0 AND r.hr_app=p.hr_app AND r.web_app=p.web_app
          AND r.tenant_key=p.tenant_key AND r.hr_open_id=p.hr_open_id AND r.union_id<>'' AND r.union_id=p.union_id
          AND r.observed_at BETWEEN (unixepoch()-36*3600)*1000 AND (unixepoch()+60)*1000
          AND r.employee_no=e.employee_no AND (r.name=e.name OR EXISTS(SELECT 1 FROM json_each(r.aliases_json) n WHERE n.value=e.name))
          AND NOT EXISTS(SELECT 1 FROM probation_roster_links l WHERE l.account_group_id=e.account_group_id AND
             (l.employee_id=e.id AND l.source_id<>r.source_id OR l.source_id=r.source_id AND l.employee_id<>e.id))))`;

export function employeeOperatorReferences(group: string, employeeId: string) {
  return {
    sql: `WITH subject AS (${employeeIdentities})
      SELECT 'feishu:'||s.id AS ref FROM subject s
      UNION SELECT f.user_id FROM subject s JOIN feishu_bindings f ON f.account_group_id=?
        AND f.app_id IN (s.hr_app,s.web_app) AND f.tenant_key=s.tenant_key AND (
          (f.app_id=s.hr_app AND f.open_id=s.hr_open_id) OR
          (f.verified_binding_id=f.id AND s.union_id<>'' AND f.verified_union_id=s.union_id))
      UNION SELECT ref FROM (${selfRosterReferencesSql})`,
    bindings: [group, employeeId, group, ...selfRosterBindings(group, employeeId)],
  };
}

export async function listProbationOrganization(
  db: D1Database,
  scope: TenantScope,
  employeeId = "",
  apps: RosterApps | null = rosterDirectory(scope).apps,
): Promise<ProbationOrganizationData> {
  requireHr(scope);
  const group = scope.accountGroupId,
    guard = tenantMutationGuard(scope);
  const identity = employeeOperatorReferences(group, employeeId);
  const employeeQueries = employeeId ? [
    db.prepare(`SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND status='active' AND deleted_at='' AND (${guard.sql})`)
      .bind(group, employeeId, ...guard.bindings),
    db.prepare(`SELECT s.ref, p.id AS localId FROM (${identity.sql}) s LEFT JOIN (${activeTenantPeople}) p
      ON p.account_group_id=? AND p.id=s.ref WHERE (${guard.sql}) ORDER BY s.ref`)
      .bind(...identity.bindings, group, ...guard.bindings),
  ] : [];
  function exclusions([employee, references]: D1Result<Record<string, unknown>>[]) {
    if (employeeId && !employee?.results.length) throw expectedHttpError("resource_not_found");
    const refs = references?.results ?? [];
    const local = refs.flatMap(row => typeof row.localId === "string" ? [row.localId] : []);
    return {
      refs: new Set(refs.map(row => String(row.ref))),
      fields: local.length ? { employeeLocalUserIds: local } : {},
    };
  }
  if (!apps) {
    await revalidateTenantScope(db, scope);
    if (!employeeId) return empty();
    const employee = exclusions(await db.batch<Record<string, unknown>>(employeeQueries));
    return { ...empty(), ...employee.fields };
  }
  const [snapshot, employeeResults] = await Promise.all([
    listActiveDirectoryPeople(db, scope, { apps }),
    employeeQueries.length ? db.batch<Record<string, unknown>>(employeeQueries) : Promise.resolve([]),
  ]);
  const employee = exclusions(employeeResults);
  const { lastObservedAt: observedAt, stale } = snapshot;
  if (!observedAt || (stale && !snapshot.people.length)) return { ...empty(observedAt), ...employee.fields };
  const names = new Map(snapshot.people.map(p => [p.id, p.name]));
  const self = snapshot.people.filter(p => employee.refs.has("feishu:" + p.id));
  const departments = snapshot.departments.map(d => ({
    id: d.id, parentId: d.parentId, name: d.name, leaderName: names.get(d.leaderId) ?? "",
  }));
  const people = snapshot.people.filter(p => !employee.refs.has("feishu:" + p.id) && !(p.localUserId && employee.refs.has(p.localUserId)))
    .map(({ id, name, departmentIds, localUserId }) => ({ id, name, departmentIds, localUserId }));
  const direct = self.length === 1 ? self[0].leaderId : "";
  return {
    available: !stale, observedAt, departments, people,
    ...(stale && { stale, lastObservedAt: observedAt }),
    employeeLocalUserId: self.length === 1 ? self[0].localUserId : null,
    ...employee.fields,
    directManagerId: !stale && direct && people.some(p => p.id === direct) ? direct : null,
  };
}
