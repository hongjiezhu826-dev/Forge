import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { accountGroups } from "./core.ts";

// 工作区与材料

export const qualificationMaterialUploads = sqliteTable("qualification_material_uploads", {
  id: text("id").primaryKey().notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  objectKey: text("object_key").notNull().unique(),
  ownerUsername: text("owner_username").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  expectedSize: integer("expected_size").notNull(),
  uploadId: text("upload_id").notNull().default(""),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("qualification_material_uploads_account_group_idx").on(
    table.accountGroupId,
    table.ownerUsername,
    table.status,
  ),
]);

export const qualificationWorkspaces = sqliteTable("qualification_workspaces", {
  accountGroupId: text("account_group_id").notNull(),
  username: text("username").notNull(),
  payload: text("payload").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.username] }),
]);

// 正式评审

export const qualificationReviewAssignments = sqliteTable("qualification_review_assignments", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  caseId: text("case_id").notNull(),
  reviewerUserId: text("reviewer_user_id").notNull(),
  reviewerUsername: text("reviewer_username").notNull(),
  status: text("status").notNull().default("assigned"),
  dueAt: text("due_at").notNull().default(""),
  reviewPayload: text("review_payload").notNull().default("[]"),
  recommendation: text("recommendation").notNull().default("pending"),
  overallComment: text("overall_comment").notNull().default(""),
  version: integer("version").notNull().default(1),
  submittedAt: text("submitted_at").notNull().default(""),
  assignedBy: text("assigned_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("qualification_review_assignments_case_reviewer_idx").on(table.caseId, table.reviewerUserId),
  index("qualification_review_assignments_reviewer_idx").on(table.reviewerUserId, table.status, table.updatedAt),
  index("qualification_review_assignments_case_idx").on(table.caseId, table.status, table.updatedAt),
]);

export const qualificationReviewAuditEvents = sqliteTable("qualification_review_audit_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  caseId: text("case_id").notNull().default(""),
  actorUserId: text("actor_user_id").notNull(),
  actorUsername: text("actor_username").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("qualification_review_audit_case_idx").on(table.caseId, table.createdAt),
]);

export const qualificationReviewCases = sqliteTable("qualification_review_cases", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  qualificationEmployeeId: text("qualification_employee_id").notNull(),
  employeeRecordId: text("employee_record_id").notNull(),
  employeeName: text("employee_name").notNull(),
  centerId: text("center_id").notNull(),
  centerName: text("center_name").notNull(),
  departmentId: text("department_id").notNull(),
  departmentName: text("department_name").notNull(),
  position: text("position").notNull().default(""),
  standardId: text("standard_id").notNull(),
  standardVersion: text("standard_version").notNull(),
  targetLevel: text("target_level").notNull(),
  employeeSnapshot: text("employee_snapshot").notNull(),
  standardSnapshot: text("standard_snapshot").notNull(),
  status: text("status").notNull().default("awaiting_ai_pre_review"),
  aiRunKey: text("ai_run_key").notNull().default(""),
  aiPreReviewSnapshot: text("ai_pre_review_snapshot").notNull().default("{}"),
  aiCompletedAt: text("ai_completed_at").notNull().default(""),
  aiOverrideReason: text("ai_override_reason").notNull().default(""),
  hrbpUserId: text("hrbp_user_id").notNull(),
  hrbpUsername: text("hrbp_username").notNull(),
  recommendation: text("recommendation").notNull().default("pending"),
  synthesisNote: text("synthesis_note").notNull().default(""),
  feedbackNote: text("feedback_note").notNull().default(""),
  recommendedAt: text("recommended_at").notNull().default(""),
  finalDecision: text("final_decision").notNull().default("pending"),
  decisionNote: text("decision_note").notNull().default(""),
  decidedBy: text("decided_by").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  archivedAt: text("archived_at").notNull().default(""),
  archivedBy: text("archived_by").notNull().default(""),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  probationEvidence: text("probation_evidence").notNull().default(""),
  decisionAuthority: text("decision_authority").notNull().default("department_manager"),
  decisionFallbackReason: text("decision_fallback_reason").notNull().default(""),
}, (table) => [
  index("qualification_review_cases_hrbp_idx").on(table.hrbpUserId, table.status, table.updatedAt),
  index("qualification_review_cases_org_idx").on(table.centerId, table.departmentId, table.status, table.updatedAt),
  index("qualification_review_cases_employee_idx").on(table.employeeRecordId, table.createdAt),
  index("qualification_review_cases_decision_idx").on(
    table.centerId,
    table.departmentId,
    table.status,
    table.decidedAt,
  ),
  index("qualification_review_cases_ai_status_idx").on(table.status, table.aiCompletedAt, table.updatedAt),
  check(
    "qualification_review_cases_decision_authority_check",
    sql`${table.decisionAuthority} IN ('department_manager', 'center_leader_fallback', 'hrvp_fallback', 'owner_fallback')`,
  ),
]);

export const qualificationReviewerPool = sqliteTable("qualification_reviewer_pool", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  reviewerUserId: text("reviewer_user_id").notNull(),
  reviewerUsername: text("reviewer_username").notNull(),
  status: text("status").notNull().default("active"),
  expertiseTags: text("expertise_tags").notNull().default("[]"),
  capacity: integer("capacity").notNull().default(3),
  notes: text("notes").notNull().default(""),
  maintainedBy: text("maintained_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("qualification_reviewer_pool_user_idx").on(table.reviewerUserId),
  index("qualification_reviewer_pool_status_idx").on(table.status, table.updatedAt),
]);

// 岗位标准与岗位说明书

export const roleJdVersions = sqliteTable("role_jd_versions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  orgPositionId: text("org_position_id"),
  recruitmentPositionId: text("recruitment_position_id"),
  title: text("title").notNull(),
  content: text("content").notNull(),
  version: integer("version").notNull().default(1),
  revision: integer("revision").notNull().default(1),
  status: text("status").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("role_jd_versions_status_check", sql`${table.status} IN ('draft','published','retired')`),
  check(
    "role_jd_versions_check",
    sql`${table.orgPositionId} IS NOT NULL OR ${table.recruitmentPositionId} IS NOT NULL`,
  ),
  index("idx_role_jd_org_pos").on(
    table.accountGroupId,
    table.orgPositionId,
    table.status,
    sql`${table.version} DESC`,
  ),
]);

export const roleStandardCriteria = sqliteTable("role_standard_criteria", {
  accountGroupId: text("account_group_id").notNull(),
  standardId: text("standard_id").notNull(),
  levelOrdinal: integer("level_ordinal").notNull(),
  ordinal: integer("ordinal").notNull(),
  id: text("id"),
  draftGroupId: text("draft_group_id"),
  category: text("category"),
  groupCode: text("group_code"),
  dimension: text("dimension"),
  code: text("code"),
  name: text("name"),
  description: text("description").notNull(),
  evidence: text("evidence"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.standardId, table.levelOrdinal, table.ordinal] }),
  foreignKey({
    columns: [table.accountGroupId, table.standardId, table.levelOrdinal],
    foreignColumns: [roleStandardLevels.accountGroupId, roleStandardLevels.standardId, roleStandardLevels.ordinal],
  }).onDelete("cascade"),
  index("idx_role_standard_criteria_std").on(
    table.accountGroupId,
    table.standardId,
    table.category,
    table.groupCode,
  ),
]);

export const roleStandardLevels = sqliteTable("role_standard_levels", {
  accountGroupId: text("account_group_id").notNull(),
  standardId: text("standard_id").notNull(),
  ordinal: integer("ordinal").notNull(),
  level: text("level").notNull(),
  summary: text("summary").notNull(),
  title: text("title"),
  decisionGrade: integer("decision_grade"),
  decisionScope: text("decision_scope"),
  qualificationCode: text("qualification_code"),
  qualificationName: text("qualification_name"),
  applicableJobLevelsJson: text("applicable_job_levels_json"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.standardId, table.ordinal] }),
  foreignKey({
    columns: [table.accountGroupId, table.standardId],
    foreignColumns: [roleStandards.accountGroupId, roleStandards.id],
  }).onDelete("cascade"),
]);

export const roleStandards = sqliteTable("role_standards", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  orgPositionId: text("org_position_id"),
  centerId: text("center_id"),
  centerName: text("center_name"),
  departmentId: text("department_id"),
  departmentName: text("department_name"),
  ownerName: text("owner_name"),
  jobFamily: text("job_family").notNull(),
  position: text("position").notNull(),
  sequenceCode: text("sequence_code"),
  sequenceName: text("sequence_name"),
  sourceName: text("source_name"),
  sourceNote: text("source_note"),
  version: text("version").notNull(),
  status: text("status").notNull(),
  attachmentsJson: text("attachments_json").notNull(),
  revision: integer("revision").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("role_standards_status_check", sql`${table.status} IN ('draft','published','retired')`),
  check("role_standards_attachments_json_check", sql`json_type(${table.attachmentsJson})='array'`),
  check("role_standards_revision_check", sql`${table.revision}>0`),
  index("idx_role_standards_pos_status").on(table.accountGroupId, table.orgPositionId, table.status),
  index("idx_role_standards_published_pos_ver").on(
    table.accountGroupId,
    table.orgPositionId,
    sql`${table.updatedAt} DESC`,
    sql`${table.version} DESC`,
    table.id,
  ).where(sql`${table.status}='published'`),
]);

// 技能评估与发展计划

export const employeeDevelopmentActions = sqliteTable("employee_development_actions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  planId: text("plan_id").notNull(),
  employeeId: text("employee_id").notNull(),
  taskTitle: text("task_title").notNull(),
  acceptanceCriteria: text("acceptance_criteria").notNull().default(""),
  assigneeUserId: text("assignee_user_id").notNull().default(""),
  reviewerUserId: text("reviewer_user_id").notNull().default(""),
  dueOn: text("due_on").notNull().default(""),
  communicated: integer("communicated").notNull().default(0),
  progressPct: integer("progress_pct").notNull().default(0),
  evidenceText: text("evidence_text").notNull().default(""),
  status: text("status").notNull().default("open"),
  signedByUserId: text("signed_by_user_id").notNull().default(""),
  signedAt: text("signed_at").notNull().default(""),
  signNote: text("sign_note").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.planId],
    foreignColumns: [employeeDevelopmentPlans.accountGroupId, employeeDevelopmentPlans.id],
  }).onDelete("cascade"),
  check("employee_development_actions_communicated_check", sql`${table.communicated} IN (0, 1)`),
  check("employee_development_actions_progress_pct_check", sql`${table.progressPct} BETWEEN 0 AND 100`),
  check(
    "employee_development_actions_status_check",
    sql`${table.status} IN ('open', 'submitted', 'signed', 'cancelled')`,
  ),
  index("idx_eda_employee_open").on(table.accountGroupId, table.employeeId, table.communicated, table.status),
  index("idx_eda_reviewer").on(table.accountGroupId, table.reviewerUserId, table.status),
]);

export const employeeDevelopmentPlans = sqliteTable("employee_development_plans", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  employeeId: text("employee_id").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull().default(""),
  targetOrgPositionId: text("target_org_position_id").notNull().default(""),
  targetLevel: text("target_level").notNull().default(""),
  strategyCode: text("strategy_code").notNull().default(""),
  title: text("title").notNull(),
  startDate: text("start_date").notNull().default(""),
  endDate: text("end_date").notNull().default(""),
  progressPct: integer("progress_pct").notNull().default(0),
  status: text("status").notNull().default("active"),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "employee_development_plans_source_type_check",
    sql`${table.sourceType} IN ('qualification_review', 'succession_plan', 'manual')`,
  ),
  check("employee_development_plans_progress_pct_check", sql`${table.progressPct} BETWEEN 0 AND 100`),
  check(
    "employee_development_plans_status_check",
    sql`${table.status} IN ('draft', 'active', 'completed', 'archived')`,
  ),
  check("employee_development_plans_version_check", sql`${table.version} > 0`),
  index("idx_edp_employee").on(table.accountGroupId, table.employeeId, table.status),
]);

export const employeeSkillAssessments = sqliteTable("employee_skill_assessments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  employeeId: text("employee_id").notNull(),
  roleSkillId: text("role_skill_id").notNull(),
  assessedLevel: text("assessed_level").notNull(),
  standardVersionAtAssess: text("standard_version_at_assess").notNull().default(""),
  evidenceNote: text("evidence_note").notNull().default(""),
  assessedBy: text("assessed_by").notNull(),
  assessedAt: text("assessed_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleSkillId],
    foreignColumns: [roleSkills.accountGroupId, roleSkills.id],
  }).onDelete("cascade"),
  index("idx_esa_employee").on(table.accountGroupId, table.employeeId, sql`${table.assessedAt} DESC`),
]);

export const roleSkills = sqliteTable("role_skills", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  orgPositionId: text("org_position_id").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull().default("core"),
  requiredLevel: text("required_level").notNull().default("L2"),
  linkedCriterionId: text("linked_criterion_id").notNull().default(""),
  needsReviewAfterStandardUpdate: integer("needs_review_after_standard_update").notNull().default(0),
  status: text("status").notNull().default("active"),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "role_skills_needs_review_after_standard_update_check",
    sql`${table.needsReviewAfterStandardUpdate} IN (0, 1)`,
  ),
  check("role_skills_status_check", sql`${table.status} IN ('active', 'archived')`),
  index("idx_role_skills_pos").on(table.accountGroupId, table.orgPositionId, table.status),
]);
