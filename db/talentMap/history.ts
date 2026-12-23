import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { currentMapRoles } from "./access";
import { readStoredPeriod } from "./internalStorage";
import type { Employee, Grade, NominationConclusion, PeriodRow } from "./internalTypes";
import {readRoleStandard,roleStandardLabel} from '../../lib/qualificationRoleStandard';
type HistoricRole = {
  id: string;
  title: string;
  department: string;
  center: string;
  active: boolean;
};
type HistoricVersion = {
  version: number;
  standard: string;
  title: string;
  center: string;
  department: string;
  savedAt: string;
  positions: {
    id: string;
    currentTitle: string;
  }[];
};
type PublishedPeriod = {
  id: string;
  start: string;
  end: string;
  at: string;
};
type ArchivedEntry = {
  employee: Employee;
  initial: Grade | null;
  grade: Grade | null;
  nomination: NominationConclusion | null;
};
type Publication = {
  title: string;
  department: string;
  standard: string;
  nextLevel: string;
  start: string;
  end: string;
  by: string;
  at: string;
  version: number;
  performanceBands: string[];
  potentialBands: string[];
  entries: ArchivedEntry[];
};
export type RoleHistoryData = {
  roles: HistoricRole[];
  versions: HistoricVersion[];
  periods: PublishedPeriod[];
  publication: Publication | null;
};
const published = "EXISTS(SELECT 1 FROM json_each(p.document,'$.roles') side WHERE json_extract(side.value,'$.id')=? AND json_type(side.value,'$.publication')='object')";
async function frozenPublication(db: D1Database, group: string, roleId: string, periodId: string): Promise<Publication> {
  const row = await db.prepare(`SELECT * FROM tm_review_periods p WHERE p.account_group_id=? AND p.id=? AND ${published}`).bind(group, periodId, roleId).first<PeriodRow>();
  if (!row) throw expectedHttpError("resource_not_found");
  const doc = await readStoredPeriod(db, group, row, roleId);
  const side = doc.roles.find(r => r.id === roleId),
    snapshot = side?.publication;
  if (!snapshot || !side) throw expectedHttpError("resource_not_found");
  const employees = await db.prepare(`SELECT id FROM employee_records WHERE account_group_id=? AND status='active' AND deleted_at=''
    AND employment_status IN ('active','probation') AND id IN (SELECT value FROM json_each(?))`).bind(group, JSON.stringify(snapshot.entries.map(entry => entry.employee.id))).all<{
    id: string;
  }>();
  const visible = new Set(employees.results.map(e => e.id));
  const entries = snapshot.entries.filter(entry => visible.has(entry.employee.id)).map(({
    employee,
    assessment,
    nomination
  }) => ({
    employee,
    initial: assessment?.initial ?? null,
    grade: assessment?.grade ?? null,
    nomination: nomination ? {
      readiness: nomination.readiness,
      willingness: nomination.willingness,
      confirmedOn: nomination.confirmedOn,
      gap: nomination.gap,
      reviewOn: nomination.reviewOn
    } : null
  }));
  return {
    title: snapshot.title,
    department: snapshot.department,
    standard: snapshot.standard,
    nextLevel: side.nextLevel,
    start: snapshot.start,
    end: snapshot.end,
    at: snapshot.at,
    by: snapshot.by,
    version: snapshot.version,
    performanceBands: snapshot.performanceBands,
    potentialBands: snapshot.potentialBands,
    entries
  };
}
export async function roleHistory(db: D1Database, scope: TenantScope, roleId = "", periodId = ""): Promise<RoleHistoryData> {
  const current = await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(current.effectiveRole)) throw expectedHttpError("access_denied");
  if (periodId && !roleId) throw expectedHttpError("invalid_request");
  const group = current.accountGroupId;
  const list = await db.prepare(`SELECT r.id,coalesce(live.title,r.title) title,coalesce(live.department_name,r.department_name) department,
    coalesce(live.center_name,r.center_name) center,live.id IS NOT NULL active
    FROM tm_roles r LEFT JOIN ${currentMapRoles} live ON live.account_group_id=r.account_group_id AND live.id=r.id
    WHERE r.account_group_id=? ORDER BY center,department,title,r.id`).bind(group).all<Omit<HistoricRole, "active"> & {
    active: number;
  }>();
  const roles = list.results.map(r => ({
    ...r,
    active: !!r.active
  }));
  const result: RoleHistoryData = {
    roles,
    versions: [],
    periods: [],
    publication: null
  };
  if (roleId) {
    if (!roles.some(r => r.id === roleId)) throw expectedHttpError("resource_not_found");
    const [versions, positions, periods, publication] = await Promise.all([db.prepare(`SELECT version,json_extract(snapshot_json,'$.qualificationStandard') publishedStandard,json_extract(snapshot_json,'$.jdSource') jdSource,json_extract(snapshot_json,'$.standard') standard,json_extract(snapshot_json,'$.org.title') title,
        json_extract(snapshot_json,'$.org.centerName') center,json_extract(snapshot_json,'$.org.departmentName') department,created_at savedAt
        FROM tm_role_versions WHERE account_group_id=? AND role_id=? ORDER BY version DESC`).bind(group, roleId).all<Omit<HistoricVersion, "positions"> & {publishedStandard:string|null;jdSource:string|null}>(), db.prepare(`SELECT v.version,link.value id,coalesce(p.title,'') currentTitle FROM tm_role_versions v
        JOIN json_each(v.snapshot_json,'$.recruitmentPositionIds') link LEFT JOIN recruitment_positions p ON p.account_group_id=v.account_group_id AND p.id=link.value
        WHERE v.account_group_id=? AND v.role_id=? ORDER BY v.version,link.key`).bind(group, roleId).all<{
      version: number;
      id: string;
      currentTitle: string;
    }>(), db.prepare(`SELECT p.id,p.starts_on start,p.ends_on end,json_extract(side.value,'$.publication.at') at FROM tm_review_periods p
        JOIN json_each(p.document,'$.roles') side ON json_extract(side.value,'$.id')=? AND json_type(side.value,'$.publication')='object'
        WHERE p.account_group_id=? ORDER BY p.ends_on DESC,p.id`).bind(roleId, group).all<PublishedPeriod>(), periodId ? frozenPublication(db, group, roleId, periodId) : Promise.resolve(null)]);
    const links = new Map<number, HistoricVersion["positions"]>();
    for (const {
      version,
      id,
      currentTitle
    } of positions.results) {
      const row = links.get(version) ?? [];
      row.push({
        id,
        currentTitle
      });
      links.set(version, row);
    }
    result.versions = versions.results.map(({publishedStandard,jdSource,...v}) => {
      const shared=readRoleStandard(publishedStandard);
      return {...v,standard:shared && !jdSource ?[roleStandardLabel(shared),...shared.requirements].join('\n'):v.standard,positions:links.get(v.version) ?? []};
    });
    result.periods = periods.results;
    result.publication = publication;
  }
  await revalidateTenantScope(db, scope);
  return result;
}
