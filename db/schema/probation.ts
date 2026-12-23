import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { accountGroups, forgeUsers } from "./core.ts";
import { employeeRecords } from "./employee.ts";

// 组织目录与花名册接入

export const probationOrgAccounts = sqliteTable("probation_org_accounts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  personId: text("person_id").notNull(),
  userId: text("user_id").notNull().references(() => forgeUsers.id, { onDelete: "cascade" }),
  bindingId: text("binding_id").notNull(),
  hrApp: text("hr_app").notNull(),
  webApp: text("web_app").notNull(),
  tenantKey: text("tenant_key").notNull(),
  hrOpenId: text("hr_open_id").notNull(),
  webOpenId: text("web_open_id").notNull().default(""),
  unionId: text("union_id").notNull(),
  tenantUserId: text("tenant_user_id").notNull().default(""),
  assignedBy: text("assigned_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.personId] }),
  unique().on(table.accountGroupId, table.userId),
  unique().on(table.hrApp, table.tenantKey, table.hrOpenId),
  unique().on(table.webApp, table.tenantKey, table.unionId),
  check("probation_org_accounts_union_id_check", sql`${table.unionId}<>''`),
  uniqueIndex("probation_org_account_tenant_user").on(table.hrApp, table.tenantKey, table.tenantUserId)
    .where(sql`${table.tenantUserId}<>''`),
  uniqueIndex("probation_org_account_web_open").on(table.webApp, table.tenantKey, table.webOpenId)
    .where(sql`${table.webOpenId}<>''`),
]);

export const probationOrgDepartments = sqliteTable("probation_org_departments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  parentId: text("parent_id").notNull().default(""),
  name: text("name").notNull().default(""),
  leaderId: text("leader_id").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  observedAt: integer("observed_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("probation_org_departments_id_check", sql`length(${table.id})=64 AND ${table.id} NOT GLOB '*[^0-9a-f]*'`),
]);

export const probationOrgPeople = sqliteTable("probation_org_people", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  hrApp: text("hr_app").notNull(),
  webApp: text("web_app").notNull(),
  tenantKey: text("tenant_key").notNull(),
  hrOpenId: text("hr_open_id").notNull(),
  unionId: text("union_id").notNull().default(""),
  tenantUserId: text("tenant_user_id").notNull().default(""),
  name: text("name").notNull().default(""),
  leaderId: text("leader_id").notNull().default(""),
  departmentIdsJson: text("department_ids_json").notNull().default("[]"),
  observedAt: integer("observed_at").notNull(),
  staffStatus: text("staff_status").notNull().default("unknown"),
  staffEvidence: text("staff_evidence").notNull().default(""),
  statusVisible: integer("status_visible").notNull().default(0),
  phoneHash: text("phone_hash").notNull().default(""),
  enterpriseEmail: text("enterprise_email").notNull().default(""),
  archiveSourceId: text("archive_source_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.hrOpenId),
  check("probation_org_people_id_check", sql`length(${table.id})=64 AND ${table.id} NOT GLOB '*[^0-9a-f]*'`),
  check(
    "probation_org_people_department_ids_json_check",
    sql`json_valid(${table.departmentIdsJson}) AND json_type(${table.departmentIdsJson})='array'`,
  ),
  check(
    "probation_org_people_staff_status_check",
    sql`${table.staffStatus} IN ('unknown','employed','blocked','review')`,
  ),
  check("probation_org_people_status_visible_check", sql`${table.statusVisible} IN (0,1)`),
  uniqueIndex("probation_org_people_union").on(table.accountGroupId, table.unionId).where(sql`${table.unionId}<>''`),
  uniqueIndex("probation_org_people_user").on(table.accountGroupId, table.tenantUserId)
    .where(sql`${table.tenantUserId}<>''`),
]);

export const probationOrgState = sqliteTable("probation_org_state", {
  accountGroupId: text("account_group_id").primaryKey().references(() => accountGroups.id),
  hrApp: text("hr_app").notNull(),
  webApp: text("web_app").notNull(),
  tenantKey: text("tenant_key").notNull(),
  observedAt: integer("observed_at").notNull(),
  staffObservedAt: integer("staff_observed_at").notNull().default(0),
});

export const probationRosterCandidates = sqliteTable("probation_roster_candidates", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  sourceId: text("source_id").notNull(),
  employeeNo: text("employee_no").notNull(),
  name: text("name").notNull(),
  aliasesJson: text("aliases_json").notNull().default("[]"),
  departmentPath: text("department_path").notNull().default(""),
  centerLabel: text("center_label").notNull().default(""),
  departmentLabel: text("department_label").notNull().default(""),
  position: text("position").notNull().default(""),
  hireDate: text("hire_date").notNull().default(""),
  webApp: text("web_app").notNull(),
  hrApp: text("hr_app").notNull(),
  tenantKey: text("tenant_key").notNull(),
  webOpenId: text("web_open_id").notNull().default(""),
  hrOpenId: text("hr_open_id").notNull().default(""),
  unionId: text("union_id").notNull().default(""),
  observedAt: integer("observed_at").notNull(),
  conflict: integer("conflict").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.sourceId] }),
  check("probation_roster_candidates_aliases_json_check", sql`json_valid(${table.aliasesJson})`),
  check("probation_roster_candidates_conflict_check", sql`${table.conflict} IN (0,1)`),
  index("recruitment_roster_hr_open").on(table.tenantKey, table.hrApp, table.hrOpenId),
  index("recruitment_roster_union").on(table.tenantKey, table.hrApp, table.unionId),
  index("recruitment_roster_web_open").on(table.tenantKey, table.webApp, table.webOpenId),
]);

export const probationRosterLinks = sqliteTable("probation_roster_links", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  sourceId: text("source_id").notNull(),
  employeeId: text("employee_id").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.sourceId] }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  unique().on(table.accountGroupId, table.employeeId),
]);

// 试用期流程、材料与通知

export const probationBotBindings = sqliteTable("probation_bot_bindings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  appId: text("app_id").notNull(),
  tenantKey: text("tenant_key").notNull(),
  userId: text("user_id").notNull(),
  bindingId: text("binding_id").notNull(),
  openId: text("open_id"),
  codeHash: text("code_hash"),
  expiresAt: text("expires_at"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.appId, table.tenantKey, table.userId] }),
  unique().on(table.accountGroupId, table.appId, table.tenantKey, table.openId),
  unique().on(table.accountGroupId, table.appId, table.tenantKey, table.codeHash),
  check(
    "probation_bot_bindings_check",
    sql`(${table.codeHash} IS NULL) = (${table.expiresAt} IS NULL) AND (${table.openId} IS NOT NULL OR ${table.codeHash} IS NOT NULL)`,
  ),
]);

export const probationBotDeliveries = sqliteTable("probation_bot_deliveries", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  caseId: text("case_id").notNull(),
  taskKey: text("task_key").notNull(),
  assigneeId: text("assignee_id").notNull(),
  kind: text("kind").notNull(),
  dueOn: text("due_on").notNull(),
  active: integer("active").notNull().default(1),
  status: text("status").notNull().default("pending"),
  createdAt: integer("created_at").notNull(),
  availableAt: integer("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: integer("lease_until").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  destinationBinding: text("destination_binding").notNull().default(""),
  firstSendAt: integer("first_send_at").notNull().default(0),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.caseId],
    foreignColumns: [probationCases.accountGroupId, probationCases.id],
  }).onDelete("cascade"),
  check("probation_bot_deliveries_kind_check", sql`${table.kind} IN ('assigned','near','due')`),
  check("probation_bot_deliveries_active_check", sql`${table.active} IN (0,1)`),
  check(
    "probation_bot_deliveries_status_check",
    sql`${table.status} IN ('pending','sending','sent','cancelled','expired','failed','uncertain')`,
  ),
  uniqueIndex("probation_bot_current_task").on(
    table.accountGroupId,
    table.caseId,
    table.taskKey,
    table.assigneeId,
    table.kind,
  ).where(sql`${table.active}=1`),
  index("probation_bot_queue").on(table.accountGroupId, table.active, table.status, table.availableAt),
]);

export const probationCases = sqliteTable("probation_cases", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  employeeId: text("employee_id").notNull(),
  employeeUserId: text("employee_user_id").notNull(),
  bindingVersion: integer("binding_version").notNull(),
  managerId: text("manager_id").notNull(),
  approverId: text("approver_id").notNull(),
  revision: integer("revision").notNull(),
  stage: text("stage").notNull(),
  endsOn: text("ends_on").notNull(),
  recordJson: text("record_json").notNull(),
  deletedAt: text("deleted_at"),
  deletedBy: text("deleted_by"),
  deletedByName: text("deleted_by_name"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("probation_cases_binding_version_check", sql`${table.bindingVersion}>0`),
  check("probation_cases_record_json_check", sql`json_valid(${table.recordJson})`),
  check(
    "probation_cases_deleted_by_name_check",
    sql`(${table.deletedAt} IS NULL AND ${table.deletedBy} IS NULL AND ${table.deletedByName} IS NULL)
      OR (${table.deletedAt} IS NOT NULL AND ${table.deletedBy} IS NOT NULL AND ${table.deletedByName} IS NOT NULL)`,
  ),
  check(
    "probation_cases_check",
    sql`${table.revision}=json_extract(${table.recordJson},'$.revision') AND ${table.stage}=json_extract(${table.recordJson},'$.stage')`,
  ),
  index("probation_cases_end").on(table.accountGroupId, table.endsOn, table.id),
  uniqueIndex("probation_live_open_employee").on(table.accountGroupId, table.employeeId)
    .where(sql`${table.deletedAt} IS NULL AND ${table.stage}<>'archived'`),
  index("probation_trash_recent").on(table.accountGroupId, sql`${table.deletedAt} DESC`, table.id)
    .where(sql`${table.deletedAt} IS NOT NULL`),
]);

export const probationFiles = sqliteTable("probation_files", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  caseId: text("case_id").notNull(),
  objectKey: text("object_key").notNull(),
  name: text("name").notNull(),
  mediaType: text("media_type").notNull(),
  size: integer("size").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.caseId],
    foreignColumns: [probationCases.accountGroupId, probationCases.id],
  }).onDelete("cascade"),
  unique().on(table.objectKey),
  check("probation_files_size_check", sql`${table.size}>0`),
]);

export const probationIntakeQueue = sqliteTable("probation_intake_queue", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  employeeId: text("employee_id").notNull(),
  sourceApplicationId: text("source_application_id").notNull().default(""),
  sourceOfferDeliveryId: text("source_offer_delivery_id").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
  suggestedStartsOn: text("suggested_starts_on").notNull().default(""),
  suggestedEndsOn: text("suggested_ends_on").notNull().default(""),
  suggestedProbationMonths: integer("suggested_probation_months").notNull().default(3),
  suggestedManagerUserId: text("suggested_manager_user_id").notNull().default(""),
  suggestedManagerName: text("suggested_manager_name").notNull().default(""),
  status: text("status").notNull().default("pending"),
  probationCaseId: text("probation_case_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.employeeId, table.sourceApplicationId),
  check("probation_intake_queue_status_check", sql`${table.status} IN ('pending', 'converted', 'dismissed')`),
  index("idx_probation_intake_pending").on(table.accountGroupId, table.status, table.suggestedStartsOn),
]);

export const probationRequests = sqliteTable("probation_requests", {
  accountGroupId: text("account_group_id").notNull(),
  actorId: text("actor_id").notNull(),
  requestId: text("request_id").notNull(),
  caseId: text("case_id").notNull(),
  payloadHash: text("payload_hash").notNull(),
  resultJson: text("result_json").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.actorId, table.requestId] }),
  foreignKey({
    columns: [table.accountGroupId, table.caseId],
    foreignColumns: [probationCases.accountGroupId, probationCases.id],
  }).onDelete("cascade"),
  check("probation_requests_result_json_check", sql`json_valid(${table.resultJson})`),
]);

export const probationTasks = sqliteTable("probation_tasks", {
  accountGroupId: text("account_group_id").notNull(),
  caseId: text("case_id").notNull(),
  taskKey: text("task_key").notNull(),
  assigneeId: text("assignee_id").notNull(),
  title: text("title").notNull(),
  dueOn: text("due_on").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.caseId, table.taskKey, table.assigneeId] }),
  foreignKey({
    columns: [table.accountGroupId, table.caseId],
    foreignColumns: [probationCases.accountGroupId, probationCases.id],
  }).onDelete("cascade"),
  index("probation_tasks_owner").on(table.accountGroupId, table.assigneeId, table.dueOn),
]);
