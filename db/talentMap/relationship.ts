import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { removed } from "./sourcingRecordEvents";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { currentMapRoles, mapRoleGuard, rolePermission } from "./access";
import { internalView } from "./internalRead";
import type { Action, Evidence, Grade } from "./internalTypes";
import { visibleLead } from "./sourcing";

export type MapSide = "internal" | "external";
type Named = { id: string; name: string };
type Nominee = Named & {
  employeeNo?: string;
  position: string;
  state: "ready" | "developing" | "pending" | "conflict" | "otherPriority";
  grade: Grade | null;
  abilityGrade?: Grade;
  willingness?: string;
  confirmedOn?: string;
  examples?: Evidence[];
  gap: string;
  reviewOn: string;
  actions: Pick<Action, "id" | "task" | "assignee" | "due" | "signedAt">[];
};
type Lead = Named & {
  title: string;
  source: string;
  state: "converted" | "engaged" | "contacted" | "stopped" | "new";
  contacted: boolean;
  engaged: boolean;
  owner: string;
  ownerName?: string;
  nextOn: string;
  reviewOn: string;
};
type Company = Named & { targetTitle: string; reason: string; leads: Lead[] };

export type RoleNetwork = {
  roleId: string;
  internal: { periodId: string; published: boolean; people: Nominee[]; entryCount?: number; periodLabel?: string } | null;
  external: { companies: Company[] } | null;
};

export type OrgDirectory = {
  centers: Named[];
  departments: (Named & { centerId: string })[];
  positions: (Named & { centerId: string; departmentId: string })[];
};

export async function mapOrgDirectory(db: D1Database, scope: TenantScope): Promise<OrgDirectory | null> {
  const manager = scope.effectiveRole === "department_manager";
  if (!manager && !managesTalentDevelopment(scope.effectiveRole)) return null;
  const managerScope = `AND EXISTS (SELECT 1 FROM employee_manager_scopes m
    WHERE m.account_group_id=c.account_group_id AND m.user_id=? AND m.status='active'
    AND m.center_id=c.id AND m.department_id=d.id)`;
  const rows = await db.prepare(`SELECT c.id centerId,c.label centerName,
    d.id departmentId,d.label departmentName,p.id positionId,p.label positionName
    FROM forge_organization_options c
    LEFT JOIN forge_organization_options d ON d.account_group_id=c.account_group_id
      AND d.center_id=c.id AND d.kind='department' AND d.status='active'
    LEFT JOIN forge_organization_options p ON p.account_group_id=c.account_group_id
      AND p.center_id=c.id AND p.department_id=d.id AND p.kind='position' AND p.status='active'
    WHERE c.account_group_id=? AND c.kind='center' AND c.status='active' ${manager ? managerScope : ""}
    ORDER BY c.sort_order,c.label,c.id,d.sort_order,d.label,d.id,p.sort_order,p.label,p.id`)
    .bind(scope.accountGroupId, ...(manager ? [scope.actorUserId] : []))
    .all<{
      centerId: string; centerName: string; departmentId: string | null; departmentName: string | null;
      positionId: string | null; positionName: string | null;
    }>();
  if (manager && !rows.results.length) return null;
  const directory: OrgDirectory = { centers: [], departments: [], positions: [] };
  for (const { centerId, centerName, departmentId, departmentName, positionId, positionName } of rows.results) {
    if (directory.centers.at(-1)?.id !== centerId)
      directory.centers.push({ id: centerId, name: centerName });
    if (departmentId === null || departmentName === null) continue;
    if (directory.departments.at(-1)?.id !== departmentId)
      directory.departments.push({ id: departmentId, centerId, name: departmentName });
    if (positionId !== null && positionName !== null)
      directory.positions.push({ id: positionId, centerId, departmentId, name: positionName });
  }
  return directory;
}

async function nomineeNetwork(db: D1Database, scope: TenantScope, roleId: string, periodId: string | null) {
  const people: Nominee[] = [];
  if (!periodId) return { periodId: "", published: false, people, entryCount: 0 };
  const { entries, published, periods } = await internalView(db, scope, roleId, periodId);
  for (const { employee, nomination, assessment, abilityHistory, conflict, priority, hasPriority } of entries) {
    if (!nomination) continue;
    let state: Nominee["state"] = nomination.readiness;
    if (conflict) state = "conflict";
    else if (hasPriority && !priority) state = "otherPriority";
    else if (state === "ready" && (nomination.willingness !== "yes" || !nomination.confirmedOn?.trim()))
      state = "pending";
    people.push({ id: employee.id, name: employee.name, employeeNo: employee.employeeNo, position: employee.position, state,
      grade: assessment?.grade ?? null, gap: nomination.gap, reviewOn: nomination.reviewOn,
      ...(abilityHistory?.length ? {abilityGrade: abilityHistory.at(-1)!.grade} : {}),
      willingness: nomination.willingness, confirmedOn: nomination.confirmedOn,
      examples: assessment ? [assessment.performance,assessment.potential].filter(item => item?.text) : [],
      actions: (nomination.actions ?? []).map(({ id, task, assignee, due, signedAt }) => ({ id, task, assignee, due, signedAt })),
    });
  }
  return { periodId, published, people, entryCount: entries.length, periodLabel: periods.find(p => p.id === periodId)?.label || "" };
}

async function companyNetwork(db: D1Database, scope: TenantScope, roleId: string) {
  const access = mapRoleGuard(scope, roleId, "external");
  const rows = await db.prepare(`SELECT c.id companyId,c.name companyName,c.target_title targetTitle,c.reason,
    l.id,l.name,l.title,l.source,l.contacted,
    (l.verified=1 AND l.interested=1 AND l.contact='allowed') engaged,
    l.owner_username owner,l.next_on nextOn,l.review_on reviewOn,
    (SELECT nullif(trim(u.display_name),'') FROM account_group_memberships m JOIN forge_users u ON m.user_id=u.id
      WHERE m.account_group_id=c.account_group_id AND m.status='active' AND u.status='active' AND lower(u.username)=lower(l.owner_username)
      LIMIT 1) ownerName,
    CASE WHEN l.contact='stopped' THEN 'stopped'
      WHEN EXISTS (SELECT 1 FROM tm_transfers t JOIN recruitment_applications a
        ON a.account_group_id=t.account_group_id AND a.id=t.application_id AND a.deleted_at=''
        WHERE t.account_group_id=l.account_group_id AND t.lead_id=l.id) THEN 'converted'
      WHEN l.verified=1 AND l.interested=1 AND l.contact='allowed' THEN 'engaged'
      WHEN l.contacted=1 THEN 'contacted' ELSE 'new' END state
    FROM tm_companies c LEFT JOIN tm_leads l ON l.account_group_id=c.account_group_id
      AND l.role_id=c.role_id AND l.company_id=c.id AND ${visibleLead}
    WHERE c.account_group_id=? AND c.role_id=? AND NOT ${removed("company","c")} AND (${access.sql})
    ORDER BY c.name,c.target_title,c.id,l.name,l.title,l.id`)
    .bind(scope.accountGroupId, roleId, ...access.bindings)
    .all<{ companyId: string; companyName: string; targetTitle: string; reason: string } &
      ((Omit<Lead, "contacted" | "engaged"> & { contacted: number; engaged: number }) | { id: null })>();
  const companies = new Map<string, Company>();
  for (const row of rows.results) {
    let company = companies.get(row.companyId);
    if (!company) {
      company = { id: row.companyId, name: row.companyName, targetTitle: row.targetTitle, reason: row.reason, leads: [] };
      companies.set(company.id, company);
    }
    if (row.id !== null) company.leads.push({ id: row.id, name: row.name, title: row.title, source: row.source, state: row.state,
      contacted: !!row.contacted, engaged: !!row.engaged, owner: row.owner, ...(row.ownerName ? {ownerName:row.ownerName} : {}), nextOn: row.nextOn, reviewOn: row.reviewOn });
  }
  return { companies: [...companies.values()] };
}

export async function roleNetwork(db: D1Database, scope: TenantScope, roleId: string, period: string | null, side?: MapSide): Promise<RoleNetwork> {
  await revalidateTenantScope(db, scope);
  const internal = rolePermission(scope, "internal"), external = rolePermission(scope, "external");
  const role = await db.prepare(`WITH permissions AS (
    SELECT r.id,r.account_group_id,r.center_id,r.department_id,(${internal.sql}) internal,(${external.sql}) external
    FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.id=?
  ) SELECT r.internal,r.external,p.id periodId FROM permissions r
    LEFT JOIN tm_review_periods p ON r.internal AND p.account_group_id=r.account_group_id
      AND p.center_id=r.center_id AND p.department_id=r.department_id AND (p.starts_on || '/' || p.ends_on)=?
      AND EXISTS (SELECT 1 FROM json_each(p.document,'$.roles') j WHERE json_extract(j.value,'$.id')=r.id)
    WHERE r.internal OR r.external`)
    .bind(...internal.bindings, ...external.bindings, scope.accountGroupId, roleId, period)
    .first<{ internal: number; external: number; periodId: string | null }>();
  if (!role || (side && !role[side])) throw expectedHttpError("resource_not_found");
  const [nominees, sourcing] = await Promise.all([
    side !== "external" && role.internal ? nomineeNetwork(db, scope, roleId, role.periodId) : null,
    side !== "internal" && role.external ? companyNetwork(db, scope, roleId) : null,
  ]);
  return { roleId, internal: nominees, external: sourcing };
}
