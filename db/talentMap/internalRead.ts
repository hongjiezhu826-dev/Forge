import { readStoredPeriod } from "./internalStorage";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { canonicalEmployeeRows } from "../employee/canonicalDirectory";
import { currentMapRoles, mapRoleGuard, requireMapRole, rolePermission, type MapRole } from "./access";
import type { AbilityObservation, Entry, Employee, EmployeeReviewLocation, Period, PeriodRow, PeriodRole, InternalView } from "./internalTypes";
import { previewAbilityCsv, previewCsv, field, type Input } from "./internalInputs";
import { commandHash } from "./commands";
import {acceptedProbationEvidence} from '../probation/evidenceReferences';
import {evidenceKey} from '../../lib/probation/evidenceReference';
export const reviewEmployeeDirectory = canonicalEmployeeRows("active_roster");

/** Links in the visible employee directory must also be readable in the role's own internal map. */
export async function employeeReviewLocations(db: D1Database, scope: TenantScope, employeeIds: string[]) {
  if (!employeeIds.length) return [];
  const current = await revalidateTenantScope(db, scope);
  const permission = rolePermission(current, "internal");
  const rows = await db.prepare(`SELECT e.id employeeId,r.id roleId,
      COALESCE(NULLIF(json_extract(side.value,'$.title'),''),r.title) roleTitle,
      p.id periodId,p.starts_on start,p.ends_on end
    FROM tm_review_periods p
    JOIN json_each(p.document,'$.roles') side
    JOIN ${currentMapRoles} r ON r.account_group_id=p.account_group_id AND r.id=json_extract(side.value,'$.id')
      AND r.center_id=p.center_id AND r.department_id=p.department_id
    JOIN json_each(p.document,'$.roster') roster
    JOIN ${reviewEmployeeDirectory} e
      ON e.account_group_id=p.account_group_id AND e.center_id=p.center_id AND e.department_id=p.department_id AND e.id=roster.value
    WHERE p.account_group_id=? AND e.id IN (SELECT value FROM json_each(?)) AND (${permission.sql})
      AND (json_type(side.value,'$.publication') IS NOT 'object'
        OR EXISTS (SELECT 1 FROM tm_review_entries s WHERE s.account_group_id=p.account_group_id
          AND s.period_id=p.id AND s.role_id=r.id AND s.employee_id=e.id)
        OR EXISTS (SELECT 1 FROM json_each(side.value,'$.publication.entries') s WHERE json_extract(s.value,'$.employee.id')=e.id))
    ORDER BY p.ends_on DESC,p.starts_on DESC,roleTitle,r.id,p.id`)
    .bind(current.accountGroupId, JSON.stringify(employeeIds), ...permission.bindings).all<EmployeeReviewLocation>();
  return rows.results;
}

export function canSign(scope: TenantScope) {
  return managesTalentDevelopment(scope.effectiveRole) || scope.effectiveRole === "department_manager";
}
export async function directory(db: D1Database, scope: TenantScope, organization: Pick<MapRole, "centerId" | "departmentId">) {
  return (await db.prepare(`SELECT id,employee_no employeeNo,name,position FROM ${reviewEmployeeDirectory}
    WHERE account_group_id=? AND center_id=? AND department_id=? ORDER BY employee_no,id`)
    .bind(scope.accountGroupId, organization.centerId, organization.departmentId).all<Employee>()).results;
}
export async function periodRow(db: D1Database, scope: TenantScope, role: MapRole, periodId: string) {
  return db.prepare("SELECT * FROM tm_review_periods WHERE account_group_id=? AND center_id=? AND department_id=? AND id=?").bind(scope.accountGroupId, role.centerId, role.departmentId, periodId).first<PeriodRow>();
}
async function checkRoleVersion(db: D1Database, scope: TenantScope, role: MapRole) {
  const latest = await requireMapRole(db, scope, role.id, "internal");
  if (latest.version !== role.version || latest.centerId !== role.centerId ||
      latest.departmentId !== role.departmentId || latest.title !== role.title) throw expectedHttpError("state_conflict");
}
export function linked(doc: Period, roleId: string) {
  const role = doc.roles.find(r => r.id === roleId);
  if (!role) throw expectedHttpError("resource_not_found");
  return role;
}
export function entries(doc: Period, role: PeriodRole, available: Employee[]): Entry[] {
  const visible = new Set(available.map(e => e.id));
  const history = new Map<string,AbilityObservation[]>();
  for (const {source,by,at,rows} of role.abilityImports ?? []) for (const {employeeId,grade} of rows) {
    const previous = history.get(employeeId) ?? [];
    previous.push({source,by,at,grade}); history.set(employeeId,previous);
  }
  const base = role.publication ? structuredClone(role.publication.entries).filter(e => visible.has(e.employee.id)) : available.filter(e => doc.roster.includes(e.id)).map(employee => ({
    employee,
    assessment: doc.assessments.find(a => a.employeeId === employee.id) ?? null,
    nomination: null, abilityHistory: history.get(employee.id)
  }));
  return base.map(({
    employee,
    assessment,
    nomination: frozen, abilityHistory
  }) => {
    const id = employee.id;
    if (role.publication && assessment) {
      for (const c of role.corrections.filter(v => v.employeeId === id)) {
        if (c.supplement) Object.assign(assessment, structuredClone(c.supplement));
        assessment.grade = c.revision.after;
        assessment.history.push(c.revision);
      }
    }
    const nomination = role.nominations.find(n => n.employeeId === id) ?? null;
    const competing = nomination ? doc.roles.filter(r => r.nominations.some(n => n.employeeId === id)).map(r => r.id).sort() : [];
    const priority = doc.priorities.findLast(p => p.employeeId === id && JSON.stringify(p.candidates) === JSON.stringify(competing));
    const overlap = competing.length > 1;
    return {
      employee,
      assessment,
      ...(abilityHistory?.length ? {abilityHistory} : {}),
      nomination,
      ...(role.publication ? { publishedNomination: frozen ? {
        readiness: frozen.readiness, willingness: frozen.willingness, confirmedOn: frozen.confirmedOn,
        gap: frozen.gap, reviewOn: frozen.reviewOn
      } : null } : {}),
      conflict: overlap && !priority,
      priority: priority?.roleId === role.id,
      hasPriority: !!priority
    };
  });
}
export async function internalView(db: D1Database, scope: TenantScope, roleId: string, periodId = "", range = ""): Promise<InternalView> {
  const role = await requireMapRole(db, scope, roleId, "internal");
  const [available, menu] = await Promise.all([directory(db, scope, role), db.prepare(`SELECT id,starts_on,ends_on,EXISTS(SELECT 1 FROM json_each(document,'$.roles') r WHERE json_extract(r.value,'$.id')=?) attached
      FROM tm_review_periods WHERE account_group_id=? AND center_id=? AND department_id=? ORDER BY ends_on DESC,id`).bind(roleId, scope.accountGroupId, role.centerId, role.departmentId).all<{
    id: string;
    starts_on: string;
    ends_on: string;
    attached: number;
  }>()]);
  const periods = menu.results.map(r => ({
    id: r.id,
    label: r.starts_on + " 至 " + r.ends_on,
    attached: !!r.attached
  }));
  const selectedId = periodId || (range
    ? menu.results.find(p => p.starts_on + "/" + p.ends_on === range)?.id
    : periods.find(p => p.attached)?.id);
  const selected = selectedId ? await periodRow(db, scope, role, selectedId) : null;
  if (periodId && !selected) throw expectedHttpError("resource_not_found");
  const doc = selected ? await readStoredPeriod(db, scope.accountGroupId, selected, roleId) : undefined,
    side = doc?.roles.find(x => x.id === roleId);
  const guard = mapRoleGuard(scope, roleId, "internalManage");
  const manage = await db.prepare(`SELECT ${guard.sql} AS allowed`).bind(...guard.bindings).first<number>("allowed");
  const visibleEntries=side && doc ? entries(doc,side,available) : [];
  const permitted=await acceptedProbationEvidence(db,scope,visibleEntries.map(e=>e.employee.id));
  for(const entry of visibleEntries){
    const options=permitted.filter(p=>p.employeeId===entry.employee.id);
    if(options.length) entry.availableProbationEvidence=options;
    const ref=entry.nomination?.probationEvidence;
    if(ref && entry.nomination){
      entry.probationEvidence=options.find(o=>evidenceKey(o)===evidenceKey(ref));
      delete entry.nomination.probationEvidence;
    }
  }
  await checkRoleVersion(db, scope, role);
  return {
    assignedReview: Boolean(doc?.reviewerUserId),
    periods,
    available,
    version: selected?.version ?? 0,
    periodId: selected?.id ?? "",
    performanceBands: doc?.performanceBands ?? [],
    potentialBands: doc?.potentialBands ?? [],
    entries: visibleEntries,
    standard: side?.standard ?? role.standard,
    nextLevel: side?.nextLevel ?? "",
    published: !!side?.publication,
    publishedBy: side?.publication?.by ?? "",
    frozenTitle: side?.title ?? role.title,
    frozenDepartment: side?.department ?? role.departmentName,
    publishedAt: side?.publication?.at ?? "",
    canManage: !!manage,
    canSign: canSign(scope)
  };
}
export type ReviewDateRange = { start: string; end: string };

export async function internalRoleOverview(db: D1Database, scope: TenantScope, roleId: string, period?: ReviewDateRange | null, publishedOnly = false) {
  const role = await requireMapRole(db, scope, roleId, "internal");
  const pending = {
    summary: { reviewed: false, ready: 0, developing: 0 },
    succession: { assessed: false, nominees: 0, eligible: 0, ready: 0, openActions: 0 },
  };
  if (period === null) return pending;
  const dates = period ? [period.start, period.end] : [];
  const row = await db.prepare(`SELECT * FROM tm_review_periods WHERE account_group_id=? AND center_id=? AND department_id=?
    AND EXISTS(SELECT 1 FROM json_each(document,'$.roles') r WHERE json_extract(r.value,'$.id')=? ${publishedOnly ? "AND json_type(r.value,'$.publication')='object'" : ""})
    ${period ? "AND starts_on=? AND ends_on=?" : ""}
    ORDER BY ends_on DESC,id LIMIT 1`).bind(scope.accountGroupId, role.centerId, role.departmentId, roleId, ...dates).first<PeriodRow>();
  if (row) {
    const doc = await readStoredPeriod(db, scope.accountGroupId, row, roleId),
      side = doc.roles.find(r => r.id === roleId);
    if (!side) throw expectedHttpError("state_conflict");
    const nominated = entries(doc, side, await directory(db, scope, role)).filter(e => e.nomination);
    const eligible = nominated.filter(e => !e.conflict && (!e.hasPriority || e.priority));
    const ready = eligible.filter(({ nomination }) => nomination?.readiness === "ready" &&
      nomination.willingness === "yes" && Boolean(nomination.confirmedOn?.trim())).length;
    await checkRoleVersion(db, scope, role);
    return {
      summary: side.publication ? { reviewed: true, ready, developing: eligible.filter(e => e.nomination?.readiness === "developing").length } : pending.summary,
      succession: {
        assessed: true, nominees: nominated.length, eligible: eligible.length, ready,
        openActions: nominated.reduce((count, e) => count + e.nomination!.actions.filter(a => !a.signedAt).length, 0),
      },
    };
  }
  return pending;
}
export async function internalSummary(db: D1Database, scope: TenantScope, roleId: string, period?: ReviewDateRange | null) {
  return (await internalRoleOverview(db, scope, roleId, period, true)).summary;
}
async function previewImport<T>(db: D1Database, scope: TenantScope, b: Input, parse: (csv: string, people: Employee[]) => T[]) {
  const roleId = field(b, "roleId");
  await requireMapRole(db, scope, roleId, "internalManage");
  const v = await internalView(db, scope, roleId, field(b, "periodId"));
  if (v.published || !v.periods.some(period => period.id === v.periodId && period.attached)) throw expectedHttpError("state_conflict");
  const csv = field(b, "csv", true, 60000),
    rows = parse(csv, v.entries.map(e => e.employee));
  return {
    rows,
    version: v.version,
    token: await commandHash({
      group: scope.accountGroupId,
      roleId,
      periodId: v.periodId,
      version: v.version,
      csv,
      rows
    })
  };
}
export const internalPreview = (db: D1Database, scope: TenantScope, b: Input) => previewImport(db,scope,b,previewCsv);
export const internalAbilityPreview = (db: D1Database, scope: TenantScope, b: Input) => previewImport(db,scope,b,previewAbilityCsv);
