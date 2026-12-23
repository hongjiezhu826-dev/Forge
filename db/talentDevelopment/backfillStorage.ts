import { runTenantTransaction } from "../tenantTransactions";

export class BackfillTenant {
  changes = 0;
  constructor(readonly db: D1Database, readonly group: string) {}

  async write(statements: D1PreparedStatement[], checks: D1PreparedStatement[] = []) {
    // Each source mutation is atomic. Deletion may begin between any two batches.
    const results = await runTenantTransaction(this.db,
      { accountGroupId: this.group, systemJob: "talent-development-backfill" }, statements, { checks });
    this.changes += results.reduce((sum, row) => sum + row.meta.changes, 0);
  }
}

// Only the caller's SQL supplies the SELECT and identifiers. Cursor pages never bind a tenant-sized list.
export async function* sourceRows<T>(db: D1Database, query: string, bindings: unknown[], limit = 8) {
  let cursor = 0;
  while (true) {
    const { results } = await db.prepare(query + " AND rowid>? ORDER BY rowid LIMIT ?")
      .bind(...bindings, cursor, limit).all<T & { cursor: number }>();
    if (!results.length) return;
    yield* results;
    cursor = results[results.length - 1].cursor;
  }
}

export function sourceId(prefix: string, ...parts: (number | string)[]) {
  return prefix + ":" + JSON.stringify(parts);
}

export type NineBoxRow = {
  id: string; employee: string; period?: string; label?: string; performance: string; potential: string;
  performanceEvidence: unknown; potentialEvidence?: unknown; history?: unknown[];
  origin: "standalone_nine_box" | "review_period"; published?: string; by: string; at: string;
};

export function insertNineBox(t: BackfillTenant, row: NineBoxRow) {
  return t.db.prepare(`INSERT INTO talent_nine_box_assessments(account_group_id,id,employee_id,period_id,
    period_label,performance_band,potential_band,performance_evidence_json,potential_evidence_json,
    calibration_history_json,is_current,source_origin,published_at,updated_by,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,0,?,?,?,?) ON CONFLICT(account_group_id,id) DO NOTHING`)
    .bind(t.group, row.id, row.employee, row.period ?? "", row.label ?? "", row.performance, row.potential,
      JSON.stringify(row.performanceEvidence), JSON.stringify(row.potentialEvidence ?? {}), JSON.stringify(row.history ?? []),
      row.origin, row.published ?? "", row.by, row.at);
}

export type AssignmentRow = {
  id: string; role: string; employee: string; period?: string; group: string; readiness: string;
  willingness?: string; confirmed?: string; gap?: string; review?: string; priority?: boolean;
  archived?: boolean; by: string; at: string;
};

export function insertAssignment(t: BackfillTenant, a: AssignmentRow) {
  return t.db.prepare(`INSERT INTO tm_succession_assignments(account_group_id,id,role_id,employee_id,period_id,
    roster_group,readiness,willingness,willingness_confirmed_on,gap_summary,next_review_on,is_cross_department,
    is_priority_target,is_current,status,updated_by,updated_at)
    SELECT r.account_group_id,?,r.id,?,?,?,?,?,?,?,?,coalesce(e.center_id<>r.center_id OR e.department_id<>r.department_id,0),
      ?,0,CASE WHEN ? THEN 'archived' WHEN e.employment_status IN ('leave','terminated') THEN 'employee_inactive_alert'
      ELSE 'active' END,?,? FROM tm_roles r LEFT JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=?
    WHERE r.account_group_id=? AND r.id=? ON CONFLICT(account_group_id,id) DO NOTHING`)
    .bind(a.id, a.employee, a.period ?? "", a.group, a.readiness, a.willingness ?? "pending", a.confirmed ?? "",
      a.gap ?? "", a.review ?? "", Number(Boolean(a.priority)), Number(Boolean(a.archived)), a.by, a.at,
      a.employee, t.group, a.role);
}

export async function writePages(t: BackfillTenant, statements: D1PreparedStatement[], checks: D1PreparedStatement[] = []) {
  for (let i = 0; i < statements.length; i += 40) await t.write(statements.slice(i, i + 40), checks);
}

export async function electCurrent(t: BackfillTenant, table: "tm_succession_assignments" | "talent_nine_box_assessments") {
  const nine = table === "talent_nine_box_assessments";
  const time = "coalesce(nullif(published_at,''),updated_at)";
  const order = nine
    ? `unixepoch(${time}) DESC,(source_origin='review_period' AND published_at<>'') DESC,
       julianday(${time}) DESC,coalesce(json_extract(performance_evidence_json,'$.version'),0) DESC,id DESC`
    : `julianday(updated_at) DESC,(period_id<>'') DESC,
       CASE WHEN id GLOB 'roster:[[]*' THEN json_extract(substr(id,8),'$[1]') END DESC,id DESC`;
  let after = "";
  while (true) {
    const { results } = await t.db.prepare(`SELECT DISTINCT employee_id FROM ${table}
      WHERE account_group_id=? AND employee_id>? ORDER BY employee_id LIMIT 96`).bind(t.group, after).all<{ employee_id: string }>();
    if (!results.length) break;
    const employees = JSON.stringify(results.map(r => r.employee_id));
    const scope = "account_group_id=?1 AND employee_id IN (SELECT value FROM json_each(?2))";
    // A pending publication retains its evidence and correction history, but has no grade for the nine-box editor.
    const ranked = `WITH ranked AS (SELECT id,row_number() OVER(PARTITION BY employee_id${nine ? "" : ",role_id"}
      ORDER BY ${order}) AS ordinal FROM ${table} WHERE ${scope}${nine ? " AND (potential_band<>'' OR (performance_band<>'' AND json_extract(performance_evidence_json,'$.ability') IN (1,2,3)))" : ""})`;
    // Only change flags whose winner changed. Promotion and demotion share one D1 transaction.
    // Recheck the employee at promotion: their transfer/departure may have landed after the history was staged.
    const refresh = `,(is_cross_department,status)=(
      SELECT coalesce(e.center_id<>r.center_id OR e.department_id<>r.department_id,changing.is_cross_department),
        CASE WHEN changing.status='archived' THEN 'archived'
        WHEN e.employment_status IN ('leave','terminated') THEN 'employee_inactive_alert'
        WHEN e.id IS NULL THEN changing.status ELSE 'active' END
      FROM tm_roles r LEFT JOIN employee_records e ON e.account_group_id=r.account_group_id AND e.id=changing.employee_id
      WHERE r.account_group_id=changing.account_group_id AND r.id=changing.role_id)`;
    await t.write([0, 1].map(flag => t.db.prepare(`${ranked} UPDATE ${table} AS changing SET is_current=${flag}${flag && !nine ? refresh : ""}
      WHERE ${scope} AND is_current<>${flag} AND id ${flag ? "IN" : "NOT IN"} (SELECT id FROM ranked WHERE ordinal=1)`)
      .bind(t.group, employees)));
    after = results[results.length - 1].employee_id;
  }
}
