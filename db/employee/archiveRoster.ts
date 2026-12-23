export type EmployeeDirectory = "archive" | "master";

// An enabled source with no current members is an empty archive. Workflow references still use employee_records.
const archiveEmployees = `(SELECT e.*,m.source_employee_no AS roster_employee_no,m.source_number_verified AS roster_number_verified
  FROM employee_records e
  LEFT JOIN employee_archive_roster_sources s ON s.account_group_id=e.account_group_id AND s.enabled=1
  LEFT JOIN employee_archive_roster_members m ON m.account_group_id=s.account_group_id
    AND m.source_key=s.source_key AND m.employee_id=e.id AND m.in_scope=1
  WHERE s.account_group_id IS NULL OR m.employee_id IS NOT NULL)`;

export function employeeDirectoryRows(directory: EmployeeDirectory) {
  return directory === "archive" ? archiveEmployees : "employee_records";
}

export const enabledArchiveSource = "SELECT 1 FROM employee_archive_roster_sources WHERE account_group_id=? AND enabled=1";

export async function employeeDirectorySettings(db: D1Database, group: string, requested: EmployeeDirectory) {
  if (requested === "archive") {
    // Older installations have neither roster table. A partial migration must fail closed.
    const schema = await db.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type='table'
      AND name IN ('employee_archive_roster_sources','employee_archive_roster_members')`).first<number>("n");
    if (schema === 2) {
      const managed = Boolean(await db.prepare(enabledArchiveSource).bind(group).first());
      return { directory: requested, managed };
    }
    if (schema !== 0) throw new Error("Incomplete employee archive roster schema");
  }
  return { directory: "master" as const, managed: false };
}
