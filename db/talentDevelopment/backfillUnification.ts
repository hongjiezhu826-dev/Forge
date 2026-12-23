import type { SuccessionGroup, SuccessionRoster } from "../../lib/talent/successionRoster";
import { successionGroupKeys } from "../../lib/talent/successionRoster";
import type { NineBoxAssessment } from "../talentMap/nineBox";
import type { Assessment, Entry, Period, PeriodRole, PeriodRow } from "../talentMap/internalTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import { importQualificationPlans, importSuccessionPlan } from "./backfillPlans";
import { BackfillTenant, electCurrent, insertAssignment, insertNineBox, sourceId, sourceRows, writePages,
  type AssignmentRow } from "./backfillStorage";

async function standalone(t: BackfillTenant) {
  type Row = { id: string; version: number; talent_review_payload: string };
  for await (const row of sourceRows<Row>(t.db, `SELECT rowid cursor,id,version,talent_review_payload FROM employee_records
    WHERE account_group_id=? AND json_valid(talent_review_payload) AND talent_review_payload<>'[]'`, [t.group])) {
    const document: unknown = JSON.parse(row.talent_review_payload);
    const statements: D1PreparedStatement[] = [];
    const versions = new Set<number>();
    for (const [ordinal, item] of (Array.isArray(document) ? document : [document]).entries()) {
      if (item?.source !== "nine_box") continue; // Employee files also contain unrelated talent profile publications.
      const a = item as NineBoxAssessment & { updatedAt?: string };
      const duplicate = versions.has(a.version);
      versions.add(a.version);
      statements.push(insertNineBox(t, {
        id: sourceId("nine_box", row.id, a.version, ...(duplicate ? [ordinal] : [])), employee: row.id,
        performance: String(a.performance ?? ""), potential: String(a.potential ?? ""), performanceEvidence: a,
        origin: "standalone_nine_box", by: a.recordedBy, at: a.updatedAt ?? a.recordedAt,
      }));
    }
    await writePages(t, statements, [tenantTransactionCheck(t.db,
      "EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=? AND version=?)", t.group, row.id, row.version)]);
  }
}

async function rosters(t: BackfillTenant) {
  type Source = { role_id: string; version: number; snapshot: string; actor_id: string };
  type Snapshot = { roster: SuccessionRoster; recordedAt: string };
  let previous = "";
  let members = new Map<string, SuccessionGroup>();
  // A role version can carry its predecessor's roster unchanged through a JD or standard edit.
  // Use the first version containing each roster save, matching the ID used by the live dual writer.
  let role = "", version = 0;
  while (true) {
    const page = await t.db.prepare(`SELECT role_id,version,actor_id,json_extract(snapshot_json,'$.successionRoster') snapshot
      FROM tm_role_versions WHERE account_group_id=? AND (role_id,version)>(?,?)
      AND json_type(snapshot_json,'$.successionRoster')='object' ORDER BY role_id,version LIMIT 8`)
      .bind(t.group, role, version).all<Source>();
    if (!page.results.length) return;
    for (const row of page.results) {
      if (role !== row.role_id) { previous = ""; members.clear(); }
      role = row.role_id;
      version = row.version;
      if (previous === row.snapshot) continue;
      const { roster, recordedAt } = JSON.parse(row.snapshot) as Snapshot;
      const current = new Map<string, SuccessionGroup>();
      for (const key of successionGroupKeys) for (const employee of roster[key]) current.set(employee.id, key);
      const writes: D1PreparedStatement[] = [];
      function assignment(employee: string, group: SuccessionGroup, archived: boolean) {
        return insertAssignment(t, { id: sourceId("roster", role, version, employee), employee, role, group,
          archived, readiness: group === "highPotential" ? "developing" : "ready", by: row.actor_id, at: recordedAt });
      }
      for (const [employee, group] of current) writes.push(assignment(employee, group, false));
      for (const [employee, group] of members) {
        if (!current.has(employee)) writes.push(assignment(employee, group, true));
      }
      await writePages(t, writes);
      members = current;
      previous = row.snapshot;
    }
  }
}

async function* periodEntries<T>(t: BackfillTenant, row: PeriodRow, roleId: string, inline: T[], split?: boolean) {
  yield* inline;
  if (!split) return;
  for await (const e of sourceRows<{ payload: string }>(t.db, `SELECT rowid cursor,payload FROM tm_review_entries
    WHERE account_group_id=? AND period_id=? AND role_id=?`, [t.group, row.id, roleId])) yield JSON.parse(e.payload) as T;
}

function periodAssessment(t: BackfillTenant, row: PeriodRow, roleId: string, a: Assessment, by: string,
  at: string, event: string, published: boolean, bands: Pick<Period, "potentialBands" | "performanceBands">) {
  return insertNineBox(t, { id: sourceId("review", row.id, roleId, a.employeeId, event), employee: a.employeeId,
    period: row.id, label: row.starts_on + " 至 " + row.ends_on, performance: String(a.grade?.[0] ?? ""),
    potential: String(a.grade?.[1] ?? ""), performanceEvidence: { ...a.performance, material: a.material,
      initial: a.initial, skills: a.skills, owner: a.owner, due: a.due, bands: bands.performanceBands },
    potentialEvidence: { ...a.potential, bands: bands.potentialBands }, history: a.history, origin: "review_period",
    published: published ? at : "", by, at });
}

async function publishedEntries(t: BackfillTenant, row: PeriodRow, side: PeriodRole, split: boolean | undefined,
  checks: D1PreparedStatement[]) {
  const p = side.publication;
  if (!p) return;
  for await (const entry of periodEntries<Entry>(t, row, side.id, p.entries, split)) {
    let a = entry.assessment;
    if (!a) continue;
    const writes = [periodAssessment(t, row, side.id, a, p.by, p.at, "0", true, p)];
    for (const [index, correction] of side.corrections.entries()) {
      if (correction.employeeId !== a.employeeId) continue;
      const { revision, supplement } = correction;
      a = { ...(supplement ?? a), grade: revision.after, history: [...a.history, revision] };
      writes.push(periodAssessment(t, row, side.id, a, revision.by, revision.at, "1-" + String(index).padStart(9, "0"), true, p));
    }
    await writePages(t, writes, checks);
  }
}

function latest(dates: string[]) {
  return dates.filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

async function nominationRevision(t: BackfillTenant, row: AssignmentRow) {
  // An unrelated period edit advances the same version counter. Only preserve a new revision when the
  // employee's nomination facts changed. Later changes to the action evidence alone do not duplicate the nomination.
  const stored = await t.db.prepare(`SELECT json_array(readiness,willingness,willingness_confirmed_on,gap_summary,
    next_review_on,is_priority_target,updated_at,updated_by) AS facts FROM tm_succession_assignments
    WHERE account_group_id=? AND role_id=? AND employee_id=? AND period_id=? AND id LIKE 'nomination:%'
    ORDER BY id DESC LIMIT 1`).bind(t.group, row.role, row.employee, row.period).first<string>("facts");
  const facts = [row.readiness, row.willingness, row.confirmed, row.gap, row.review, Number(row.priority), row.at, row.by];
  return stored === JSON.stringify(facts) ? [] : [insertAssignment(t, row)];
}

async function periods(t: BackfillTenant) {
  for await (const row of sourceRows<PeriodRow>(t.db, "SELECT rowid cursor,* FROM tm_review_periods WHERE account_group_id=?", [t.group], 1)) {
    const doc = JSON.parse(row.document) as Period & { separateEntries?: boolean };
    const checks = [tenantTransactionCheck(t.db,
      "EXISTS(SELECT 1 FROM tm_review_periods WHERE account_group_id=? AND id=? AND version=?)", t.group, row.id, row.version)];
    // An unpublished calibration is an assessment in its own right. Published entries carry their frozen history.
    if (doc.roles.some(side => !side.publication)) {
      for await (const a of periodEntries<Assessment>(t, row, "", doc.assessments, doc.separateEntries)) {
        const calibration = a.history.findLast(event => event.op === "calibrate");
        if (calibration) await t.write([periodAssessment(t, row, "", a, calibration.by, calibration.at,
          "calibrated-" + calibration.at, false, doc)], checks);
      }
    }
    for (const side of doc.roles) {
      await publishedEntries(t, row, side, doc.separateEntries, checks);
      const roleChecks = [...checks, tenantTransactionCheck(t.db,
        "EXISTS(SELECT 1 FROM tm_roles WHERE account_group_id=? AND id=?)", t.group, side.id)];
      for (const n of side.nominations) {
        const candidates = doc.roles.filter(r => r.nominations.some(person => person.employeeId === n.employeeId)).map(r => r.id).sort();
        const priority = doc.priorities.findLast(p => p.employeeId === n.employeeId && JSON.stringify(p.candidates) === JSON.stringify(candidates));
        const at = latest([side.publication?.at ?? "", side.confirmed?.at ?? "", n.confirmedOn, priority?.at ?? "",
          ...n.actions.flatMap(a => [a.signedAt, ...(a.reviewerChanges ?? []).map(change => change.at)])]) ?? row.starts_on;
        const actor = side.publication?.by ?? side.confirmed?.by ?? "";
        const assignments = await nominationRevision(t, { id: sourceId("nomination", row.id, side.id, n.employeeId, String(row.version).padStart(12, "0")),
          employee: n.employeeId, role: side.id, period: row.id, group: "successors",
          readiness: n.readiness === "pending" ? "developing" : n.readiness, willingness: n.willingness,
          confirmed: n.confirmedOn, gap: n.gap, review: n.reviewOn, priority: priority?.roleId === side.id, by: actor, at });
        const plan = n.actions.length ? await importSuccessionPlan(t, row, side, n, actor, at) : [];
        if (assignments.length || plan.length) await t.write([...assignments, ...plan], roleChecks);
      }
    }
  }
}

export async function backfillTalentDevelopmentUnification(db: D1Database) {
  let tenants = 0, changes = 0;
  const groups = sourceRows<{ id: string }>(db, `SELECT rowid cursor,id FROM account_groups g
    WHERE status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`, []);
  for await (const { id } of groups) {
    const tenant = new BackfillTenant(db, id);
    await standalone(tenant);
    await rosters(tenant);
    await periods(tenant);
    await importQualificationPlans(tenant);
    await electCurrent(tenant, "talent_nine_box_assessments");
    await electCurrent(tenant, "tm_succession_assignments");
    changes += tenant.changes;
    tenants++;
  }
  return { tenants, changes };
}
