import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import {
  emptySuccessionRoster, readSuccessionRoster, successionGroupKeys,
  type SuccessionGroup, type SuccessionPerson, type SuccessionRosterView,
} from "../../lib/talent/successionRoster";
import type { TenantScope } from "../accountGroupTypes";
import { canonicalEmployeeRows } from "../employee/canonicalDirectory";
import { currentSuccessionRoster, currentSuccessionRosters, replaceSuccessionAssignments } from "../talentDevelopment/successionUnification";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { tenantTransactionCheck } from "../tenantTransactions";
import { mapRoleGuard, requireMapRole, type MapRole } from "./access";
import { command, text, version, type Data } from "./commands";

const savedRosterSql = `SELECT json_extract(snapshot_json,'$.successionRoster') roster FROM tm_role_versions
  WHERE account_group_id=? AND role_id=? AND version=?`;
const eligibleEmployees = canonicalEmployeeRows("active_roster");
const employeeFields = `e.id,e.name,e.employee_no employeeNo,e.position,o.label department`;
const employeeDirectory = `FROM ${eligibleEmployees} e LEFT JOIN forge_organization_options o
  ON o.account_group_id=e.account_group_id AND o.id=e.department_id AND o.kind='department'`;

export async function successionRosterForRole(db: D1Database, scope: TenantScope, roleId: string): Promise<SuccessionRosterView> {
  const role = await requireMapRole(db, scope, text(roleId), "internal");
  const row = await db.prepare(savedRosterSql).bind(scope.accountGroupId, role.id, role.version).first<{ roster: string }>();
  const current = await currentSuccessionRoster(db, scope.accountGroupId, role, readSuccessionRoster(row?.roster),
    managesTalentDevelopment(scope.effectiveRole));
  return { roleId: role.id, version: role.version, roster: current?.roster ?? null, recordedAt: current?.recordedAt ?? "" };
}

type RosterSummary = {
  successionRoster: Record<SuccessionGroup, number>;
  successionHighPotential?: Pick<SuccessionPerson, "id" | "name" | "employeeNo">[];
};

export async function listSuccessionRosterSummaries(db: D1Database, scope: TenantScope, roles: MapRole[], activeOnly = false) {
  const summaries = new Map<string, RosterSummary>();
  if (!roles.length) return summaries;
  const group = scope.accountGroupId;
  const rows = await db.prepare(`SELECT v.role_id id,json_extract(v.snapshot_json,'$.successionRoster') roster
    FROM tm_role_versions v JOIN json_each(?2) r ON v.role_id=r.value->>'id' AND v.version=r.value->>'version'
    WHERE v.account_group_id=?1 AND json_type(v.snapshot_json,'$.successionRoster')='object'`)
    .bind(group, JSON.stringify(roles.map(({ id, version }) => ({ id, version })))).all<{ id: string; roster: string }>();
  const saved = new Map(rows.results.map(row => [row.id, readSuccessionRoster(row.roster)]));
  const rosters = await currentSuccessionRosters(db, group, roles.map(role => ({ role, saved: saved.get(role.id) ?? null })),
    !activeOnly && managesTalentDevelopment(scope.effectiveRole));
  for (const [id, { roster }] of rosters) {
    const people = (key: SuccessionGroup) => activeOnly ? roster[key].filter(person => person.status === "active") : roster[key];
    const highPotential = people("highPotential");
    summaries.set(id, {
      successionRoster: { incumbents: people("incumbents").length, successors: people("successors").length, highPotential: highPotential.length },
      ...(activeOnly && { successionHighPotential: highPotential.map(({ id, name, employeeNo }) => ({ id, name, employeeNo })) }),
    });
  }
  return summaries;
}

export async function searchSuccessionPeople(db: D1Database, scope: TenantScope, roleId: string, term: string) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  await requireMapRole(db, scope, text(roleId), "internalManage");
  const search = text(term, 80, false).toLowerCase();
  const found = await db.prepare(`SELECT ${employeeFields} ${employeeDirectory}
    WHERE e.account_group_id=?
    AND (?='' OR instr(lower(e.name),?)>0 OR instr(lower(e.employee_no),?)>0 OR instr(lower(e.position),?)>0)
    ORDER BY e.name,e.employee_no,e.id LIMIT 50`).bind(scope.accountGroupId, search, search, search, search).all<SuccessionPerson>();
  return found.results.map(person => ({ ...person, department: person.department || "" }));
}

export async function saveSuccessionRoster(db: D1Database, scope: TenantScope, input: Data) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const roleId = text(input.roleId);
  const expected = version(input.version);
  const incoming = input.roster as Partial<Record<keyof ReturnType<typeof emptySuccessionRoster>, unknown>> | null;
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) throw expectedHttpError("invalid_request");
  const personIds = successionGroupKeys.map(key => {
    const ids = incoming[key];
    if (!Array.isArray(ids) || ids.length > 200) throw expectedHttpError("invalid_request");
    return ids.map(id => text(id));
  });
  const ids = personIds.flat();
  if (new Set(ids).size !== ids.length) throw new DomainError({
    status: 400, code: "SUCCESSION_PERSON_REPEATED", reasonCode: "succession_person_repeated",
    publicMessage: "同一位员工只能登记在一组人员中。",
  });
  const group = scope.accountGroupId;
  const access = mapRoleGuard(scope, roleId, "internalManage");
  return command(db, scope, "succession.save", input, access, async () => {
    const current = await requireMapRole(db, scope, roleId, "internalManage");
    if (current.version !== expected) throw expectedHttpError("state_conflict");
    const old = await db.prepare(savedRosterSql).bind(group, roleId, expected).first<{ roster: string }>();
    const retained = await currentSuccessionRoster(db, group, current, readSuccessionRoster(old?.roster));
    const people = new Map(retained ? Object.values(retained.roster).flat().map(person => [person.id, person]) : []);
    const found = ids.length ? (await db.prepare(`SELECT ${employeeFields} ${employeeDirectory}
      WHERE e.account_group_id=? AND e.id IN (SELECT value FROM json_each(?))`)
      .bind(group, JSON.stringify(ids)).all<SuccessionPerson>()).results : [];
    for (const employee of found) people.set(employee.id, { ...employee, department: employee.department || "" });
    if (ids.some(id => !people.has(id))) throw expectedHttpError("invalid_request");
    const roster = emptySuccessionRoster();
    successionGroupKeys.forEach((key, index) => { roster[key] = personIds[index].map(id => people.get(id)!); });
    const recordedAt = new Date().toISOString();
    const next = expected + 1;
    const snapshot = JSON.stringify({ roster, recordedAt });
    return { entity: { id: roleId, version: next }, required: [0, 1],
      checks: [tenantTransactionCheck(db, `(SELECT count(*) FROM ${eligibleEmployees} e WHERE e.account_group_id=?
        AND e.id IN (SELECT value FROM json_each(?)))=?`,
        group, JSON.stringify(found.map(employee => employee.id)), found.length)],
      statements: [
        db.prepare("UPDATE tm_roles SET version=?,updated_at=? WHERE account_group_id=? AND id=? AND version=?")
          .bind(next, recordedAt, group, roleId, expected),
        db.prepare(`INSERT INTO tm_role_versions(account_group_id,role_id,version,snapshot_json,actor_id,created_at)
          SELECT account_group_id,role_id,?,json_set(snapshot_json,'$.successionRoster',json(?)),?,? FROM tm_role_versions
          WHERE account_group_id=? AND role_id=? AND version=?`).bind(next, snapshot, scope.actorUserId, recordedAt, group, roleId, expected),
        ...replaceSuccessionAssignments(db, group, current, next, roster, scope.actorUserId, recordedAt),
      ],
    };
  });
}
