import {
  emptySuccessionRoster, successionGroupKeys, type SuccessionGroup, type SuccessionPerson,
  type SuccessionRoster,
} from "../../lib/talent/successionRoster";
import type { MapRole } from "../talentMap/access";
import { employeeDirectoryRows } from "../employee/archiveRoster";

type SavedRoster = { roster: SuccessionRoster; recordedAt: string };
type Assignment = {
  roleId: string; id: string; rosterGroup: SuccessionGroup; status: string; updatedAt: string;
  name: string | null; employeeNo: string; position: string; department: string; crossDepartment: number;
};

export async function currentSuccessionRoster(
  db: D1Database, group: string, role: MapRole, saved: SavedRoster | null, includeUnavailable = true,
): Promise<SavedRoster | null> {
  const rosters = await currentSuccessionRosters(db, group, [{ role, saved }], includeUnavailable);
  return rosters.get(role.id) ?? null;
}

export async function currentSuccessionRosters(
  db: D1Database, group: string, entries: { role: MapRole; saved: SavedRoster | null }[], includeUnavailable: boolean,
) {
  const rosters = new Map<string, SavedRoster>();
  const input = entries.map(({ role, saved }) => {
    if (saved) rosters.set(role.id, { roster: emptySuccessionRoster(), recordedAt: saved.recordedAt });
    return {
      id: role.id, centerId: role.centerId, departmentId: role.departmentId, recordedAt: saved?.recordedAt ?? "",
      people: saved ? successionGroupKeys.flatMap(key => saved.roster[key].map(person => ({ id: person.id, key }))) : [],
    };
  });
  const { results } = await db.prepare(`WITH roles AS (
      SELECT value->>'id' id,value->>'centerId' center_id,value->>'departmentId' department_id,
        value->>'recordedAt' recorded_at,value->'people' people FROM json_each(?2)
    ), current AS (
      SELECT role_id,employee_id,roster_group,status,updated_at FROM tm_succession_assignments
      WHERE account_group_id=?1 AND role_id IN (SELECT id FROM roles) AND is_current=1
    ), legacy AS (
      SELECT r.id role_id,p.value->>'id' employee_id,p.value->>'key' roster_group,r.recorded_at,p.key ordinal
      FROM roles r,json_each(r.people) p
    ),
    chosen AS (
      SELECT * FROM current UNION ALL
      SELECT l.role_id,l.employee_id,l.roster_group,'active',l.recorded_at FROM legacy l
      WHERE NOT EXISTS(SELECT 1 FROM current c WHERE c.role_id=l.role_id)
    )
    SELECT a.role_id roleId,a.employee_id id,a.roster_group rosterGroup,
      CASE WHEN a.status='active' AND e.employment_status IN ('leave','terminated')
        THEN 'employee_inactive_alert' ELSE a.status END status,a.updated_at updatedAt,
      e.name,e.employee_no employeeNo,e.position,coalesce(d.label,e.department_name,'') department,
      (e.center_id<>r.center_id OR e.department_id<>r.department_id) crossDepartment
    FROM chosen a JOIN roles r ON r.id=a.role_id
    LEFT JOIN ${employeeDirectoryRows("archive")} e ON e.account_group_id=?1 AND e.id=a.employee_id
      AND (?3 OR (e.status='active' AND e.deleted_at='' AND e.employment_status IN ('active','probation','leave','terminated')))
    LEFT JOIN forge_organization_options d ON d.account_group_id=e.account_group_id AND d.id=e.department_id AND d.kind='department'
    LEFT JOIN legacy l ON l.role_id=a.role_id AND l.employee_id=a.employee_id
    ORDER BY a.role_id,l.ordinal IS NULL,l.ordinal,e.name,a.employee_id`)
    .bind(group, JSON.stringify(input), Number(includeUnavailable)).all<Assignment>();
  for (const row of results) {
    let current = rosters.get(row.roleId);
    if (!current) {
      current = { roster: emptySuccessionRoster(), recordedAt: "" };
      rosters.set(row.roleId, current);
    }
    if (row.updatedAt > current.recordedAt) current.recordedAt = row.updatedAt;
    if (row.status === "archived" || row.name === null) continue;
    current.roster[row.rosterGroup].push({
      id: row.id, name: row.name, employeeNo: row.employeeNo, position: row.position, department: row.department,
      isCrossDepartment: Boolean(row.crossDepartment), status: row.status as SuccessionPerson["status"],
    });
  }
  return rosters;
}

export function replaceSuccessionAssignments(
  db: D1Database, group: string, role: MapRole, next: number, roster: SuccessionRoster,
  actor: string, recordedAt: string,
) {
  const people = successionGroupKeys.flatMap(key => roster[key].map(person => ({ employeeId: person.id, key })));
  const bindings = [group, role.id, next, JSON.stringify(people), actor, recordedAt];
  const rowId = "'roster:' || json_array(?2,cast(?3 AS INTEGER),incoming.employee_id)";
  return [
    // Stage the new revision as history so prior readiness, willingness and review details can be copied.
    db.prepare(`WITH prior AS (
        SELECT * FROM tm_succession_assignments WHERE account_group_id=?1 AND role_id=?2 AND is_current=1
      ), selected AS (
        SELECT value->>'employeeId' employee_id,value->>'key' roster_group FROM json_each(?4)
      ), incoming AS (
        SELECT *,0 removed FROM selected UNION ALL
        SELECT employee_id,roster_group,1 FROM prior WHERE status<>'archived'
          AND employee_id NOT IN (SELECT employee_id FROM selected)
      )
      INSERT INTO tm_succession_assignments(account_group_id,id,role_id,employee_id,roster_group,readiness,
        willingness,willingness_confirmed_on,gap_summary,next_review_on,is_cross_department,is_priority_target,
        is_current,status,updated_by,updated_at)
      SELECT ?1,${rowId},?2,incoming.employee_id,incoming.roster_group,
        coalesce(p.readiness,CASE WHEN incoming.roster_group='highPotential' THEN 'developing' ELSE 'ready' END),
        coalesce(p.willingness,'pending'),coalesce(p.willingness_confirmed_on,''),coalesce(p.gap_summary,''),
        coalesce(p.next_review_on,''),(e.center_id<>?7 OR e.department_id<>?8),coalesce(p.is_priority_target,0),0,
        CASE WHEN incoming.removed THEN 'archived'
          WHEN e.employment_status IN ('leave','terminated') THEN 'employee_inactive_alert' ELSE 'active' END,?5,?6
      FROM incoming JOIN employee_records e ON e.account_group_id=?1 AND e.id=incoming.employee_id
      LEFT JOIN prior p ON p.employee_id=incoming.employee_id`).bind(...bindings, role.centerId, role.departmentId),
    db.prepare(`UPDATE tm_succession_assignments AS old SET is_current=0
      WHERE old.account_group_id=?1 AND old.role_id=?2 AND old.is_current=1
        AND EXISTS(SELECT 1 FROM tm_succession_assignments incoming WHERE incoming.account_group_id=?1
          AND incoming.id='roster:' || json_array(?2,cast(?3 AS INTEGER),old.employee_id))`).bind(group, role.id, next),
    db.prepare(`UPDATE tm_succession_assignments SET is_current=1 WHERE account_group_id=?1 AND role_id=?2
      AND id='roster:' || json_array(?2,cast(?3 AS INTEGER),employee_id)`).bind(group, role.id, next),
  ];
}
