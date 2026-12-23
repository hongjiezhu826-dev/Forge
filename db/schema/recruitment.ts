import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { accountGroups, forgeUsers } from "./core.ts";
import { forgeApprovals } from "./operations.ts";

// 岗位、招聘需求与应聘流程

export const recruitmentAiAnalysisRuns = sqliteTable("recruitment_ai_analysis_runs", {
  accountGroupId: text("account_group_id").notNull(),
  executionScope: text("execution_scope").notNull().default(""),
  id: text("id").primaryKey(),
  legacyId: text("legacy_id").notNull().default(""),
  analysisType: text("analysis_type").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  requisitionId: text("requisition_id").notNull().default(""),
  applicationId: text("application_id").notNull().default(""),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  schemaVersion: text("schema_version").notNull(),
  version: integer("version").notNull().default(1),
  inputSnapshot: text("input_snapshot").notNull().default("{}"),
  outputSnapshot: text("output_snapshot").notNull().default("{}"),
  status: text("status").notNull().default("queued"),
  queuedAt: text("queued_at").notNull().default(""),
  progressPhase: text("progress_phase").notNull().default("queued"),
  progressPercent: integer("progress_percent").notNull().default(0),
  heartbeatAt: text("heartbeat_at").notNull().default(""),
  cancelRequestedAt: text("cancel_requested_at").notNull().default(""),
  reviewStatus: text("review_status").notNull().default("pending"),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewNote: text("review_note").notNull().default(""),
  supersedesRunId: text("supersedes_run_id").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseExpiresAt: text("lease_expires_at").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  correlationId: text("correlation_id").notNull().default(""),
  errorMessage: text("error_message").notNull().default(""),
  createdBy: text("created_by").notNull(),
  startedAt: text("started_at").notNull(),
  completedAt: text("completed_at").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
  sourceKind: text("source_kind").notNull().default(""),
}, (table) => [
  index("recruitment_ai_subject_idx").on(table.subjectType, table.subjectId, table.startedAt),
  uniqueIndex("recruitment_ai_version_idx").on(table.analysisType, table.subjectType, table.subjectId, table.version),
]);

export const recruitmentApplications = sqliteTable("recruitment_applications", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  legacyId: text("legacy_id").notNull().default(""),
  candidateId: text("candidate_id").notNull(),
  requisitionId: text("requisition_id").notNull(),
  currentStage: text("current_stage").notNull().default("new"),
  status: text("status").notNull().default("active"),
  source: text("source").notNull().default(""),
  recruiterUsername: text("recruiter_username").notNull().default(""),
  version: integer("version").notNull().default(1),
  deletedAt: text("deleted_at").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  qualificationStandardSnapshot: text("qualification_standard_snapshot").notNull().default(""),
  bgCheckOverrideReason: text("bg_check_override_reason").notNull().default(""),
  bgCheckOverrideBy: text("bg_check_override_by").notNull().default(""),
}, (table) => [
  index("recruitment_application_pipeline_idx").on(table.requisitionId, table.currentStage, table.updatedAt),
]);

export const recruitmentAssignments = sqliteTable("recruitment_assignments", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  requisitionId: text("requisition_id").notNull(),
  username: text("username").notNull(),
  assignmentRole: text("assignment_role").notNull(),
  isPrimary: integer("is_primary").notNull().default(0),
  assignedBy: text("assigned_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("recruitment_assignment_unique_idx").on(table.requisitionId, table.username, table.assignmentRole),
  index("recruitment_assignment_user_idx").on(table.username, table.assignmentRole, table.updatedAt),
]);

export const recruitmentAuditEvents = sqliteTable("recruitment_audit_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  actorUsername: text("actor_username").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  beforeSnapshot: text("before_snapshot").notNull().default("{}"),
  afterSnapshot: text("after_snapshot").notNull().default("{}"),
  metadata: text("metadata").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("recruitment_audit_entity_idx").on(table.entityType, table.entityId, table.createdAt),
]);

export const recruitmentDecisions = sqliteTable("recruitment_decisions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  applicationId: text("application_id").notNull(),
  decision: text("decision").notNull(),
  rationale: text("rationale").notNull(),
  evidencePayload: text("evidence_payload").notNull().default("{}"),
  aiRunIds: text("ai_run_ids").notNull().default("[]"),
  decidedBy: text("decided_by").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_decision_application_idx").on(table.applicationId, table.createdAt),
  uniqueIndex("recruitment_decision_version_idx").on(table.applicationId, table.version),
]);

export const recruitmentIntakeInvites = sqliteTable("recruitment_intake_invites", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  tokenHash: text("token_hash").notNull(),
  issuerScopeJson: text("issuer_scope_json").notNull(),
  positionTitle: text("position_title").notNull().default(""),
  expiresAt: text("expires_at").notNull(),
  revokedAt: text("revoked_at").notNull().default(""),
  submittedAt: text("submitted_at").notNull().default(""),
  candidateId: text("candidate_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  positionId: text("position_id").notNull().default(""),
  positionVersion: integer("position_version").notNull().default(0),
  templateVersion: text("template_version").notNull().default(""),
  sourceCandidateId: text("source_candidate_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.tokenHash),
  check("recruitment_intake_invites_issuer_scope_json_check", sql`json_valid(${table.issuerScopeJson})`),
  index("recruitment_intake_invites_expiry").on(table.accountGroupId, table.expiresAt),
]);

export const recruitmentJobProfileVersions = sqliteTable("recruitment_job_profile_versions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  requisitionId: text("requisition_id").notNull(),
  version: integer("version").notNull(),
  payload: text("payload").notNull().default("{}"),
  status: text("status").notNull().default("draft"),
  publishedBy: text("published_by").notNull().default(""),
  publishedAt: text("published_at").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("recruitment_job_profile_version_idx").on(table.requisitionId, table.version),
]);

export const recruitmentMemberships = sqliteTable("recruitment_memberships", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  role: text("role").notNull(),
  businessUnit: text("business_unit").notNull().default("*"),
  status: text("status").notNull().default("active"),
  assignedBy: text("assigned_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("recruitment_membership_unique_idx").on(table.username, table.role, table.businessUnit),
  index("recruitment_membership_scope_idx").on(table.businessUnit, table.role, table.status),
]);

export const recruitmentOpenings = sqliteTable("recruitment_openings", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  requisitionId: text("requisition_id").notNull(),
  profileVersionId: text("profile_version_id").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull().default("draft"),
  channels: text("channels").notNull().default("[]"),
  openedAt: text("opened_at").notNull().default(""),
  closedAt: text("closed_at").notNull().default(""),
  createdBy: text("created_by").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_opening_requisition_idx").on(table.requisitionId, table.status, table.updatedAt),
]);

export const recruitmentParticipants = sqliteTable("recruitment_participants", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  requisitionId: text("requisition_id").notNull(),
  username: text("username").notNull(),
  participantRole: text("participant_role").notNull(),
  status: text("status").notNull().default("active"),
  addedBy: text("added_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("recruitment_participant_unique_idx").on(table.requisitionId, table.username, table.participantRole),
]);

export const recruitmentPositionRequisitions = sqliteTable("recruitment_position_requisitions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  positionId: text("position_id").notNull(),
  requisitionId: text("requisition_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("recruitment_position_requisition_unique_idx").on(table.requisitionId),
  index("recruitment_position_requisition_position_idx").on(table.positionId, table.requisitionId),
]);

// 招聘 OS 8.0 自新增岗位开始，保留原招聘人才库供迁移期间使用。
export const recruitmentPositions = sqliteTable("recruitment_positions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  businessUnit: text("business_unit").notNull(),
  department: text("department").notNull(),
  authorizedHeadcount: integer("authorized_headcount").notNull().default(1),
  filledHeadcount: integer("filled_headcount").notNull().default(0),
  summary: text("summary").notNull().default(""),
  profilePayload: text("profile_payload").notNull().default("{}"),
  status: text("status").notNull().default("active"),
  maintainedBy: text("maintained_by").notNull(),
  version: integer("version").notNull().default(1),
  deletedAt: text("deleted_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  centerId: text("center_id").notNull().default(""),
  departmentId: text("department_id").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
  orgStandardUnbound: integer("org_standard_unbound").notNull().default(0),
}, (table) => [
  index("recruitment_position_scope_idx").on(table.businessUnit, table.department, table.status, table.updatedAt),
  check("recruitment_positions_org_standard_unbound_check", sql`${table.orgStandardUnbound} IN (0,1)`),
  index("idx_recruitment_positions_org_pos").on(table.accountGroupId, table.orgPositionId)
    .where(sql`${table.orgPositionId} <> ''`),
]);

export const recruitmentRequisitions = sqliteTable("recruitment_requisitions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  legacyId: text("legacy_id").notNull().default(""),
  title: text("title").notNull(),
  businessUnit: text("business_unit").notNull().default(""),
  department: text("department").notNull().default(""),
  status: text("status").notNull().default("draft"),
  headcount: integer("headcount").notNull().default(1),
  reason: text("reason").notNull().default(""),
  businessReason: text("business_reason").notNull().default(""),
  jobProfilePayload: text("job_profile_payload").notNull().default("{}"),
  hrbpUsername: text("hrbp_username").notNull().default(""),
  approvedBy: text("approved_by").notNull().default(""),
  approvedAt: text("approved_at").notNull().default(""),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull(),
  deletedAt: text("deleted_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  centerId: text("center_id").notNull().default(""),
  departmentId: text("department_id").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
}, (table) => [
  index("recruitment_requisition_scope_idx").on(table.businessUnit, table.status, table.updatedAt),
  uniqueIndex('recruitment_direct_position_bridge_unique').on(table.accountGroupId, table.legacyId)
    .where(sql`${table.status}='position_direct'`),
  index("idx_recruitment_requisitions_org_pos").on(table.accountGroupId, table.orgPositionId)
    .where(sql`${table.orgPositionId} <> ''`),
]);

export const recruitmentStageEvents = sqliteTable("recruitment_stage_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  applicationId: text("application_id").notNull(),
  fromStage: text("from_stage").notNull().default(""),
  toStage: text("to_stage").notNull(),
  reason: text("reason").notNull().default(""),
  evidence: text("evidence").notNull().default(""),
  actorUsername: text("actor_username").notNull(),
  idempotencyKey: text("idempotency_key").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("recruitment_stage_event_application_idx").on(table.applicationId, table.createdAt),
]);

// 候选人、履历与材料

export const candidateWorkExperiences = sqliteTable("candidate_work_experiences", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  candidateId: text("candidate_id").notNull(),
  companyId: text("company_id").notNull().default(""),
  companyName: text("company_name").notNull(),
  normalizedCompanyKey: text("normalized_company_key").notNull(),
  jobTitle: text("job_title").notNull().default(""),
  startYm: text("start_ym").notNull().default(""),
  endYm: text("end_ym").notNull().default(""),
  isCurrent: integer("is_current").notNull().default(0),
  sourceKind: text("source_kind").notNull(),
  sourceDocId: text("source_doc_id").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.candidateId],
    foreignColumns: [recruitmentCandidates.accountGroupId, recruitmentCandidates.id],
  }).onDelete("cascade"),
  check("candidate_work_experiences_is_current_check", sql`${table.isCurrent} IN (0, 1)`),
  check(
    "candidate_work_experiences_source_kind_check",
    sql`${table.sourceKind} IN ('resume_confirmed', 'intake', 'mail_parsed', 'sourcing', 'manual')`,
  ),
  index("idx_cwe_candidate").on(table.accountGroupId, table.candidateId, table.sourceKind, table.sourceDocId),
  index("idx_cwe_company_lookup").on(table.accountGroupId, table.normalizedCompanyKey, table.candidateId),
]);

export const recruitmentCandidateArchives = sqliteTable("recruitment_candidate_archives", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  applicationId: text("application_id").notNull(),
  candidateId: text("candidate_id").notNull(),
  archiveType: text("archive_type").notNull(),
  sourceStage: text("source_stage").notNull(),
  status: text("status").notNull().default("active"),
  reason: text("reason").notNull().default(""),
  archivedAt: text("archived_at").notNull(),
  restoredAt: text("restored_at").notNull().default(""),
  restoredBy: text("restored_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_candidate_archive_active_idx").on(table.applicationId, table.archiveType, table.status),
  index("recruitment_candidate_archive_candidate_idx").on(
    table.candidateId,
    table.archiveType,
    table.status,
    table.archivedAt,
  ),
]);

export const recruitmentCandidateIdentityKeys = sqliteTable("recruitment_candidate_identity_keys", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  candidateId: text("candidate_id").notNull(),
  keyType: text("key_type").notNull(),
  keyValue: text("key_value").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.candidateId, table.keyType, table.keyValue] }),
  foreignKey({
    columns: [table.accountGroupId, table.candidateId],
    foreignColumns: [recruitmentCandidates.accountGroupId, recruitmentCandidates.id],
  }).onDelete("cascade"),
  check(
    "recruitment_candidate_identity_keys_key_type_check",
    sql`${table.keyType} IN ('phone','email','id_card_hash','resume_sha256','normalized_name')`,
  ),
  index("idx_rcik_lookup").on(table.accountGroupId, table.keyType, table.keyValue, table.candidateId),
]);

export const recruitmentCandidates = sqliteTable("recruitment_candidates", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  legacyId: text("legacy_id").notNull().default(""),
  ownerUsername: text("owner_username").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  currentTitle: text("current_title").notNull().default(""),
  experienceYears: integer("experience_years"),
  education: text("education").notNull().default(""),
  location: text("location").notNull().default(""),
  summary: text("summary").notNull().default(""),
  profilePayload: text("profile_payload").notNull().default("{}"),
  status: text("status").notNull().default("active"),
  version: integer("version").notNull().default(1),
  deletedAt: text("deleted_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  identityIndexed: integer("identity_indexed").notNull().default(0),
}, (table) => [
  index("recruitment_candidate_contact_idx").on(table.email, table.phone, table.updatedAt),
  check("recruitment_candidates_identity_indexed_check", sql`${table.identityIndexed} IN (0,1)`),
  index("idx_recruitment_candidates_identity_pending").on(table.accountGroupId, table.id)
    .where(sql`${table.identityIndexed}=0 AND ${table.deletedAt}='' AND ${table.status}<>'deleted'`),
]);

export const recruitmentDocuments = sqliteTable("recruitment_documents", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  documentType: text("document_type").notNull().default("attachment"),
  objectKey: text("object_key").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull().default(""),
  extractionStatus: text("extraction_status").notNull().default("pending"),
  extractedText: text("extracted_text").notNull().default(""),
  proposedFields: text("proposed_fields").notNull().default("{}"),
  confirmedFields: text("confirmed_fields").notNull().default("{}"),
  accessLevel: text("access_level").notNull().default("restricted"),
  retentionUntil: text("retention_until").notNull().default(""),
  extractionError: text("extraction_error").notNull().default(""),
  uploadedBy: text("uploaded_by").notNull(),
  version: integer("version").notNull().default(1),
  deletedAt: text("deleted_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_document_entity_idx").on(table.entityType, table.entityId, table.deletedAt, table.updatedAt),
]);

export const recruitmentExtractionRuns = sqliteTable("recruitment_extraction_runs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  documentId: text("document_id").notNull(),
  status: text("status").notNull().default("running"),
  extractor: text("extractor").notNull().default("manual"),
  extractorVersion: text("extractor_version").notNull().default("v1"),
  inputHash: text("input_hash").notNull().default(""),
  outputText: text("output_text").notNull().default(""),
  proposedFields: text("proposed_fields").notNull().default("{}"),
  errorMessage: text("error_message").notNull().default(""),
  createdBy: text("created_by").notNull(),
  startedAt: text("started_at").notNull(),
  completedAt: text("completed_at").notNull().default(""),
}, (table) => [
  index("recruitment_extraction_document_idx").on(table.documentId, table.startedAt),
]);

// 面试与反馈

export const recruitmentInterviewCalendar = sqliteTable("recruitment_interview_calendar", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  interviewId: text('interview_id').notNull(),
  appId: text('app_id').notNull(),
  tenantKey: text('tenant_key').notNull(),
  calendarId: text('calendar_id').notNull().default(''),
  eventId: text('event_id').notNull().default(''),
  idempotencyKey: text('idempotency_key').notNull(),
  state: text('state').notNull().default('pending'),
  sourceHash: text('source_hash').notNull().default(''),
  syncedAt: text('synced_at').notNull().default(''),
  errorCode: text('error_code').notNull().default(''),
  leaseToken: text('lease_token').notNull().default(''),
  leaseUntil: text('lease_until').notNull().default(''),
  createStartedAt: text('create_started_at').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.interviewId] }),
  index('recruitment_interview_calendar_work').on(table.accountGroupId, table.updatedAt),
]);

export const recruitmentInterviewFeedback = sqliteTable("recruitment_interview_feedback", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  interviewId: text("interview_id").notNull(),
  reviewerUsername: text("reviewer_username").notNull(),
  recommendation: text("recommendation").notNull().default("hold"),
  evidencePayload: text("evidence_payload").notNull().default("{}"),
  status: text("status").notNull().default("submitted"),
  version: integer("version").notNull().default(1),
  submittedAt: text("submitted_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_feedback_interview_idx").on(table.interviewId, table.submittedAt),
]);

export const recruitmentInterviewPreparations = sqliteTable("recruitment_interview_preparations", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  interviewId: text('interview_id').notNull(),
  sourceHash: text('source_hash').notNull(),
  actorHash: text('actor_hash').notNull(),
  inputHash: text('input_hash').notNull(),
  actorJson: text('actor_json').notNull(),
  inputJson: text('input_json').notNull(),
  state: text('state').notNull().default('queued'),
  html: text('html').notNull().default(''),
  errorCode: text('error_code').notNull().default(''),
  attemptCount: integer('attempt_count').notNull().default(0),
  leaseToken: text('lease_token').notNull().default(''),
  leaseUntil: text('lease_until').notNull().default(''),
  retryAt: text('retry_at').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.interviewId, table.sourceHash, table.actorHash] }),
  foreignKey({
    columns: [table.accountGroupId, table.interviewId],
    foreignColumns: [recruitmentInterviews.accountGroupId, recruitmentInterviews.id],
  }).onDelete('cascade'),
  index('recruitment_interview_preparations_work').on(
    table.accountGroupId,
    table.state,
    table.leaseUntil,
    table.retryAt,
  ),
]);

export const recruitmentInterviews = sqliteTable("recruitment_interviews", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  applicationId: text("application_id").notNull(),
  roundNumber: integer("round_number").notNull().default(1),
  interviewType: text("interview_type").notNull().default("structured"),
  title: text("title").notNull(),
  interviewerUsernames: text("interviewer_usernames").notNull().default("[]"),
  durationMinutes: integer("duration_minutes").notNull().default(60),
  scheduledAt: text("scheduled_at").notNull().default(""),
  meetingUrl: text("meeting_url").notNull().default(""),
  completedAt: text("completed_at").notNull().default(""),
  status: text("status").notNull().default("scheduled"),
  rubricSnapshot: text("rubric_snapshot").notNull().default("{}"),
  transcriptDocumentId: text("transcript_document_id").notNull().default(""),
  createdBy: text("created_by").notNull(),
  schedulerUserId: text("scheduler_user_id").notNull().default(""),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_interview_application_idx").on(table.applicationId, table.roundNumber, table.scheduledAt),
]);

// Offer、背调与入职回流

export const recruitmentBackgroundChecks = sqliteTable("recruitment_background_checks", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  offerId: text("offer_id").notNull(),
  applicationId: text("application_id").notNull(),
  candidateId: text("candidate_id").notNull(),
  candidateName: text("candidate_name").notNull(),
  candidateEmail: text("candidate_email").notNull(),
  positionTitle: text("position_title").notNull(),
  issuerScopeJson: text("issuer_scope_json").notNull(),
  contactName: text("contact_name").notNull(),
  contactPhone: text("contact_phone").notNull(),
  contactEmail: text("contact_email").notNull(),
  authorizationVersion: text("authorization_version").notNull(),
  authorizationText: text("authorization_text").notNull(),
  status: text("status").notNull(),
  version: integer("version").notNull().default(1),
  tokenHash: text("token_hash").notNull(),
  attemptId: text("attempt_id").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  settledAt: text("settled_at").notNull().default(""),
  sentAt: text("sent_at").notNull().default(""),
  submittedAt: text("submitted_at").notNull().default(""),
  revokedAt: text("revoked_at").notNull().default(""),
  payloadCipher: text("payload_cipher").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  smtpMessageId: text("smtp_message_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.offerId],
    foreignColumns: [recruitmentOfferDeliveries.accountGroupId, recruitmentOfferDeliveries.id],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountGroupId, table.applicationId],
    foreignColumns: [recruitmentApplications.accountGroupId, recruitmentApplications.id],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountGroupId, table.candidateId],
    foreignColumns: [recruitmentCandidates.accountGroupId, recruitmentCandidates.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.offerId),
  unique().on(table.tokenHash),
  check("recruitment_background_checks_issuer_scope_json_check", sql`json_valid(${table.issuerScopeJson})`),
  check(
    "recruitment_background_checks_status_check",
    sql`${table.status} IN('sending','sent','failed','unknown','submitted','revoked')`,
  ),
]);

export const recruitmentHireOutcomes = sqliteTable("recruitment_hire_outcomes", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  applicationId: text("application_id").notNull(),
  candidateId: text("candidate_id").notNull(),
  positionId: text("position_id").notNull().default(""),
  requisitionId: text("requisition_id").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
  employeeId: text("employee_id").notNull(),
  probationCaseId: text("probation_case_id").notNull().default(""),
  channelSource: text("channel_source").notNull().default(""),
  interviewerUsernamesJson: text("interviewer_usernames_json").notNull().default("[]"),
  hiredOn: text("hired_on").notNull(),
  probationOutcome: text("probation_outcome").notNull().default("in_progress"),
  probationDecidedAt: text("probation_decided_at").notNull().default(""),
  retentionDays: integer("retention_days").notNull().default(0),
  firstQualificationLevel: text("first_qualification_level").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.applicationId),
  check(
    "recruitment_hire_outcomes_probation_outcome_check",
    sql`${table.probationOutcome} IN ('in_progress', 'regularized', 'extended', 'not_passed', 'resigned_in_probation', 'manual_closed')`,
  ),
  index("idx_hire_outcomes_analytics").on(table.accountGroupId, table.probationOutcome, table.hiredOn),
]);

export const recruitmentOfferApprovalLinks = sqliteTable("recruitment_offer_approval_links", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  approvalId: text('approval_id').notNull(),
  applicationId: text('application_id').notNull(),
  offerDraftId: text('offer_draft_id').notNull(),
  version: integer('version').notNull().default(1),
  approverUserId: text('approver_user_id').notNull().references(() => forgeUsers.id),
  snapshotJson: text('snapshot_json').notNull(),
  snapshotHash: text('snapshot_hash').notNull(),
  requestKey: text('request_key').notNull(),
  requestHash: text('request_hash').notNull(),
  decisionRequestKey: text('decision_request_key').notNull().default(''),
  decisionRequestHash: text('decision_request_hash').notNull().default(''),
  expiresAt: text('expires_at').notNull(),
  retiredAt: text('retired_at').notNull().default(''),
  consumedAt: text('consumed_at').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.approvalId] }),
  uniqueIndex('recruitment_offer_request_once').on(table.accountGroupId, table.requestKey),
  uniqueIndex('recruitment_offer_active_once').on(table.accountGroupId, table.applicationId)
    .where(sql`${table.retiredAt}=''`),
  foreignKey({
    columns: [table.accountGroupId, table.approvalId],
    foreignColumns: [forgeApprovals.accountGroupId, forgeApprovals.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.applicationId],
    foreignColumns: [recruitmentApplications.accountGroupId, recruitmentApplications.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.offerDraftId],
    foreignColumns: [recruitmentOfferDrafts.accountGroupId, recruitmentOfferDrafts.id],
  }),
]);

export const recruitmentOfferApprovalPolicy = sqliteTable("recruitment_offer_approval_policy", {
  accountGroupId: text('account_group_id').primaryKey().notNull().references(() => accountGroups.id),
  enforcementEnabledAt: text('enforcement_enabled_at').notNull().default(''),
  acceptNewRequests: integer('accept_new_requests').notNull().default(0),
  approvalTtlHours: integer('approval_ttl_hours').notNull().default(72),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const recruitmentOfferDeliveries = sqliteTable("recruitment_offer_deliveries", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  applicationId: text("application_id").notNull(),
  candidateId: text("candidate_id").notNull(),
  applicationVersion: integer("application_version").notNull(),
  candidateVersion: integer("candidate_version").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull(),
  templateKind: text("template_kind").notNull(),
  issuerUserId: text("issuer_user_id").notNull(),
  issuerUsername: text("issuer_username").notNull(),
  issuerScopeJson: text("issuer_scope_json").notNull(),
  sourceJson: text("source_json").notNull(),
  sourceHash: text("source_hash").notNull(),
  manualJson: text("manual_json").notNull(),
  valuesJson: text("values_json").notNull(),
  documentBase64: text("document_base64").notNull(),
  documentHash: text("document_hash").notNull(),
  templateHash: text("template_hash").notNull(),
  templateVersion: text("template_version").notNull(),
  filename: text("filename").notNull(),
  paragraphsJson: text("paragraphs_json").notNull(),
  mailSnapshotJson: text("mail_snapshot_json").notNull(),
  ownerScopeJson: text("owner_scope_json").notNull().default("{}"),
  approvedDocumentHash: text("approved_document_hash").notNull().default(""),
  ownerComment: text("owner_comment").notNull().default(""),
  tokenHash: text("token_hash").notNull().default(""),
  attemptId: text("attempt_id").notNull().default(""),
  smtpMessageId: text("smtp_message_id").notNull().default(""),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  approvedAt: text("approved_at").notNull().default(""),
  sentAt: text("sent_at").notNull().default(""),
  respondedAt: text("responded_at").notNull().default(""),
  approvalBasis: text("approval_basis").notNull().default("platform_owner"),
  approvalProofJson: text("approval_proof_json").notNull().default("{}"),
  deliveryMode: text("delivery_mode").notNull().default("feishu_native"),
  offlineEvidenceDocId: text("offline_evidence_doc_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.applicationId],
    foreignColumns: [recruitmentApplications.accountGroupId, recruitmentApplications.id],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountGroupId, table.candidateId],
    foreignColumns: [recruitmentCandidates.accountGroupId, recruitmentCandidates.id],
  }).onDelete("cascade"),
  check(
    "recruitment_offer_deliveries_status_check",
    sql`${table.status} IN('draft','pending_owner','approved','rejected','sending','sent','uncertain','accepted','declined','revoked')`,
  ),
  check("recruitment_offer_deliveries_template_kind_check", sql`${table.templateKind} IN('social','campus')`),
  check("recruitment_offer_deliveries_issuer_scope_json_check", sql`json_valid(${table.issuerScopeJson})`),
  check("recruitment_offer_deliveries_source_json_check", sql`json_valid(${table.sourceJson})`),
  check("recruitment_offer_deliveries_manual_json_check", sql`json_valid(${table.manualJson})`),
  check("recruitment_offer_deliveries_values_json_check", sql`json_valid(${table.valuesJson})`),
  check("recruitment_offer_deliveries_paragraphs_json_check", sql`json_valid(${table.paragraphsJson})`),
  check("recruitment_offer_deliveries_mail_snapshot_json_check", sql`json_valid(${table.mailSnapshotJson})`),
  check("recruitment_offer_deliveries_owner_scope_json_check", sql`json_valid(${table.ownerScopeJson})`),
  check(
    "recruitment_offer_deliveries_approval_basis_check",
    sql`${table.approvalBasis} IN('platform_owner','feishu_final_document')`,
  ),
  check("recruitment_offer_deliveries_approval_proof_json_check", sql`json_valid(${table.approvalProofJson})`),
  check(
    "recruitment_offer_deliveries_delivery_mode_check",
    sql`${table.deliveryMode} IN ('feishu_native', 'offline_recorded')`,
  ),
  uniqueIndex("recruitment_offer_deliveries_active").on(table.accountGroupId, table.applicationId)
    .where(sql`${table.status} NOT IN ('revoked', 'rejected', 'declined')`),
  uniqueIndex("recruitment_offer_deliveries_token").on(table.tokenHash).where(sql`${table.tokenHash}<>''`),
]);

export const recruitmentOfferDrafts = sqliteTable("recruitment_offer_drafts", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  id: text('id').notNull(),
  applicationId: text('application_id').notNull(),
  version: integer('version').notNull(),
  termsJson: text('terms_json').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('recruitment_offer_draft_version').on(table.accountGroupId, table.applicationId, table.version),
  foreignKey({
    columns: [table.accountGroupId, table.applicationId],
    foreignColumns: [recruitmentApplications.accountGroupId, recruitmentApplications.id],
  }),
]);

// 推荐与飞书交付

export const recruitmentRecommendationDeliveries = sqliteTable("recruitment_recommendation_deliveries", {
  accountGroupId: text('account_group_id').notNull().references(()=>accountGroups.id),
  id: text('id').notNull(),
  recommendationId: text('recommendation_id').notNull(),
  userId: text('user_id').notNull(),
  username: text('username').notNull(),
  displayName: text('display_name').notNull(),
  bindingId: text('binding_id').notNull(),
  appId: text('app_id').notNull(),
  tenantKey: text('tenant_key').notNull(),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  firstAttemptAt: text('first_attempt_at').notNull().default(''),
  availableAt: text('available_at').notNull(),
  leaseUntil: text('lease_until').notNull().default(''),
  leaseToken: text('lease_token').notNull().default(''),
  messageId: text('message_id').notNull().default(''),
  errorCode: text('error_code').notNull().default(''),
  sentAt: text('sent_at').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  replyDecision: text('reply_decision').notNull().default('pending'),
  replyAvailableTime: text('reply_available_time').notNull().default(''),
  replyReason: text('reply_reason').notNull().default(''),
  repliedAt: text('replied_at').notNull().default(''),
  replyNotifyStatus: text('reply_notify_status').notNull().default('pending'),
  replyNotifyBindingId: text('reply_notify_binding_id').notNull().default(''),
  replyNotifyAppId: text('reply_notify_app_id').notNull().default(''),
  replyNotifyTenantKey: text('reply_notify_tenant_key').notNull().default(''),
  replyNotifyOpenId: text('reply_notify_open_id').notNull().default(''),
  replyNotifyAttempts: integer('reply_notify_attempts').notNull().default(0),
  replyNotifyFirstAttemptAt: text('reply_notify_first_attempt_at').notNull().default(''),
  replyNotifyLeaseToken: text('reply_notify_lease_token').notNull().default(''),
  replyNotifyLeaseUntil: text('reply_notify_lease_until').notNull().default(''),
  replyNotifyMessageId: text('reply_notify_message_id').notNull().default(''),
  replyNotifyErrorCode: text('reply_notify_error_code').notNull().default(''),
  replyNotifyAvailableAt: text('reply_notify_available_at').notNull().default(''),
  replyNotifySentAt: text('reply_notify_sent_at').notNull().default(''),
  directoryPersonId: text("directory_person_id").notNull().default(""),
  recipientOpenId: text("recipient_open_id").notNull().default(""),
  recipientUnionId: text("recipient_union_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('recruitment_recommendation_deliveries_recipient_idx').on(
    table.accountGroupId,
    table.recommendationId,
    table.userId,
  ),
  index('recruitment_recommendation_deliveries_dispatch_idx').on(
    table.accountGroupId,
    table.status,
    table.availableAt,
  ),
  index('recruitment_recommendation_reply_notify_idx').on(
    table.accountGroupId,
    table.replyNotifyStatus,
    table.replyNotifyAvailableAt,
  ).where(sql`${table.repliedAt}<>''`),
  check('recruitment_recommendation_delivery_status', sql`${table.status} IN('pending','sending','sent','failed','skipped','uncertain')`),
  check('recruitment_recommendation_reply_decision', sql`${table.replyDecision} IN('pending','arrange_interview','not_suitable')`),
  check('recruitment_recommendation_reply_notify_status', sql`${table.replyNotifyStatus} IN('pending','sending','sent','failed','skipped','uncertain')`),
  foreignKey({
    columns: [table.accountGroupId, table.recommendationId],
    foreignColumns: [recruitmentRecommendations.accountGroupId, recruitmentRecommendations.id],
  }).onDelete('cascade'),
  index("recommendation_directory_recipient").on(
    table.accountGroupId,
    table.appId,
    table.tenantKey,
    table.recipientOpenId,
    table.recommendationId,
  ).where(sql`${table.directoryPersonId}<>''`),
]);

export const recruitmentRecommendationFiles = sqliteTable("recruitment_recommendation_files", {
  accountGroupId: text('account_group_id').notNull().references(()=>accountGroups.id),
  id: text('id').notNull(),
  deliveryId: text('delivery_id').notNull(),
  documentId: text('document_id').notNull(),
  originalName: text('original_name').notNull(),
  openId: text('open_id').notNull(),
  status: text('status').notNull().default('pending'),
  fileKey: text('file_key').notNull().default(''),
  messageId: text('message_id').notNull().default(''),
  errorCode: text('error_code').notNull().default(''),
  attempts: integer('attempts').notNull().default(0),
  firstAttemptAt: text('first_attempt_at').notNull().default(''),
  sendStartedAt: text('send_started_at').notNull().default(''),
  availableAt: text('available_at').notNull(),
  leaseToken: text('lease_token').notNull().default(''),
  leaseUntil: text('lease_until').notNull().default(''),
  sentAt: text('sent_at').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('recruitment_recommendation_files_document_idx').on(
    table.accountGroupId,
    table.deliveryId,
    table.documentId,
  ),
  index('recruitment_recommendation_files_dispatch_idx').on(table.accountGroupId, table.status, table.availableAt),
  foreignKey({
    columns: [table.accountGroupId, table.deliveryId],
    foreignColumns: [recruitmentRecommendationDeliveries.accountGroupId, recruitmentRecommendationDeliveries.id],
  }).onDelete('cascade'),
  check('recruitment_recommendation_file_status', sql`${table.status} IN('pending','sending','sent','failed','skipped','uncertain')`),
]);

export const recruitmentRecommendations = sqliteTable("recruitment_recommendations", {
  accountGroupId: text('account_group_id').notNull().references(()=>accountGroups.id),
  id: text('id').notNull(),
  applicationId: text('application_id').notNull(),
  candidateId: text('candidate_id').notNull(),
  senderUserId: text('sender_user_id').notNull(),
  senderUsername: text('sender_username').notNull(),
  senderScopeJson: text('sender_scope_json').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  requestHash: text('request_hash').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  createdAt: text('created_at').notNull(),
  attachmentMode: text('attachment_mode').notNull().default('link_only'),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('recruitment_recommendations_request_idx').on(
    table.accountGroupId,
    table.senderUserId,
    table.idempotencyKey,
  ),
  index('recruitment_recommendations_application_idx').on(table.accountGroupId, table.applicationId, table.createdAt),
  foreignKey({
    columns: [table.accountGroupId, table.applicationId],
    foreignColumns: [recruitmentApplications.accountGroupId, recruitmentApplications.id],
  }).onDelete('cascade'),
  foreignKey({
    columns: [table.accountGroupId, table.candidateId],
    foreignColumns: [recruitmentCandidates.accountGroupId, recruitmentCandidates.id],
  }).onDelete('cascade'),
  check('recruitment_recommendation_snapshot_json', sql`json_valid(${table.snapshotJson})`),
  check('recruitment_recommendation_sender_scope_json', sql`json_valid(${table.senderScopeJson})`),
]);

// 招聘邮件

export const recruitmentMailAnalyses = sqliteTable("recruitment_mail_analyses", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  inboxId: text("inbox_id").notNull(),
  jobId: text("job_id").notNull(),
  jobTitle: text("job_title").notNull(),
  analysisPayload: text("analysis_payload").notNull().default("{}"),
  model: text("model").notNull().default(""),
  status: text("status").notNull().default("succeeded"),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_mail_analysis_inbox_idx").on(table.inboxId, table.createdAt),
]);

export const recruitmentMailConnections = sqliteTable("recruitment_mail_connections", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  provider: text("provider").notNull().default("feishu"),
  ownerUsername: text("owner_username").notNull(),
  appId: text("app_id").notNull(),
  appSecretCipher: text("app_secret_cipher").notNull(),
  accessTokenCipher: text("access_token_cipher").notNull().default(""),
  refreshTokenCipher: text("refresh_token_cipher").notNull().default(""),
  tokenExpiresAt: text("token_expires_at").notNull().default(""),
  mailboxId: text("mailbox_id").notNull().default("me"),
  folderId: text("folder_id").notNull().default("INBOX"),
  status: text("status").notNull().default("configured"),
  oauthState: text("oauth_state").notNull().default(""),
  oauthStateExpiresAt: text("oauth_state_expires_at").notNull().default(""),
  lastSyncAt: text("last_sync_at").notNull().default(""),
  lastError: text("last_error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  executionScope: text("execution_scope").notNull().default(""),
  imapCursor: text("imap_cursor").notNull().default(""),
  imapValidity: text("imap_validity").notNull().default(""),
  syncLeaseToken: text("sync_lease_token").notNull().default(""),
  syncLeaseUntil: text("sync_lease_until").notNull().default(""),
}, (table) => [
  index("recruitment_mail_connection_owner_idx").on(table.ownerUsername, table.updatedAt),
  index("recruitment_mail_connection_state_idx").on(table.oauthState),
]);

export const recruitmentMailInbox = sqliteTable("recruitment_mail_inbox", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  connectionId: text("connection_id").notNull(),
  providerMessageId: text("provider_message_id").notNull(),
  attachmentId: text("attachment_id").notNull(),
  smtpMessageId: text("smtp_message_id").notNull().default(""),
  threadId: text("thread_id").notNull().default(""),
  senderName: text("sender_name").notNull().default(""),
  senderEmail: text("sender_email").notNull().default(""),
  subject: text("subject").notNull().default(""),
  receivedAt: text("received_at").notNull().default(""),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull().default("application/octet-stream"),
  fileSize: integer("file_size").notNull().default(0),
  objectKey: text("object_key").notNull().default(""),
  sha256: text("sha256").notNull().default(""),
  status: text("status").notNull().default("needs_review"),
  candidateName: text("candidate_name").notNull().default(""),
  candidateEmail: text("candidate_email").notNull().default(""),
  candidatePhone: text("candidate_phone").notNull().default(""),
  resumeExcerpt: text("resume_excerpt").notNull().default(""),
  linkedJobIds: text("linked_job_ids").notNull().default("[]"),
  suggestedJobIds: text("suggested_job_ids").notNull().default("[]"),
  duplicateTalentIds: text("duplicate_talent_ids").notNull().default("[]"),
  talentRecordId: text("talent_record_id").notNull().default(""),
  reviewNote: text("review_note").notNull().default(""),
  errorMessage: text("error_message").notNull().default(""),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastAttemptAt: text("last_attempt_at").notNull().default(""),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewedAt: text("reviewed_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  jobDecision: text("job_decision").notNull().default("pending"),
  jobReason: text("job_reason").notNull().default(""),
}, (table) => [
  uniqueIndex("recruitment_mail_inbox_source_idx").on(
    table.connectionId,
    table.providerMessageId,
    table.attachmentId,
  ),
  index("recruitment_mail_inbox_status_idx").on(table.connectionId, table.status, table.receivedAt),
  index("recruitment_mail_inbox_hash_idx").on(table.sha256),
]);

export const recruitmentMailRuns = sqliteTable("recruitment_mail_runs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  connectionId: text("connection_id").notNull(),
  triggerType: text("trigger_type").notNull(),
  status: text("status").notNull().default("running"),
  scannedCount: integer("scanned_count").notNull().default(0),
  importedCount: integer("imported_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  errorMessage: text("error_message").notNull().default(""),
  actorUsername: text("actor_username").notNull().default("system"),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at").notNull().default(""),
}, (table) => [
  index("recruitment_mail_runs_connection_idx").on(table.connectionId, table.startedAt),
]);

// 共享对标公司、外部联系人与勿联策略

export const roleTargetCompanies = sqliteTable("role_target_companies", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  roleId: text("role_id").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
  companyId: text("company_id").notNull(),
  targetTitle: text("target_title").notNull().default(""),
  reason: text("reason").notNull().default(""),
  priority: integer("priority").notNull().default(2),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.companyId],
    foreignColumns: [sharedTargetCompanies.accountGroupId, sharedTargetCompanies.id],
  }).onDelete("cascade"),
  check("role_target_companies_priority_check", sql`${table.priority} BETWEEN 1 AND 3`),
  index("idx_rtc_company").on(table.accountGroupId, table.companyId),
]);

export const sharedExternalContacts = sqliteTable("shared_external_contacts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  companyId: text("company_id").notNull().default(""),
  orgPositionId: text("org_position_id").notNull().default(""),
  contactKind: text("contact_kind").notNull(),
  name: text("name").notNull(),
  title: text("title").notNull().default(""),
  contactInfo: text("contact_info").notNull().default(""),
  relationshipNote: text("relationship_note").notNull().default(""),
  ownerUsername: text("owner_username").notNull(),
  status: text("status").notNull().default("active"),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "shared_external_contacts_contact_kind_check",
    sql`${table.contactKind} IN ('company_contact', 'referral', 'hunter')`,
  ),
  check("shared_external_contacts_status_check", sql`${table.status} IN ('active', 'archived')`),
]);

export const sharedTargetCompanies = sqliteTable("shared_target_companies", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  normalizedCompanyKey: text("normalized_company_key").notNull(),
  name: text("name").notNull(),
  aliasesJson: text("aliases_json").notNull().default("[]"),
  industry: text("industry").notNull().default(""),
  city: text("city").notNull().default(""),
  scaleLabel: text("scale_label").notNull().default(""),
  notes: text("notes").notNull().default(""),
  researchCacheJson: text("research_cache_json").notNull().default("{}"),
  status: text("status").notNull().default("active"),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.normalizedCompanyKey),
  check("shared_target_companies_status_check", sql`${table.status} IN ('active', 'archived')`),
]);

export const talentContactPolicies = sqliteTable("talent_contact_policies", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  candidateId: text("candidate_id").notNull().default(""),
  leadId: text("lead_id").notNull().default(""),
  identityKeyType: text("identity_key_type").notNull().default(""),
  identityKeyValue: text("identity_key_value").notNull().default(""),
  policyStatus: text("policy_status").notNull(),
  cooldownUntil: text("cooldown_until").notNull().default(""),
  reason: text("reason").notNull(),
  sourceModule: text("source_module").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("talent_contact_policies_identity_key_type_check", sql`${table.identityKeyType} IN ('', 'phone', 'email')`),
  check(
    "talent_contact_policies_policy_status_check",
    sql`${table.policyStatus} IN ('allowed', 'cooldown', 'do_not_contact')`,
  ),
  check("talent_contact_policies_source_module_check", sql`${table.sourceModule} IN ('talent_map', 'recruitment')`),
  index("idx_tcp_candidate").on(table.accountGroupId, table.candidateId).where(sql`${table.candidateId} <> ''`),
  index("idx_tcp_identity").on(table.accountGroupId, table.identityKeyType, table.identityKeyValue)
    .where(sql`${table.identityKeyValue} <> ''`),
  index("idx_tcp_lead").on(table.accountGroupId, table.leadId).where(sql`${table.leadId} <> ''`),
]);

// 招聘人才库与历史迁移

export const recruitmentLegacyIdMap = sqliteTable("recruitment_legacy_id_map", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  legacyType: text("legacy_type").notNull(),
  legacyId: text("legacy_id").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  sourceHash: text("source_hash").notNull().default(""),
  relationshipSnapshot: text("relationship_snapshot").notNull().default("{}"),
  migrationRunId: text("migration_run_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("recruitment_legacy_map_unique_idx").on(table.legacyType, table.legacyId, table.targetType),
  index("recruitment_legacy_map_target_idx").on(table.targetType, table.targetId),
]);

export const recruitmentLibraryRecords = sqliteTable("recruitment_library_records", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  status: text("status").notNull().default("draft"),
  linkedJobIds: text("linked_job_ids").notNull().default("[]"),
  sourceSubmodule: text("source_submodule").notNull().default(""),
  payload: text("payload").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("recruitment_library_username_kind_idx").on(table.username, table.kind, table.updatedAt),
]);

export const recruitmentMigrationRuns = sqliteTable("recruitment_migration_runs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  status: text("status").notNull().default("running"),
  jobCountBefore: integer("job_count_before").notNull().default(0),
  talentCountBefore: integer("talent_count_before").notNull().default(0),
  linkCountBefore: integer("link_count_before").notNull().default(0),
  mailCountBefore: integer("mail_count_before").notNull().default(0),
  requisitionCountAfter: integer("requisition_count_after").notNull().default(0),
  candidateCountAfter: integer("candidate_count_after").notNull().default(0),
  applicationCountAfter: integer("application_count_after").notNull().default(0),
  analysisCountAfter: integer("analysis_count_after").notNull().default(0),
  errorMessage: text("error_message").notNull().default(""),
  startedBy: text("started_by").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at").notNull().default(""),
}, (table) => [
  index("recruitment_migration_run_status_idx").on(table.status, table.startedAt),
]);

export const recruitmentRecycleItems = sqliteTable("recruitment_recycle_items", {
  id: text("id").primaryKey(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  title: text("title").notNull(),
  snapshotPayload: text("snapshot_payload").notNull().default("{}"),
  status: text("status").notNull().default("active"),
  deletedBy: text("deleted_by").notNull(),
  deletedAt: text("deleted_at").notNull(),
  restoredBy: text("restored_by").notNull().default(""),
  restoredAt: text("restored_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  unique().on(table.accountGroupId, table.id),
  uniqueIndex("recruitment_recycle_active_entity_idx").on(table.accountGroupId, table.entityType, table.entityId)
    .where(sql`${table.status} = 'active'`),
  index("recruitment_recycle_items_account_group_idx").on(table.accountGroupId),
  index("recruitment_recycle_status_idx").on(table.status, table.deletedAt),
]);
