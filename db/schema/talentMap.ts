import { sql } from "drizzle-orm";
import { check, customType, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { accountGroups } from "./core.ts";

const caseInsensitiveText = customType<{ data: string }>({ dataType: () => "text COLLATE NOCASE" });

// 关键岗位

export const tmCommands = sqliteTable("tm_commands", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  actorId: text("actor_id").notNull(),
  requestId: text("request_id").notNull(),
  fingerprint: text("fingerprint").notNull(),
  entityId: text("entity_id").notNull(),
  entityVersion: integer("entity_version").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.actorId, table.requestId] }),
]);

export const tmRoleMembers = sqliteTable("tm_role_members", {
  accountGroupId: text("account_group_id").notNull(),
  roleId: text("role_id").notNull(),
  kind: text("kind").notNull(),
  username: caseInsensitiveText("username").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.roleId, table.kind, table.username] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }),
  check("tm_role_members_kind_check", sql`${table.kind} IN ('internal','external')`),
]);

export const tmRolePositions = sqliteTable("tm_role_positions", {
  accountGroupId: text("account_group_id").notNull(),
  roleId: text("role_id").notNull(),
  positionId: text("position_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.roleId, table.positionId] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }),
]);

export const tmRoleVersions = sqliteTable("tm_role_versions", {
  accountGroupId: text("account_group_id").notNull(),
  roleId: text("role_id").notNull(),
  version: integer("version").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.roleId, table.version] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }),
  check("tm_role_versions_snapshot_json_check", sql`json_valid(${table.snapshotJson})`),
]);

export const tmRoles = sqliteTable("tm_roles", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  orgPositionId: text("org_position_id").notNull(),
  centerId: text("center_id").notNull(),
  departmentId: text("department_id").notNull(),
  title: text("title").notNull(),
  centerName: text("center_name").notNull(),
  departmentName: text("department_name").notNull(),
  standard: text("standard").notNull(),
  ownerUsername: text("owner_username").notNull(),
  version: integer("version").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.orgPositionId),
  check("tm_roles_version_check", sql`${table.version}>0`),
]);

// 人才盘点与九宫格

export const talentNineBoxAssessments = sqliteTable("talent_nine_box_assessments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  employeeId: text("employee_id").notNull(),
  periodId: text("period_id").notNull().default(""),
  periodLabel: text("period_label").notNull().default(""),
  performanceBand: text("performance_band").notNull(),
  potentialBand: text("potential_band").notNull(),
  performanceEvidenceJson: text("performance_evidence_json").notNull().default("{}"),
  potentialEvidenceJson: text("potential_evidence_json").notNull().default("{}"),
  calibrationHistoryJson: text("calibration_history_json").notNull().default("[]"),
  isCurrent: integer("is_current").notNull().default(0),
  sourceOrigin: text("source_origin").notNull(),
  publishedAt: text("published_at").notNull().default(""),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("talent_nine_box_assessments_is_current_check", sql`${table.isCurrent} IN (0, 1)`),
  check(
    "talent_nine_box_assessments_source_origin_check",
    sql`${table.sourceOrigin} IN ('standalone_nine_box', 'review_period', 'unified')`,
  ),
  uniqueIndex("idx_nine_box_current_employee").on(table.accountGroupId, table.employeeId)
    .where(sql`${table.isCurrent} = 1`),
]);

export const tmReviewEntries = sqliteTable("tm_review_entries", {
  accountGroupId: text("account_group_id").notNull(),
  periodId: text("period_id").notNull(),
  roleId: text("role_id").notNull(),
  employeeId: text("employee_id").notNull(),
  ordinal: integer("ordinal").notNull(),
  payload: text("payload").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.periodId, table.roleId, table.employeeId] }),
  foreignKey({
    columns: [table.accountGroupId, table.periodId],
    foreignColumns: [tmReviewPeriods.accountGroupId, tmReviewPeriods.id],
  }),
  check("tm_review_entries_payload_check", sql`json_valid(${table.payload})`),
]);

export const tmReviewPeriods = sqliteTable("tm_review_periods", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  centerId: text("center_id").notNull(),
  departmentId: text("department_id").notNull(),
  startsOn: text("starts_on").notNull(),
  endsOn: text("ends_on").notNull(),
  version: integer("version").notNull(),
  document: text("document").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.centerId, table.departmentId, table.startsOn, table.endsOn),
  check("tm_review_periods_version_check", sql`${table.version} > 0`),
  check("tm_review_periods_document_check", sql`json_valid(${table.document})`),
]);

// 继任安排

export const tmSuccessionAssignments = sqliteTable("tm_succession_assignments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  roleId: text("role_id").notNull(),
  employeeId: text("employee_id").notNull(),
  periodId: text("period_id").notNull().default(""),
  rosterGroup: text("roster_group").notNull().default("successors"),
  readiness: text("readiness").notNull(),
  willingness: text("willingness").notNull().default("pending"),
  willingnessConfirmedOn: text("willingness_confirmed_on").notNull().default(""),
  gapSummary: text("gap_summary").notNull().default(""),
  nextReviewOn: text("next_review_on").notNull().default(""),
  isCrossDepartment: integer("is_cross_department").notNull().default(0),
  isPriorityTarget: integer("is_priority_target").notNull().default(0),
  isCurrent: integer("is_current").notNull().default(1),
  status: text("status").notNull().default("active"),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }).onDelete("cascade"),
  check(
    "tm_succession_assignments_roster_group_check",
    sql`${table.rosterGroup} IN ('incumbents', 'successors', 'highPotential')`,
  ),
  check(
    "tm_succession_assignments_readiness_check",
    sql`${table.readiness} IN ('ready', '1_2_years', 'developing', 'emergency')`,
  ),
  check("tm_succession_assignments_willingness_check", sql`${table.willingness} IN ('yes', 'no', 'pending')`),
  check("tm_succession_assignments_is_cross_department_check", sql`${table.isCrossDepartment} IN (0, 1)`),
  check("tm_succession_assignments_is_priority_target_check", sql`${table.isPriorityTarget} IN (0, 1)`),
  check("tm_succession_assignments_is_current_check", sql`${table.isCurrent} IN (0, 1)`),
  check(
    "tm_succession_assignments_status_check",
    sql`${table.status} IN ('active', 'archived', 'employee_inactive_alert')`,
  ),
  uniqueIndex("idx_tm_succession_current").on(table.accountGroupId, table.roleId, table.employeeId)
    .where(sql`${table.isCurrent} = 1`),
  index("idx_tm_succession_employee").on(table.accountGroupId, table.employeeId, table.isCurrent),
]);

// 人才寻访与流转

export const tmCompanies = sqliteTable("tm_companies", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  roleId: text("role_id").notNull(),
  name: caseInsensitiveText("name").notNull(),
  targetTitle: caseInsensitiveText("target_title").notNull(),
  reason: text("reason").notNull(),
  ownerUsername: text("owner_username").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }),
  unique().on(table.accountGroupId, table.roleId, table.name, table.targetTitle),
]);

export const tmCompanyContacts = sqliteTable("tm_company_contacts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  companyId: text("company_id").notNull(),
  name: text("name").notNull().default(""),
  title: text("title").notNull().default(""),
  phone: text("phone").notNull().default(""),
  wechat: text("wechat").notNull().default(""),
  email: text("email").notNull().default(""),
  sourceUrl: text("source_url").notNull().default(""),
  sourceCheckedOn: text("source_checked_on").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.companyId],
    foreignColumns: [tmCompanies.accountGroupId, tmCompanies.id],
  }),
  check(
    "tm_company_contacts_check",
    sql`${table.name}<>'' OR ${table.phone}<>'' OR ${table.wechat}<>'' OR ${table.email}<>''`,
  ),
  index("tm_company_contacts_by_company").on(table.accountGroupId, table.companyId, table.name),
]);

export const tmContactBlocks = sqliteTable("tm_contact_blocks", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  candidateId: text("candidate_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.candidateId] }),
]);

export const tmFollowups = sqliteTable("tm_followups", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  leadId: text("lead_id").notNull(),
  outcome: text("outcome").notNull(),
  note: text("note").notNull(),
  ownerUsername: text("owner_username").notNull(),
  nextOn: text("next_on").notNull(),
  actorUsername: text("actor_username").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.leadId],
    foreignColumns: [tmLeads.accountGroupId, tmLeads.id],
  }),
]);

export const tmHandoffs = sqliteTable("tm_handoffs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  roleId: text("role_id").notNull(),
  recipient: text("recipient").notNull(),
  requestedBy: text("requested_by").notNull(),
  dueOn: text("due_on").notNull(),
  note: text("note").notNull(),
  status: text("status").notNull(),
  result: text("result").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
  recruitmentPositionId: text("recruitment_position_id").notNull().default(""),
  recruitmentRequisitionId: text("recruitment_requisition_id").notNull().default(""),
  syncedRecruitmentStatus: text("synced_recruitment_status").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }),
  check("tm_handoffs_status_check", sql`${table.status} IN ('open','done')`),
  index("idx_tmh_requisition").on(table.accountGroupId, table.recruitmentRequisitionId)
    .where(sql`${table.recruitmentRequisitionId} <> ''`),
]);

export const tmLeads = sqliteTable("tm_leads", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  roleId: text("role_id").notNull(),
  companyId: text("company_id").notNull(),
  name: text("name").notNull(),
  title: text("title").notNull(),
  source: text("source").notNull(),
  verifiedOn: text("verified_on").notNull(),
  reviewOn: text("review_on").notNull(),
  verified: integer("verified").notNull(),
  contact: text("contact").notNull(),
  interested: integer("interested").notNull().default(0),
  contacted: integer("contacted").notNull().default(0),
  candidateId: text("candidate_id").notNull().default(""),
  ownerUsername: text("owner_username").notNull(),
  nextOn: text("next_on").notNull().default(""),
  archived: integer("archived").notNull().default(0),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
  candidateTrashed: integer("candidate_trashed").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.roleId],
    foreignColumns: [tmRoles.accountGroupId, tmRoles.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.companyId],
    foreignColumns: [tmCompanies.accountGroupId, tmCompanies.id],
  }),
  check("tm_leads_verified_check", sql`${table.verified} IN (0,1)`),
  check("tm_leads_contact_check", sql`${table.contact} IN ('pending','allowed','stopped')`),
  check("tm_leads_candidate_trashed_check", sql`${table.candidateTrashed} IN (0, 1)`),
  index("tm_leads_by_candidate").on(table.accountGroupId, table.candidateId).where(sql`${table.candidateId}<>''`),
  index("tm_leads_by_role").on(table.accountGroupId, table.roleId, table.archived, table.companyId),
]);

export const tmReferralContacts = sqliteTable("tm_referral_contacts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  orgPositionId: text("org_position_id").notNull(),
  name: text("name").notNull(),
  affiliation: text("affiliation").notNull().default(""),
  phone: text("phone").notNull().default(""),
  wechat: text("wechat").notNull().default(""),
  email: text("email").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  index("tm_referral_contacts_by_position").on(table.accountGroupId, table.orgPositionId, table.name),
]);

export const tmSourcingRecordEvents = sqliteTable("tm_sourcing_record_events", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  entityVersion: integer("entity_version").notNull(),
  action: text("action").notNull(),
  actorUsername: text("actor_username").notNull(),
  reason: text("reason").notNull().default(""),
  previousOwner: text("previous_owner").notNull().default(""),
  followupId: text("followup_id"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.entityType, table.entityId, table.entityVersion] }),
  foreignKey({
    columns: [table.accountGroupId, table.followupId],
    foreignColumns: [tmFollowups.accountGroupId, tmFollowups.id],
  }).onDelete("cascade"),
  check(
    "tm_sourcing_record_events_entity_type_check",
    sql`${table.entityType} IN ('company','lead','company_contact','referral_contact','followup')`,
  ),
  check("tm_sourcing_record_events_entity_version_check", sql`${table.entityVersion}>0`),
  check("tm_sourcing_record_events_action_check", sql`${table.action} IN ('remove','restore','recorded','withdraw')`),
  check(
    "tm_sourcing_record_events_check",
    sql`(${table.entityType}='followup' AND ${table.followupId} IS NOT NULL AND ${table.followupId}=${table.entityId})
      OR (${table.entityType}<>'followup' AND ${table.followupId} IS NULL)`,
  ),
]);

export const tmTransfers = sqliteTable("tm_transfers", {
  accountGroupId: text("account_group_id").notNull(),
  leadId: text("lead_id").notNull(),
  positionId: text("position_id").notNull(),
  applicationId: text("application_id").notNull(),
  actorUsername: text("actor_username").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.leadId, table.positionId] }),
  foreignKey({
    columns: [table.accountGroupId, table.leadId],
    foreignColumns: [tmLeads.accountGroupId, tmLeads.id],
  }),
]);
