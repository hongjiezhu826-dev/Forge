import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { accountGroupMemberships, accountGroups } from "./core.ts";

// 员工主档、账号与管理范围

export const employeeAccountBindings = sqliteTable("employee_account_bindings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  employeeId: text("employee_id").notNull(),
  userId: text("user_id").notNull(),
  version: integer("version").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.employeeId] }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.userId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.userId),
  check("employee_account_bindings_version_check", sql`${table.version}>0`),
]);

export const employeeAuditEvents = sqliteTable("employee_audit_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  employeeId: text("employee_id").notNull(),
  actorUsername: text("actor_username").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  beforeSnapshot: text("before_snapshot").notNull().default("{}"),
  afterSnapshot: text("after_snapshot").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("employee_audit_events_employee_idx").on(table.employeeId, table.createdAt),
]);

export const employeeChangeRequests = sqliteTable("employee_change_requests", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  employeeId: text("employee_id").notNull(),
  requestedBy: text("requested_by").notNull(),
  requestorRole: text("requestor_role").notNull(),
  businessUnitScope: text("business_unit_scope").notNull().default(""),
  baseVersion: integer("base_version").notNull(),
  patchPayload: text("patch_payload").notNull().default("{}"),
  reason: text("reason").notNull().default(""),
  status: text("status").notNull().default("pending"),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewedAt: text("reviewed_at").notNull().default(""),
  reviewNote: text("review_note").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("employee_change_requests_status_idx").on(table.status, table.createdAt),
  index("employee_change_requests_employee_idx").on(table.employeeId, table.status, table.createdAt),
]);

export const employeeHrbpScopes = sqliteTable("employee_hrbp_scopes", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  centerId: text("center_id").notNull(),
  departmentId: text("department_id").notNull(),
  status: text("status").notNull().default("active"),
  assignedBy: text("assigned_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("employee_hrbp_scope_unique_idx").on(table.username, table.centerId, table.departmentId),
  index("employee_hrbp_scope_user_idx").on(table.username, table.status, table.departmentId),
  index("employee_hrbp_scope_org_idx").on(table.centerId, table.departmentId, table.status),
]);

export const employeeManagerScopes = sqliteTable("employee_manager_scopes", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  usernameSnapshot: text("username_snapshot").notNull().default(""),
  centerId: text("center_id").notNull(),
  departmentId: text("department_id").notNull(),
  status: text("status").notNull().default("active"),
  assignedByUserId: text("assigned_by_user_id").notNull(),
  assignedByUsername: text("assigned_by_username").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("employee_manager_scope_unique_idx").on(table.userId, table.centerId, table.departmentId),
  index("employee_manager_scope_user_idx").on(table.userId, table.status, table.departmentId),
  index("employee_manager_scope_org_idx").on(table.centerId, table.departmentId, table.status),
]);

export const employeeRecords = sqliteTable("employee_records", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  employeeNo: text("employee_no").notNull().default(""),
  name: text("name").notNull(),
  email: text("email").notNull().default(""),
  centerId: text("center_id").notNull().default(""),
  centerName: text("center_name").notNull().default(""),
  departmentId: text("department_id").notNull().default(""),
  departmentName: text("department_name").notNull().default(""),
  position: text("position").notNull().default(""),
  jobLevel: text("job_level").notNull().default(""),
  hireDate: text("hire_date").notNull().default(""),
  employmentStatus: text("employment_status").notNull().default("active"),
  // 薪资金额以整数分存储。
  currentSalary: integer("current_salary"),
  salaryCurrency: text("salary_currency").notNull().default("CNY"),
  fixedSalary: integer("fixed_salary"),
  performanceSalary: integer("performance_salary"),
  hasCommission: integer("has_commission", { mode: "boolean" }).notNull().default(false),
  salaryStandard: text("salary_standard").notNull().default(""),
  currentJobGrade: text("current_job_grade").notNull().default(""),
  qualificationLevel: text("qualification_level").notNull().default(""),
  qualificationResult: text("qualification_result").notNull().default(""),
  qualificationHistoryPayload: text("qualification_history_payload").notNull().default("[]"),
  qualificationMaterialsPayload: text("qualification_materials_payload").notNull().default("[]"),
  idpPlanPayload: text("idp_plan_payload").notNull().default("{}"),
  idpProgress: integer("idp_progress").notNull().default(0),
  performanceHistoryPayload: text("performance_history_payload").notNull().default("[]"),
  talentReviewPayload: text("talent_review_payload").notNull().default("[]"),
  sourceCandidateId: text("source_candidate_id").notNull().default(""),
  sourceApplicationId: text("source_application_id").notNull().default(""),
  qualificationEmployeeId: text("qualification_employee_id").notNull().default(""),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("active"),
  deletedAt: text("deleted_at").notNull().default(""),
  deletedBy: text("deleted_by").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
  probationEndsOn: text("probation_ends_on").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
}, (table) => [
  unique().on(table.accountGroupId, table.id),
  uniqueIndex("employee_records_employee_no_idx").on(table.accountGroupId, table.employeeNo)
    .where(sql`${table.employeeNo} <> ''`),
  uniqueIndex("employee_records_candidate_idx").on(table.accountGroupId, table.sourceCandidateId)
    .where(sql`${table.sourceCandidateId} <> ''`),
  uniqueIndex("employee_records_application_idx").on(table.accountGroupId, table.sourceApplicationId)
    .where(sql`${table.sourceApplicationId} <> ''`),
  uniqueIndex("employee_records_qualification_idx").on(table.accountGroupId, table.qualificationEmployeeId)
    .where(sql`${table.qualificationEmployeeId} <> ''`),
  index("employee_records_org_idx").on(table.status, table.centerName, table.departmentName, table.name),
  index("employee_records_grade_idx").on(table.currentJobGrade, table.qualificationLevel, table.status),
  index("employee_records_level_idx").on(table.jobLevel, table.status),
  index("idx_employee_records_org_pos").on(table.accountGroupId, table.orgPositionId)
    .where(sql`${table.orgPositionId} <> ''`),
  index("idx_employee_records_probation_ends").on(
    table.accountGroupId,
    table.employmentStatus,
    table.probationEndsOn,
  ).where(sql`${table.status} = 'active' AND ${table.deletedAt} = ''`),
]);

// 花名册来源与成员

export const employeeArchiveRosterMembers = sqliteTable("employee_archive_roster_members", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  sourceKey: text("source_key").notNull(),
  sourceId: text("source_id").notNull(),
  employeeId: text("employee_id").notNull(),
  sourceEmployeeNo: text("source_employee_no").notNull(),
  sourceNumberVerified: integer("source_number_verified").notNull(),
  inScope: integer("in_scope").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.sourceKey, table.sourceId] }),
  unique().on(table.accountGroupId, table.sourceKey, table.employeeId),
  foreignKey({
    columns: [table.accountGroupId, table.sourceKey],
    foreignColumns: [employeeArchiveRosterSources.accountGroupId, employeeArchiveRosterSources.sourceKey],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }).onDelete("cascade"),
  check("employee_archive_roster_member_id", sql`length(${table.sourceId})=64 AND ${table.sourceId} NOT GLOB '*[^0-9a-f]*'`),
  check("employee_archive_roster_member_number_verified", sql`${table.sourceNumberVerified} IN (0,1)`),
  check("employee_archive_roster_member_scope", sql`${table.inScope} IN (0,1)`),
]);

export const employeeArchiveRosterSources = sqliteTable("employee_archive_roster_sources", {
  accountGroupId: text("account_group_id").primaryKey().notNull().references(() => accountGroups.id),
  sourceKey: text("source_key").notNull(),
  enabled: integer("enabled").notNull(),
  observedAt: integer("observed_at").notNull(),
  snapshotSha256: text("snapshot_sha256").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  unique().on(table.accountGroupId, table.sourceKey),
  check("employee_archive_roster_source_key", sql`length(${table.sourceKey})=64 AND ${table.sourceKey} NOT GLOB '*[^0-9a-f]*'`),
  check("employee_archive_roster_source_enabled", sql`${table.enabled} IN (0,1)`),
  check("employee_archive_roster_source_observed", sql`${table.observedAt}>0`),
  check("employee_archive_roster_source_snapshot", sql`length(${table.snapshotSha256})=64 AND ${table.snapshotSha256} NOT GLOB '*[^0-9a-f]*'`),
]);

// 员工全周期与证据链接

export const hrEvidenceLinks = sqliteTable("hr_evidence_links", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  targetModule: text("target_module").notNull(),
  targetEntityId: text("target_entity_id").notNull(),
  sourceModule: text("source_module").notNull(),
  sourceEntityType: text("source_entity_type").notNull(),
  sourceEntityId: text("source_entity_id").notNull(),
  sourceVersion: text("source_version").notNull().default(""),
  visibility: text("visibility").notNull().default("hr_only"),
  hiddenByHr: integer("hidden_by_hr").notNull().default(0),
  label: text("label").notNull(),
  summaryExcerpt: text("summary_excerpt").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "hr_evidence_links_target_module_check",
    sql`${table.targetModule} IN ('probation', 'qualification', 'talent_map', 'recruitment', 'idp')`,
  ),
  check(
    "hr_evidence_links_source_module_check",
    sql`${table.sourceModule} IN ('recruitment', 'probation', 'qualification', 'talent_map')`,
  ),
  check(
    "hr_evidence_links_visibility_check",
    sql`${table.visibility} IN ('hr_only', 'manager_summary', 'self_visible')`,
  ),
  check("hr_evidence_links_hidden_by_hr_check", sql`${table.hiddenByHr} IN (0, 1)`),
  index("idx_hr_evidence_target").on(
    table.accountGroupId,
    table.targetModule,
    table.targetEntityId,
    table.hiddenByHr,
  ),
]);

export const personLifecycleLinks = sqliteTable("person_lifecycle_links", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  leadId: text("lead_id").notNull().default(""),
  candidateId: text("candidate_id").notNull().default(""),
  applicationId: text("application_id").notNull().default(""),
  employeeId: text("employee_id").notNull().default(""),
  probationCaseId: text("probation_case_id").notNull().default(""),
  qualificationEmployeeId: text("qualification_employee_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  index("idx_pll_candidate").on(table.accountGroupId, table.candidateId).where(sql`${table.candidateId} <> ''`),
  index("idx_pll_employee").on(table.accountGroupId, table.employeeId).where(sql`${table.employeeId} <> ''`),
  index("idx_pll_probation").on(table.accountGroupId, table.probationCaseId)
    .where(sql`${table.probationCaseId} <> ''`),
]);
