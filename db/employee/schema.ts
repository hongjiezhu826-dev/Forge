const CREATE_EMPLOYEES_SQL = `
  CREATE TABLE IF NOT EXISTS employee_records (
    id TEXT PRIMARY KEY NOT NULL, employee_no TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
    center_id TEXT NOT NULL DEFAULT '', center_name TEXT NOT NULL DEFAULT '', department_id TEXT NOT NULL DEFAULT '', department_name TEXT NOT NULL DEFAULT '',
    position TEXT NOT NULL DEFAULT '', job_level TEXT NOT NULL DEFAULT '', hire_date TEXT NOT NULL DEFAULT '', employment_status TEXT NOT NULL DEFAULT 'active',
    current_salary INTEGER, salary_currency TEXT NOT NULL DEFAULT 'CNY', fixed_salary INTEGER, performance_salary INTEGER, has_commission INTEGER NOT NULL DEFAULT 0,
    salary_standard TEXT NOT NULL DEFAULT '', current_job_grade TEXT NOT NULL DEFAULT '', qualification_level TEXT NOT NULL DEFAULT '', qualification_result TEXT NOT NULL DEFAULT '',
    qualification_history_payload TEXT NOT NULL DEFAULT '[]', qualification_materials_payload TEXT NOT NULL DEFAULT '[]', idp_plan_payload TEXT NOT NULL DEFAULT '{}', idp_progress INTEGER NOT NULL DEFAULT 0,
    performance_history_payload TEXT NOT NULL DEFAULT '[]', talent_review_payload TEXT NOT NULL DEFAULT '[]', source_candidate_id TEXT NOT NULL DEFAULT '', source_application_id TEXT NOT NULL DEFAULT '',
    qualification_employee_id TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active', deleted_at TEXT NOT NULL DEFAULT '', deleted_by TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
  )`;
const CREATE_CHANGE_REQUESTS_SQL = `CREATE TABLE IF NOT EXISTS employee_change_requests (
  id TEXT PRIMARY KEY NOT NULL, employee_id TEXT NOT NULL, requested_by TEXT NOT NULL, requestor_role TEXT NOT NULL, business_unit_scope TEXT NOT NULL DEFAULT '', base_version INTEGER NOT NULL,
  patch_payload TEXT NOT NULL DEFAULT '{}', reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', reviewed_by TEXT NOT NULL DEFAULT '', reviewed_at TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;
const CREATE_AUDIT_SQL = `CREATE TABLE IF NOT EXISTS employee_audit_events (
  id TEXT PRIMARY KEY NOT NULL, employee_id TEXT NOT NULL, actor_username TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', before_snapshot TEXT NOT NULL DEFAULT '{}', after_snapshot TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL)`;
const CREATE_HRBP_SCOPES_SQL = `CREATE TABLE IF NOT EXISTS employee_hrbp_scopes (
  id TEXT PRIMARY KEY NOT NULL, username TEXT NOT NULL, center_id TEXT NOT NULL, department_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', assigned_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;
const CREATE_MANAGER_SCOPES_SQL = `CREATE TABLE IF NOT EXISTS employee_manager_scopes (
  id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, username_snapshot TEXT NOT NULL DEFAULT '', center_id TEXT NOT NULL, department_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', assigned_by_user_id TEXT NOT NULL, assigned_by_username TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;
const CREATE_ORGANIZATION_OPTIONS_SQL = `CREATE TABLE IF NOT EXISTS forge_organization_options (
  id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, center_id TEXT NOT NULL DEFAULT '', department_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', sort_order INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`;
const INDEX_STATEMENTS = [
  "CREATE UNIQUE INDEX IF NOT EXISTS employee_records_employee_no_idx ON employee_records(employee_no) WHERE employee_no <> ''",
  "CREATE UNIQUE INDEX IF NOT EXISTS employee_records_candidate_idx ON employee_records(source_candidate_id) WHERE source_candidate_id <> ''",
  "CREATE UNIQUE INDEX IF NOT EXISTS employee_records_application_idx ON employee_records(source_application_id) WHERE source_application_id <> ''",
  "CREATE UNIQUE INDEX IF NOT EXISTS employee_records_qualification_idx ON employee_records(qualification_employee_id) WHERE qualification_employee_id <> ''",
  "CREATE INDEX IF NOT EXISTS employee_records_org_idx ON employee_records(status,center_name,department_name,name)",
  "CREATE INDEX IF NOT EXISTS employee_records_grade_idx ON employee_records(current_job_grade,qualification_level,status)",
  "CREATE INDEX IF NOT EXISTS employee_change_requests_status_idx ON employee_change_requests(status,created_at)",
  "CREATE INDEX IF NOT EXISTS employee_change_requests_employee_idx ON employee_change_requests(employee_id,status,created_at)",
  "CREATE INDEX IF NOT EXISTS employee_audit_events_employee_idx ON employee_audit_events(employee_id,created_at)",
  "CREATE UNIQUE INDEX IF NOT EXISTS employee_hrbp_scope_unique_idx ON employee_hrbp_scopes(username,center_id,department_id)",
  "CREATE INDEX IF NOT EXISTS employee_hrbp_scope_user_idx ON employee_hrbp_scopes(username,status,department_id)",
  "CREATE INDEX IF NOT EXISTS employee_hrbp_scope_org_idx ON employee_hrbp_scopes(center_id,department_id,status)",
  "CREATE UNIQUE INDEX IF NOT EXISTS employee_manager_scope_unique_idx ON employee_manager_scopes(user_id,center_id,department_id)",
  "CREATE INDEX IF NOT EXISTS employee_manager_scope_user_idx ON employee_manager_scopes(user_id,status,department_id)",
  "CREATE INDEX IF NOT EXISTS employee_manager_scope_org_idx ON employee_manager_scopes(center_id,department_id,status)",
] as const;
const EMPLOYEE_LEVEL_INDEX_SQL = "CREATE INDEX IF NOT EXISTS employee_records_level_idx ON employee_records(job_level,status)";
const initializationByDatabase = new WeakMap<object, Promise<void>>();

export async function ensureEmployeeSchema(database: D1Database): Promise<D1Database> {
  let initialization = initializationByDatabase.get(database as object);
  if (!initialization) {
    initialization = database.batch([
      database.prepare(CREATE_EMPLOYEES_SQL), database.prepare(CREATE_CHANGE_REQUESTS_SQL), database.prepare(CREATE_AUDIT_SQL), database.prepare(CREATE_HRBP_SCOPES_SQL), database.prepare(CREATE_MANAGER_SCOPES_SQL), database.prepare(CREATE_ORGANIZATION_OPTIONS_SQL), ...INDEX_STATEMENTS.map((statement) => database.prepare(statement)),
    ]).then(async () => {
      const columns = await database.prepare("PRAGMA table_info(employee_records)").all<{ name: string }>();
      const names = new Set((columns.results ?? []).map((column) => column.name));
      if (!names.has("job_level")) await database.prepare("ALTER TABLE employee_records ADD COLUMN job_level TEXT NOT NULL DEFAULT ''").run();
      if (!names.has("fixed_salary")) await database.prepare("ALTER TABLE employee_records ADD COLUMN fixed_salary INTEGER").run();
      if (!names.has("performance_salary")) await database.prepare("ALTER TABLE employee_records ADD COLUMN performance_salary INTEGER").run();
      if (!names.has("has_commission")) await database.prepare("ALTER TABLE employee_records ADD COLUMN has_commission INTEGER NOT NULL DEFAULT 0").run();
      await database.prepare(EMPLOYEE_LEVEL_INDEX_SQL).run();
    }).catch((error: unknown) => { initializationByDatabase.delete(database as object); throw error; });
    initializationByDatabase.set(database as object, initialization);
  }
  await initialization;
  return database;
}
