import type { TenantScope } from "../accountGroupTypes";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { roleStandardLabel } from "../../lib/qualificationRoleStandard";
import { selectRoleJd } from "../../lib/talent/roleJdExcerpt";
import { roleJdChoices } from "./roleJd";
import type { MapRole } from "./access";
import type { Assessment, Entry, PeriodRow, PeriodRole, Period } from "./internalTypes";

type StoredPeriod = Period & { separateEntries?: true };
type StoredEntry = { role_id: string; employee_id: string; ordinal: number; payload: string };

export async function snapshotPeriodRole(db: D1Database, group: string, role: MapRole, nextLevel: string): Promise<PeriodRole> {
  const jd = (await roleJdChoices(db, group, [{ positionId: role.orgPositionId }])).get(role.orgPositionId);
  const source = jd && selectRoleJd(jd.sources, jd.savedKey);
  const qualification = role.qualificationStandard;
  return {
    id: role.id,
    title: role.title,
    standard: source?.text ?? (qualification ? [roleStandardLabel(qualification), ...qualification.requirements].join("\n") : role.standard),
    department: role.departmentName,
    nextLevel,
    nominations: [],
    corrections: [],
  };
}

export async function readStoredPeriod(db: D1Database, group: string, row: PeriodRow, roleId?: string): Promise<Period> {
  const doc = JSON.parse(row.document) as StoredPeriod;
  if (!doc.separateEntries) return doc;
  // The parent version and its child records must describe the same committed review.
  const result = await db.prepare(`SELECT e.role_id,e.payload FROM tm_review_periods p
    LEFT JOIN tm_review_entries e ON e.account_group_id=p.account_group_id AND e.period_id=p.id
    ${roleId === undefined ? "" : "AND e.role_id IN ('',?)"}
    WHERE p.account_group_id=? AND p.id=? AND p.version=? ORDER BY e.role_id,e.ordinal`)
    .bind(...(roleId === undefined ? [] : [roleId]), group, row.id, row.version).all<{ role_id: string | null; payload: string | null }>();
  if (!result.results.length) throw expectedHttpError("state_conflict");
  const roles = new Map(doc.roles.map(role => [role.id, role]));
  for (const entry of result.results) {
    if (entry.payload === null) continue; // Empty left join.
    if (entry.role_id === null) throw expectedHttpError("state_conflict");
    if (!entry.role_id) doc.assessments.push(JSON.parse(entry.payload) as Assessment);
    else {
      const publication = roles.get(entry.role_id)?.publication;
      if (!publication) throw expectedHttpError("state_conflict");
      publication.entries.push(JSON.parse(entry.payload) as Entry);
    }
  }
  return doc;
}

export function updatePeriodStatement(db: D1Database, scope: TenantScope, row: PeriodRow, doc: Period) {
  const payload = JSON.stringify(doc);
  if (new TextEncoder().encode(payload).length > 1800000) throw expectedHttpError("payload_too_large");
  return db.prepare("UPDATE tm_review_periods SET document=?,version=version+1 WHERE account_group_id=? AND id=? AND version=?").bind(payload, scope.accountGroupId, row.id, row.version);
}

// Keep cross-role nominations and personal action projections in the period header. Only
// mutable assessments and newly published immutable snapshots need separate row writes.
export async function editStoredPeriod(db: D1Database, scope: TenantScope, row: PeriodRow, roleId: string) {
  const header = JSON.parse(row.document) as StoredPeriod;
  const doc = await readStoredPeriod(db, scope.accountGroupId, row, roleId);
  const previous = new Map(doc.assessments.map(a => [a.employeeId, JSON.stringify(a)]));
  const published = new Set(header.roles.filter(r => r.publication).map(r => r.id));
  function statements() {
    const records: StoredEntry[] = [];
    for (const a of doc.assessments) {
      const payload = JSON.stringify(a);
      if (!header.separateEntries || previous.get(a.employeeId) !== payload) {
        records.push({ role_id: "", employee_id: a.employeeId, ordinal: 0, payload });
      }
    }
    for (const role of doc.roles) {
      if (!role.publication || (header.separateEntries && published.has(role.id))) continue;
      for (const [ordinal, entry] of role.publication.entries.entries()) {
        records.push({ role_id: role.id, employee_id: entry.employee.id, ordinal, payload: JSON.stringify(entry) });
      }
    }
    const thin: StoredPeriod = {
      ...doc,
      separateEntries: true,
      assessments: [],
      roles: doc.roles.map(role => role.publication
        ? { ...role, publication: { ...role.publication, entries: [] } } : role)
    };
    const writes = [updatePeriodStatement(db, scope, row, thin)];
    // Bind modest JSON batches instead of a single period-sized SQL parameter.
    const encoder = new TextEncoder();
    let chunk: StoredEntry[] = [], bytes = 0;
    function flush() {
      if (!chunk.length) return;
      writes.push(db.prepare(`INSERT INTO tm_review_entries(account_group_id,period_id,role_id,employee_id,ordinal,payload)
        SELECT ?,?,json_extract(value,'$.role_id'),json_extract(value,'$.employee_id'),json_extract(value,'$.ordinal'),json_extract(value,'$.payload')
        FROM json_each(?) WHERE true ON CONFLICT(account_group_id,period_id,role_id,employee_id)
        DO UPDATE SET payload=excluded.payload WHERE excluded.role_id=''`)
        .bind(scope.accountGroupId, row.id, JSON.stringify(chunk)));
      chunk = [];
      bytes = 0;
    }
    for (const record of records) {
      const size = encoder.encode(JSON.stringify(record)).length;
      if (bytes + size > 120000) flush();
      chunk.push(record);
      bytes += size + 1;
    }
    flush();
    return writes;
  }
  return { doc, statements };
}
