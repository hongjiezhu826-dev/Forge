import { sql } from "drizzle-orm";
import { blob, check, customType, foreignKey, index, integer, primaryKey, real, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { accountGroupMemberships, accountGroups, forgeOrganizationOptions, forgeUsers } from "./core.ts";
import { employeeRecords } from "./employee.ts";

const untyped = customType<{ data: unknown }>({ dataType: () => "" });

// 项目、工作区与协作

export const feishuChatProjects = sqliteTable("feishu_chat_projects", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  chatId: text("chat_id").notNull(),
  projectId: text("project_id").notNull(),
  boundBy: text("bound_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  appId: text("app_id").notNull().default(""),
  tenantKey: text("tenant_key").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  notificationsEnabled: integer("notifications_enabled").notNull().default(0),
  revision: integer("revision").notNull().default(1),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.chatId] }),
  check("feishu_chat_projects_enabled_check", sql`${table.enabled} IN (0,1)`),
  check("feishu_chat_projects_notifications_enabled_check", sql`${table.notificationsEnabled} IN (0,1)`),
  uniqueIndex("feishu_project_broadcast_chat").on(table.accountGroupId, table.projectId)
    .where(sql`${table.enabled}=1 AND ${table.notificationsEnabled}=1`),
]);

export const feishuGroupOutbox = sqliteTable("feishu_group_outbox", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  sourceId: text("source_id").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  transport: text("transport").notNull().default(""),
  targetId: text("target_id").notNull().default(""),
  bindingRevision: integer("binding_revision").notNull().default(0),
  messageId: text("message_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("feishu_group_outbox_status_check", sql`${table.status} IN ('pending','sending','sent','skipped','failed')`),
  check("feishu_group_outbox_transport_check", sql`${table.transport} IN ('','chat','webhook')`),
  index("feishu_group_queue").on(table.status, table.availableAt, table.leaseUntil),
]);

export const feishuProjectWebhooks = sqliteTable("feishu_project_webhooks", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  webhookUrl: text("webhook_url").notNull(),
  secret: text("secret").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId] }),
  check("feishu_project_webhooks_enabled_check", sql`${table.enabled} IN (0,1)`),
]);

export const forgeProjects = sqliteTable("forge_projects", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  businessUnit: text("business_unit").notNull(),
  owner: text("owner").notNull(),
  classification: text("classification").notNull(),
  primaryRoute: text("primary_route").notNull(),
  updatedAt: text("updated_at").notNull(),
  payload: text("payload").notNull(),
}, (table) => [
  index("forge_projects_updated_at_idx").on(table.updatedAt),
]);

// 外键的延迟检查属性由 SQL 迁移管理。
export const forgeWorkspaceMembers = sqliteTable("forge_workspace_members", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  workspaceId: text("workspace_id").notNull(),
  username: text("username").notNull(),
  workspaceRole: text("workspace_role").notNull().default("member"),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.workspaceId, table.username] }),
  foreignKey({
    columns: [table.accountGroupId, table.workspaceId],
    foreignColumns: [forgeWorkspaces.accountGroupId, forgeWorkspaces.id],
  }),
  index("forge_workspace_members_account_group_idx").on(table.accountGroupId),
  index("forge_workspace_members_user_idx").on(table.accountGroupId, table.username, table.status, table.updatedAt),
]);

export const forgeWorkspaces = sqliteTable("forge_workspaces", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  index("forge_workspaces_account_group_idx").on(table.accountGroupId),
]);

export const projectAcceptanceCheckEvents = sqliteTable("project_acceptance_check_events", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  comparisonId: text("comparison_id").notNull(),
  checkId: text("check_id").notNull(),
  verdict: text("verdict").notNull(),
  reason: text("reason").notNull(),
  actorId: text("actor_id").notNull(),
  actorLabel: text("actor_label").notNull(),
  revision: integer("revision").notNull(),
  requestKey: text("request_key").notNull(),
  inputDigest: text("input_digest").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.comparisonId],
    foreignColumns: [projectDeliverableComparisons.accountGroupId, projectDeliverableComparisons.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.actorId, table.requestKey),
]);

export const projectAcceptanceChecklistEvents = sqliteTable("project_acceptance_checklist_events", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  deliverableId: text("deliverable_id").notNull(),
  checklistId: text("checklist_id").notNull(),
  checklistRevision: integer("checklist_revision").notNull(),
  snapshot: text("snapshot").notNull(),
  decision: text("decision").notNull(),
  decidedBy: text("decided_by").notNull(),
  decidedAt: text("decided_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  check("project_acceptance_checklist_events_decision_check", sql`${table.decision} IN ('accepted','returned')`),
]);

export const projectAcceptanceChecklists = sqliteTable("project_acceptance_checklists", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  taskId: text("task_id").notNull(),
  deliverableId: text("deliverable_id").notNull(),
  standardSnapshot: text("standard_snapshot").notNull(),
  itemsJson: text("items_json").notNull(),
  revision: integer("revision").notNull().default(1),
  confirmedBy: text("confirmed_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.deliverableId),
  unique().on(table.accountGroupId, table.id),
]);

export const projectAcceptanceChecks = sqliteTable("project_acceptance_checks", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  comparisonId: text("comparison_id").notNull(),
  commentId: text("comment_id").notNull(),
  sourceDeliverableId: text("source_deliverable_id").notNull(),
  commentRevision: integer("comment_revision").notNull(),
  commentContent: text("comment_content").notNull(),
  commentAuthor: text("comment_author").notNull(),
  status: text("status").notNull().default("pending"),
  aiVerdict: text("ai_verdict"),
  evidenceJson: text("evidence_json").notNull().default("[]"),
  aiReason: text("ai_reason").notNull().default(""),
  error: text("error").notNull().default(""),
  finalVerdict: text("final_verdict"),
  revision: integer("revision").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.comparisonId],
    foreignColumns: [projectDeliverableComparisons.accountGroupId, projectDeliverableComparisons.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.id),
  unique().on(table.accountGroupId, table.comparisonId, table.commentId),
]);

export const projectAcceptanceComments = sqliteTable("project_acceptance_comments", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  groupId: text("group_id").notNull(),
  sourceDeliverableId: text("source_deliverable_id").notNull(),
  content: text("content").notNull(),
  authorId: text("author_id").notNull(),
  revision: integer("revision").notNull().default(1),
  importId: text("import_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  retiredAt: text("retired_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.groupId],
    foreignColumns: [projectDeliverableGroups.accountGroupId, projectDeliverableGroups.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.id),
  index("project_acceptance_comment_source").on(table.accountGroupId, table.groupId, table.sourceDeliverableId),
]);

export const projectAcceptanceNoteImports = sqliteTable("project_acceptance_note_imports", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  sourceDeliverableId: text("source_deliverable_id").notNull(),
  sourceFingerprint: text("source_fingerprint").notNull(),
  sourceSnapshot: text("source_snapshot").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.sourceDeliverableId, table.sourceFingerprint),
]);

export const projectCollaborationEvents = sqliteTable("project_collaboration_events", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  id: text("id").notNull(),
  eventType: text("event_type").notNull(),
  actor: text("actor").notNull(),
  subjectId: text("subject_id").notNull(),
  createdAt: text("created_at").notNull(),
  processedAt: text("processed_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  index("project_collaboration_events_pending").on(table.processedAt, table.accountGroupId, table.projectId),
]);

export const projectCollaborationSettings = sqliteTable("project_collaboration_settings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  enabled: integer("enabled").notNull().default(1),
  daysJson: text("days_json").notNull().default("[2,1,0]"),
  overdue: integer("overdue").notNull().default(1),
  revision: integer("revision").notNull().default(1),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
]);

export const projectComments = sqliteTable("project_comments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  id: text("id").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  author: text("author").notNull(),
  content: text("content").notNull(),
  mentionsJson: text("mentions_json").notNull().default("[]"),
  requestKey: text("request_key").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.author, table.requestKey),
  check("project_comments_target_type_check", sql`${table.targetType} IN ('task','milestone')`),
  index("project_comments_target").on(
    table.accountGroupId,
    table.projectId,
    table.targetType,
    table.targetId,
    table.createdAt,
  ),
]);

export const projectDeliverableComparisonAttempts = sqliteTable("project_deliverable_comparison_attempts", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  comparisonId: text("comparison_id").notNull(),
  actorId: text("actor_id").notNull(),
  attempt: integer("attempt").notNull(),
  centralRunId: text("central_run_id").notNull().default(""),
  inputJson: text("input_json").notNull(),
  status: text("status").notNull().default("queued"),
  providerCalls: integer("provider_calls").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.comparisonId],
    foreignColumns: [projectDeliverableComparisons.accountGroupId, projectDeliverableComparisons.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.comparisonId, table.attempt),
  index("project_comparison_attempt_run").on(table.accountGroupId, table.centralRunId),
]);

export const projectDeliverableComparisons = sqliteTable("project_deliverable_comparisons", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  groupId: text("group_id").notNull(),
  baselineId: text("baseline_id").notNull(),
  targetId: text("target_id").notNull(),
  groupRevision: integer("group_revision").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  inputDigest: text("input_digest").notNull(),
  createdBy: text("created_by").notNull(),
  requestKey: text("request_key").notNull(),
  status: text("status").notNull().default("queued"),
  revision: integer("revision").notNull().default(1),
  attempt: integer("attempt").notNull().default(1),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.id),
  unique().on(table.accountGroupId, table.createdBy, table.requestKey),
  index("project_comparison_group").on(table.accountGroupId, table.groupId, table.createdAt),
]);

export const projectDeliverableGroupVersions = sqliteTable("project_deliverable_group_versions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  groupId: text("group_id").notNull(),
  deliverableId: text("deliverable_id").notNull(),
  ordinal: integer("ordinal").notNull(),
  linkedBy: text("linked_by").notNull(),
  linkedAt: text("linked_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.deliverableId] }),
  foreignKey({
    columns: [table.accountGroupId, table.groupId],
    foreignColumns: [projectDeliverableGroups.accountGroupId, projectDeliverableGroups.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.groupId, table.ordinal),
  check("project_deliverable_group_versions_ordinal_check", sql`${table.ordinal}>0`),
]);

export const projectDeliverableGroups = sqliteTable("project_deliverable_groups", {
  id: text("id"),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  taskId: text("task_id").notNull(),
  title: text("title").notNull(),
  revision: integer("revision").notNull().default(1),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at").notNull().default(""),
  requestKey: text("request_key").notNull(),
  inputDigest: text("input_digest").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.id),
  unique().on(table.accountGroupId, table.createdBy, table.requestKey),
  index("project_deliverable_group_task").on(table.accountGroupId, table.projectId, table.taskId),
]);

export const projectDeliverableLensRequests = sqliteTable("project_deliverable_lens_requests", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  requestKey: text("request_key").notNull(),
  inputDigest: text("input_digest").notNull(),
  resultJson: text("result_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.actorId, table.action, table.requestKey] }),
]);

export const projectDeliverables = sqliteTable("project_deliverables", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  taskId: text("task_id").notNull(),
  uploaderUsername: text("uploader_username").notNull(),
  note: text("note").notNull(),
  sourceName: text("source_name").notNull(),
  sourceObjectKey: text("source_object_key").notNull(),
  sourceType: text("source_type").notNull(),
  sourceSize: integer("source_size").notNull(),
  extractedText: text("extracted_text").notNull(),
  visibility: text("visibility").notNull().default("project"),
  version: integer("version").notNull().default(1),
  aiStatus: text("ai_status").notNull().default("idle"),
  aiReview: text("ai_review").notNull().default(""),
  acceptanceStatus: text("acceptance_status").notNull().default("pending"),
  acceptanceNote: text("acceptance_note").notNull().default(""),
  decidedBy: text("decided_by").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("project_deliverables_project_idx").on(table.projectId, table.taskId, table.createdAt),
]);

export const projectFeedback = sqliteTable("project_feedback", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  projectName: text("project_name").notNull(),
  username: text("username").notNull(),
  adoption: text("adoption").notNull(),
  changeSummary: text("change_summary").notNull(),
  outcome: text("outcome").notNull(),
  outcomeSignal: text("outcome_signal").notNull(),
  knowledgeIds: text("knowledge_ids").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("project_feedback_created_at_idx").on(table.createdAt),
  index("project_feedback_project_idx").on(table.projectId, table.createdAt),
]);

export const projectHubs = sqliteTable("project_hubs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  name: text("name").notNull(),
  source: text("source").notNull(),
  status: text("status").notNull(),
  payload: text("payload").notNull(),
  deletedAt: text("deleted_at").notNull().default(""),
  version: integer("version").notNull().default(1),
  workspaceId: text("workspace_id").notNull().default("ws_default"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  lifecycle: text("lifecycle").notNull().default("active"),
  feishuGroupTransport: text("feishu_group_transport").notNull().default(""),
}, (table) => [
  index("project_hubs_username_idx").on(table.username, table.updatedAt),
  index("project_hubs_status_idx").on(table.username, table.status),
  index("project_hubs_deleted_idx").on(table.deletedAt, table.updatedAt),
  check("project_hubs_lifecycle_check", sql`${table.lifecycle} IN ('active','paused','completed','archived')`),
  check("project_hubs_feishu_group_transport_check", sql`${table.feishuGroupTransport} IN ('','chat')`),
]);

export const projectMeetingActionDrafts = sqliteTable("project_meeting_action_drafts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  extractionId: text("extraction_id").notNull(),
  draftJson: text("draft_json").notNull(),
  fingerprint: text("fingerprint").notNull(),
  confirmedAt: text("confirmed_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.extractionId],
    foreignColumns: [projectMeetingExtractions.accountGroupId, projectMeetingExtractions.id],
  }),
]);

export const projectMeetingActionLinks = sqliteTable("project_meeting_action_links", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  extractionId: text("extraction_id").notNull(),
  draftId: text("draft_id").notNull(),
  sourceId: text("source_id").notNull(),
  projectId: text("project_id").notNull(),
  documentToken: text("document_token").notNull(),
  fingerprint: text("fingerprint").notNull(),
  taskId: text("task_id").notNull(),
  confirmedBy: text("confirmed_by").notNull().references(() => forgeUsers.id),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.extractionId, table.draftId] }),
  foreignKey({
    columns: [table.accountGroupId, table.draftId],
    foreignColumns: [projectMeetingActionDrafts.accountGroupId, projectMeetingActionDrafts.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.sourceId],
    foreignColumns: [projectMeetingSources.accountGroupId, projectMeetingSources.id],
  }),
]);

export const projectMeetingActionReceipts = sqliteTable("project_meeting_action_receipts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  actorUserId: text("actor_user_id").notNull().references(() => forgeUsers.id),
  requestKey: text("request_key").notNull(),
  inputHash: text("input_hash").notNull(),
  inputJson: text("input_json").notNull(),
  resultJson: text("result_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.actorUserId, table.requestKey] }),
]);

export const projectMeetingExtractions = sqliteTable("project_meeting_extractions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  sourceId: text("source_id").notNull(),
  projectId: text("project_id").notNull(),
  meetingId: text("meeting_id").notNull(),
  actorUserId: text("actor_user_id").notNull().references(() => forgeUsers.id),
  requestKey: text("request_key").notNull(),
  requestDigest: text("request_digest").notNull(),
  promptVersion: text("prompt_version").notNull(),
  schemaVersion: text("schema_version").notNull(),
  centralRunId: text("central_run_id").notNull().default(""),
  workId: text("work_id").notNull().default(""),
  inputJson: text("input_json").notNull().default("{}"),
  backgroundRefs: text("background_refs").notNull().default("[]"),
  status: text("status").notNull().default("queued"),
  revision: integer("revision").notNull().default(1),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex("project_meeting_extractions_unique_1").on(table.accountGroupId, table.actorUserId, table.requestKey),
  foreignKey({
    columns: [table.accountGroupId, table.sourceId],
    foreignColumns: [projectMeetingSources.accountGroupId, projectMeetingSources.id],
  }),
]);

export const projectMeetingSources = sqliteTable("project_meeting_sources", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  meetingId: text("meeting_id").notNull(),
  meetingRevision: integer("meeting_revision").notNull(),
  importedBy: text("imported_by").notNull().references(() => forgeUsers.id),
  grantVersion: integer("grant_version").notNull(),
  bindingId: text("binding_id").notNull(),
  bindingUpdatedAt: text("binding_updated_at").notNull(),
  documentToken: text("document_token").notNull(),
  revision: text("revision").notNull(),
  sourceHash: text("source_hash").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex("project_meeting_sources_unique_1").on(
    table.accountGroupId,
    table.importedBy,
    table.projectId,
    table.meetingId,
    table.documentToken,
    table.revision,
    table.sourceHash,
    table.grantVersion,
    table.meetingRevision,
  ),
]);

export const projectMembers = sqliteTable("project_members", {
  accountGroupId: text("account_group_id").notNull(),
  projectId: text("project_id").notNull(),
  username: text("username").notNull(),
  projectRole: text("project_role").notNull(),
  status: text("status").notNull(),
  invitedBy: text("invited_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("project_members_username_idx").on(table.username, table.status, table.updatedAt),
]);

export const projectNotifications = sqliteTable("project_notifications", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  recipientUsername: text("recipient_username").notNull(),
  actorUsername: text("actor_username").notNull(),
  notificationType: text("notification_type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  deliverableId: text("deliverable_id").notNull().default(""),
  readAt: text("read_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("project_notifications_recipient_idx").on(table.recipientUsername, table.readAt, table.createdAt),
  index("project_notifications_project_idx").on(table.projectId, table.recipientUsername, table.createdAt),
]);

export const projectReviewMeetingFiles = sqliteTable("project_review_meeting_files", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  meetingId: text("meeting_id").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  objectKey: text("object_key").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
  deletedAt: text("deleted_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountGroupId, table.meetingId],
    foreignColumns: [projectReviewMeetings.accountGroupId, projectReviewMeetings.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.objectKey),
  check("project_review_meeting_files_file_name_check", sql`length(${table.fileName})<=200`),
  check("project_review_meeting_files_content_type_check", sql`length(${table.contentType})<=120`),
  check("project_review_meeting_files_size_check", sql`${table.size}>=0 AND ${table.size}<=104857600`),
  check("project_review_meeting_files_object_key_check", sql`length(${table.objectKey})<=400`),
  index("project_review_meeting_files_meeting").on(
    table.accountGroupId,
    table.projectId,
    table.meetingId,
    table.deletedAt,
  ),
]);

export const projectReviewMeetings = sqliteTable("project_review_meetings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  meetingNo: integer("meeting_no").notNull(),
  title: text("title").notNull(),
  startsAt: text("starts_at").notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(60),
  milestoneId: text("milestone_id").notNull().default(""),
  attendees: text("attendees").notNull().default("[]"),
  todos: text("todos").notNull().default("[]"),
  minutes: text("minutes").notNull().default(""),
  revision: integer("revision").notNull().default(1),
  feishuEventId: text("feishu_event_id").notNull().default(""),
  feishuSyncedAt: text("feishu_synced_at").notNull().default(""),
  feishuError: text("feishu_error").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  check("project_review_meetings_meeting_no_check", sql`${table.meetingNo}>=1`),
  check("project_review_meetings_title_check", sql`length(${table.title})<=200`),
  check("project_review_meetings_starts_at_check", sql`length(${table.startsAt})<=32`),
  check("project_review_meetings_duration_minutes_check", sql`${table.durationMinutes} BETWEEN 1 AND 720`),
  check("project_review_meetings_milestone_id_check", sql`length(${table.milestoneId})<=120`),
  check("project_review_meetings_attendees_check", sql`length(${table.attendees})<=4000`),
  check("project_review_meetings_todos_check", sql`length(${table.todos})<=12000`),
  check("project_review_meetings_minutes_check", sql`length(${table.minutes})<=8000`),
  check("project_review_meetings_revision_check", sql`${table.revision}>0`),
  check("project_review_meetings_feishu_event_id_check", sql`length(${table.feishuEventId})<=200`),
  check("project_review_meetings_feishu_synced_at_check", sql`length(${table.feishuSyncedAt})<=40`),
  check("project_review_meetings_feishu_error_check", sql`length(${table.feishuError})<=300`),
  index("project_review_meetings_project").on(
    table.accountGroupId,
    table.projectId,
    table.deletedAt,
    table.startsAt,
  ),
]);

export const projectStakeholderAlerts = sqliteTable("project_stakeholder_alerts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  cycle: text("cycle").notNull(),
  referenceDate: text("reference_date").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.stakeholderId, table.cycle] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }),
]);

export const projectStakeholderAssistUsage = sqliteTable("project_stakeholder_assist_usage", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  id: text("id").notNull(),
  actorId: text("actor_id").notNull(),
  kind: text("kind").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  index("stakeholder_assist_rate").on(table.accountGroupId, table.actorId, table.createdAt),
]);

export const projectStakeholderContacts = sqliteTable("project_stakeholder_contacts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  contactDate: text("contact_date").notNull(),
  method: text("method").notNull(),
  summary: text("summary").notNull(),
  reaction: text("reaction").notNull().default(""),
  postPower: integer("post_power"),
  postSupport: integer("post_support"),
  detailsVisibility: text("details_visibility").notNull().default("managers"),
  actorId: text("actor_id").notNull(),
  actorUsername: text("actor_username").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.stakeholderId, table.id),
  check("project_stakeholder_contacts_method_check", sql`length(${table.method})<=100`),
  check("project_stakeholder_contacts_summary_check", sql`length(${table.summary})<=2000`),
  check("project_stakeholder_contacts_reaction_check", sql`length(${table.reaction})<=1000`),
  check(
    "project_stakeholder_contacts_post_power_check",
    sql`${table.postPower} IS NULL OR ${table.postPower} BETWEEN 0 AND 10`,
  ),
  check(
    "project_stakeholder_contacts_post_support_check",
    sql`${table.postSupport} IS NULL OR ${table.postSupport} BETWEEN 0 AND 10`,
  ),
  check(
    "project_stakeholder_contacts_details_visibility_check",
    sql`${table.detailsVisibility} IN ('managers','project')`,
  ),
  check("project_stakeholder_contacts_check", sql`(${table.postPower} IS NULL)=(${table.postSupport} IS NULL)`),
  index("project_stakeholder_contacts_page").on(
    table.accountGroupId,
    table.projectId,
    table.stakeholderId,
    sql`${table.createdAt} DESC`,
    sql`${table.id} DESC`,
  ),
]);

export const projectStakeholderGoals = sqliteTable("project_stakeholder_goals", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  targetSupport: integer("target_support").notNull(),
  currentReason: text("current_reason").notNull().default(""),
  revision: integer("revision").notNull().default(1),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.stakeholderId),
  check("project_stakeholder_goals_target_support_check", sql`${table.targetSupport} BETWEEN 0 AND 10`),
  check("project_stakeholder_goals_current_reason_check", sql`length(${table.currentReason})<=2000`),
  check("project_stakeholder_goals_revision_check", sql`${table.revision}>0`),
  index("project_stakeholder_goals_person").on(table.accountGroupId, table.projectId, table.stakeholderId),
]);

export const projectStakeholderInterviews = sqliteTable("project_stakeholder_interviews", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  id: text("id").notNull(),
  proposalJson: text("proposal_json").notNull(),
  status: text("status").notNull().default("pending"),
  targetId: text("target_id").notNull().default(""),
  targetRevision: integer("target_revision").notNull().default(0),
  createdAt: text("created_at").notNull(),
  decidedAt: text("decided_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  check("project_stakeholder_interviews_status_check", sql`${table.status} IN ('pending','accepted','ignored')`),
]);

export const projectStakeholderPlans = sqliteTable("project_stakeholder_plans", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  frequency: text("frequency").notNull(),
  channel: text("channel").notNull(),
  content: text("content").notNull(),
  assignee: text("assignee").notNull(),
  sourceScoreRevision: integer("source_score_revision").notNull(),
  revision: integer("revision").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.stakeholderId] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }),
  check("project_stakeholder_plans_frequency_check", sql`length(${table.frequency}) BETWEEN 1 AND 100`),
  check("project_stakeholder_plans_channel_check", sql`length(${table.channel}) BETWEEN 1 AND 100`),
  check("project_stakeholder_plans_content_check", sql`length(${table.content}) BETWEEN 1 AND 2000`),
  check("project_stakeholder_plans_source_score_revision_check", sql`${table.sourceScoreRevision}>0`),
  check("project_stakeholder_plans_revision_check", sql`${table.revision}>0`),
]);

export const projectStakeholderRequests = sqliteTable("project_stakeholder_requests", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  requestKey: text("request_key").notNull(),
  inputDigest: text("input_digest").notNull(),
  resultJson: text("result_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.actorId, table.action, table.requestKey] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
]);

export const projectStakeholderScoreHistory = sqliteTable("project_stakeholder_score_history", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  beforePower: integer("before_power").notNull(),
  beforeSupport: integer("before_support").notNull(),
  beforePositioned: integer("before_positioned").notNull(),
  afterPower: integer("after_power").notNull(),
  afterSupport: integer("after_support").notNull(),
  afterPositioned: integer("after_positioned").notNull(),
  source: text("source").notNull(),
  actorId: text("actor_id").notNull(),
  actorUsername: text("actor_username").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.stakeholderId, table.id),
  check("project_stakeholder_score_history_before_power_check", sql`${table.beforePower} BETWEEN 0 AND 10`),
  check("project_stakeholder_score_history_before_support_check", sql`${table.beforeSupport} BETWEEN 0 AND 10`),
  check("project_stakeholder_score_history_before_positioned_check", sql`${table.beforePositioned} IN (0,1)`),
  check("project_stakeholder_score_history_after_power_check", sql`${table.afterPower} BETWEEN 0 AND 10`),
  check("project_stakeholder_score_history_after_support_check", sql`${table.afterSupport} BETWEEN 0 AND 10`),
  check("project_stakeholder_score_history_after_positioned_check", sql`${table.afterPositioned} IN (0,1)`),
  check(
    "project_stakeholder_score_history_source_check",
    sql`${table.source} IN ('manual','contact_log','ai_suggest')`,
  ),
  index("project_stakeholder_history_page").on(
    table.accountGroupId,
    table.projectId,
    table.stakeholderId,
    sql`${table.createdAt} DESC`,
    sql`${table.id} DESC`,
  ),
]);

export const projectStakeholderSettings = sqliteTable("project_stakeholder_settings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  thresholdDays: integer("threshold_days").notNull().default(14),
  revision: integer("revision").notNull().default(1),
  updatedBy: text("updated_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  check("project_stakeholder_settings_threshold_days_check", sql`${table.thresholdDays} BETWEEN 1 AND 365`),
  check("project_stakeholder_settings_revision_check", sql`${table.revision}>0`),
]);

export const projectStakeholderSnapshots = sqliteTable("project_stakeholder_snapshots", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  id: text("id").notNull(),
  stage: text("stage").notNull(),
  projectVersion: integer("project_version").notNull(),
  pointsJson: text("points_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.projectVersion),
  index("stakeholder_snapshot_page").on(table.accountGroupId, table.projectId, table.createdAt),
]);

export const projectStakeholderStrategies = sqliteTable("project_stakeholder_strategies", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  stakeholderRevision: integer("stakeholder_revision").notNull(),
  projectVersion: integer("project_version").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  sourceDigest: text("source_digest").notNull(),
  requestDigest: text("request_digest").notNull(),
  createdBy: text("created_by").notNull(),
  requestKey: text("request_key").notNull(),
  status: text("status").notNull().default("queued"),
  revision: integer("revision").notNull().default(1),
  attempt: integer("attempt").notNull().default(1),
  detailsVisibility: text("details_visibility").notNull().default("managers"),
  resultJson: text("result_json").notNull().default(""),
  error: text("error").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.id),
  unique().on(table.accountGroupId, table.createdBy, table.requestKey),
  check(
    "project_stakeholder_strategies_status_check",
    sql`${table.status} IN ('queued','running','completed','failed','canceled')`,
  ),
  check(
    "project_stakeholder_strategies_details_visibility_check",
    sql`${table.detailsVisibility} IN ('managers','project')`,
  ),
  index("stakeholder_strategy_history").on(
    table.accountGroupId,
    table.projectId,
    table.stakeholderId,
    sql`${table.createdAt} DESC`,
    sql`${table.id} DESC`,
  ),
]);

export const projectStakeholderStrategyAttempts = sqliteTable("project_stakeholder_strategy_attempts", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  strategyId: text("strategy_id").notNull(),
  actorId: text("actor_id").notNull(),
  attempt: integer("attempt").notNull(),
  centralRunId: text("central_run_id").notNull().default(""),
  inputJson: text("input_json").notNull(),
  status: text("status").notNull().default("queued"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.strategyId],
    foreignColumns: [projectStakeholderStrategies.accountGroupId, projectStakeholderStrategies.projectId, projectStakeholderStrategies.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.strategyId, table.attempt),
  uniqueIndex("stakeholder_strategy_central_binding").on(table.accountGroupId, table.centralRunId)
    .where(sql`${table.centralRunId}<>''`),
]);

export const projectStakeholderStrategyInvocations = sqliteTable("project_stakeholder_strategy_invocations", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  strategyId: text("strategy_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  actorId: text("actor_id").notNull(),
  invokedAt: text("invoked_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.strategyId],
    foreignColumns: [projectStakeholderStrategies.accountGroupId, projectStakeholderStrategies.projectId, projectStakeholderStrategies.id],
  }).onDelete("cascade"),
  index("stakeholder_strategy_invocation_budget").on(table.accountGroupId, table.actorId, table.invokedAt),
]);

export const projectStakeholderTasks = sqliteTable("project_stakeholder_tasks", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  stakeholderId: text("stakeholder_id").notNull(),
  taskId: text("task_id").notNull(),
  strategyId: text("strategy_id").notNull(),
  strategyRevision: integer("strategy_revision").notNull(),
  projectVersion: integer("project_version").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.taskId] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId, table.stakeholderId],
    foreignColumns: [projectStakeholders.accountGroupId, projectStakeholders.projectId, projectStakeholders.id],
  }),
]);

export const projectStakeholders = sqliteTable("project_stakeholders", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  orgRole: text("org_role").notNull().default(""),
  memberUserId: text("member_user_id").notNull().default(""),
  power: integer("power").notNull().default(5),
  support: integer("support").notNull().default(5),
  positioned: integer("positioned").notNull().default(0),
  concern: text("concern").notNull().default(""),
  detailsVisibility: text("details_visibility").notNull().default("managers"),
  revision: integer("revision").notNull().default(1),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  unique().on(table.accountGroupId, table.projectId, table.id),
  check("project_stakeholders_name_check", sql`length(${table.name})<=100`),
  check("project_stakeholders_org_role_check", sql`length(${table.orgRole})<=200`),
  check("project_stakeholders_power_check", sql`${table.power} BETWEEN 0 AND 10`),
  check("project_stakeholders_support_check", sql`${table.support} BETWEEN 0 AND 10`),
  check("project_stakeholders_positioned_check", sql`${table.positioned} IN (0,1)`),
  check("project_stakeholders_concern_check", sql`length(${table.concern})<=2000`),
  check("project_stakeholders_details_visibility_check", sql`${table.detailsVisibility} IN ('managers','project')`),
  check("project_stakeholders_revision_check", sql`${table.revision}>0`),
  index("project_stakeholders_project_active").on(
    table.accountGroupId,
    table.projectId,
    table.deletedAt,
    table.name,
    table.id,
  ),
]);

export const projectSubscriptions = sqliteTable("project_subscriptions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  projectId: text("project_id").notNull(),
  username: text("username").notNull(),
  eventType: text("event_type").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.projectId, table.username, table.eventType] }),
  foreignKey({
    columns: [table.accountGroupId, table.projectId],
    foreignColumns: [projectHubs.accountGroupId, projectHubs.id],
  }).onDelete("cascade"),
  check("project_subscriptions_event_type_check", sql`${table.eventType} IN ('member','submission','acceptance')`),
]);

// 私信与附件

export const forgeMessages = sqliteTable("forge_messages", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  senderUsername: text("sender_username").notNull(),
  recipientUsername: text("recipient_username").notNull(),
  content: text("content").notNull(),
  messageType: text("message_type").notNull().default("text"),
  referenceId: text("reference_id").notNull().default(""),
  metadata: text("metadata").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  readAt: text("read_at").notNull().default(""),
  senderDeleted: integer("sender_deleted").notNull().default(0),
  recipientDeleted: integer("recipient_deleted").notNull().default(0),
}, (table) => [
  index("forge_messages_conversation_idx").on(table.senderUsername, table.recipientUsername, table.createdAt),
  index("forge_messages_recipient_idx").on(table.recipientUsername, table.readAt, table.createdAt),
]);

export const messageAttachments = sqliteTable("message_attachments", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  objectKey: text("object_key").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
});

// 待办、工作流与运行日志

export const feishuNotificationOutbox = sqliteTable("feishu_notification_outbox", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  userId: text("user_id").notNull().references(() => forgeUsers.id, { onDelete: "cascade" }),
  bindingId: text("binding_id").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  messageId: text("message_id").notNull().default(""),
  coalescedInto: text("coalesced_into").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  cardAppId: text("card_app_id").notNull().default(""),
  cardTenantKey: text("card_tenant_key").notNull().default(""),
  cardSentAt: text("card_sent_at").notNull().default(""),
  cardHash: text("card_hash").notNull().default(""),
  cardTargetHash: text("card_target_hash").notNull().default(""),
  cardError: text("card_error").notNull().default(""),
  cardCheckedAt: text("card_checked_at").notNull().default(""),
  cardRetryAt: text("card_retry_at").notNull().default(""),
  cardAttempts: integer("card_attempts").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("feishu_notification_outbox_source_type_check", sql`${table.sourceType} IN ('message','notification','task')`),
  check(
    "feishu_notification_outbox_status_check",
    sql`${table.status} IN ('pending','sending','sent','skipped','failed')`,
  ),
  index("feishu_delivery_person").on(table.accountGroupId, table.userId, table.createdAt),
  index("feishu_delivery_queue").on(table.status, table.availableAt, table.leaseUntil),
  index("feishu_task_card_refresh").on(table.accountGroupId, table.cardAppId, table.cardCheckedAt)
    .where(sql`${table.sourceType}='task' AND ${table.messageId}<>''`),
]);

export const feishuTaskDispatch = sqliteTable("feishu_task_dispatch", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  appId: text('app_id').notNull(),
  tenantKey: text('tenant_key').notNull(),
  leaseToken: text('lease_token').notNull().default(''),
  leaseUntil: text('lease_until').notNull().default(''),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.appId, table.tenantKey] }),
]);

export const feishuTaskLinks = sqliteTable("feishu_task_links", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  id: text('id').notNull(),
  actionItemId: text('action_item_id').notNull(),
  appId: text('app_id').notNull(),
  tenantKey: text('tenant_key').notNull(),
  bindingId: text('binding_id').notNull(),
  bindingUpdatedAt: text('binding_updated_at').notNull().default(''),
  actorUserId: text('actor_user_id').notNull().default(''),
  openId: text('open_id').notNull(),
  generation: integer('generation').notNull(),
  isCurrent: integer('is_current').notNull().default(1),
  remoteGuid: text('remote_guid').notNull().default(''),
  createPayload: text('create_payload').notNull(),
  clientToken: text('client_token').notNull(),
  firstSentAt: text('first_sent_at').notNull().default(''),
  sourceVersion: integer('source_version').notNull(),
  syncedVersion: integer('synced_version').notNull().default(0),
  targetHash: text('target_hash').notNull().default(''),
  syncedHash: text('synced_hash').notNull().default(''),
  observedHash: text('observed_hash').notNull().default(''),
  observedAt: text('observed_at').notNull().default(''),
  observedPayload: text('observed_payload').notNull().default('{}'),
  state: text('state').notNull().default('pending'),
  errorCode: text('error_code').notNull().default(''),
  retryAt: text('retry_at').notNull().default(''),
  leaseToken: text('lease_token').notNull().default(''),
  leaseUntil: text('lease_until').notNull().default(''),
  needsReconcile: integer('needs_reconcile').notNull().default(0),
  lastEventId: text('last_event_id').notNull().default(''),
  lastCheckedAt: text('last_checked_at').notNull().default(''),
  selectedAt: text('selected_at').notNull(),
  selectedBy: text('selected_by').notNull().default(''),
  remoteMode: text('remote_mode').notNull().default(''),
  removedMember: integer('removed_member').notNull().default(0),
  tombstonedAt: text('tombstoned_at').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('feishu_task_generation').on(
    table.accountGroupId,
    table.actionItemId,
    table.appId,
    table.tenantKey,
    table.generation,
  ),
  uniqueIndex('feishu_task_current').on(table.accountGroupId, table.actionItemId, table.appId, table.tenantKey)
    .where(sql`${table.isCurrent}=1`),
  uniqueIndex('feishu_task_remote').on(table.appId, table.tenantKey, table.remoteGuid)
    .where(sql`${table.remoteGuid}<>''`),
  index('feishu_task_work').on(
    table.accountGroupId,
    table.appId,
    table.tenantKey,
    table.state,
    table.retryAt,
    table.lastCheckedAt,
  ),
]);

export const feishuTaskStatusCandidates = sqliteTable("feishu_task_status_candidates", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  id: text('id').notNull(),
  linkId: text('link_id').notNull(),
  state: text('state').notNull().default('pending'),
  siteVersion: integer('site_version').notNull(),
  bindingId: text('binding_id').notNull(),
  bindingUpdatedAt: text('binding_updated_at').notNull(),
  remoteHash: text('remote_hash').notNull(),
  remoteUpdatedAt: text('remote_updated_at').notNull(),
  remoteDone: integer('remote_done').notNull(),
  expiresAt: text('expires_at').notNull(),
  processedBy: text('processed_by').notNull().default(''),
  processedAt: text('processed_at').notNull().default(''),
  appliedVersion: integer('applied_version').notNull().default(0),
  createdAt: text('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('feishu_task_candidate_remote').on(table.accountGroupId, table.linkId, table.remoteHash),
  foreignKey({
    columns: [table.accountGroupId, table.linkId],
    foreignColumns: [feishuTaskLinks.accountGroupId, feishuTaskLinks.id],
  }),
]);

export const forgeActionItems = sqliteTable("forge_action_items", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  createdBy: text("created_by").notNull(),
  assignedTo: text("assigned_to").notNull(),
  itemType: text("item_type").notNull(),
  projectId: text("project_id").notNull().default(""),
  sourceType: text("source_type").notNull().default("manual"),
  sourceId: text("source_id").notNull().default(""),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  priority: text("priority").notNull().default("medium"),
  status: text("status").notNull().default("pending"),
  dueAt: text("due_at").notNull().default(""),
  snoozedUntil: text("snoozed_until").notNull().default(""),
  completedAt: text("completed_at").notNull().default(""),
  deletedAt: text("deleted_at").notNull().default(""),
  metadata: text("metadata").notNull().default("{}"),
  version: integer("version").notNull().default(1),
  workspaceId: text("workspace_id").notNull().default("ws_default"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_action_items_assignee_idx").on(table.assignedTo, table.status, table.dueAt),
  index("forge_action_items_creator_idx").on(table.createdBy, table.createdAt),
  index("forge_action_items_project_idx").on(table.projectId, table.status, table.dueAt),
  index("forge_action_items_source_idx").on(table.sourceType, table.sourceId, table.status),
  index("forge_action_items_updated_idx").on(table.deletedAt, table.updatedAt),
]);

export const forgeActivityEvents = sqliteTable("forge_activity_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  username: text("username").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").notNull(),
  summary: text("summary").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("forge_activity_project_idx").on(table.projectId, table.createdAt),
]);

export const forgeActivityTombstones = sqliteTable("forge_activity_tombstones", {
  accountGroupId: text("account_group_id").notNull(),
  activityId: text("activity_id").primaryKey(),
  projectId: text("project_id").notNull(),
  deletedBy: text("deleted_by").notNull(),
  deletedAt: text("deleted_at").notNull(),
}, (table) => [
  index("forge_activity_tombstones_project_idx").on(table.projectId, table.deletedAt),
]);

export const forgeApprovalDecisionClaims = sqliteTable("forge_approval_decision_claims", {
  accountGroupId: text("account_group_id").notNull(),
  approvalId: text("approval_id").primaryKey(),
  decision: text("decision").notNull(),
  resultId: text("result_id").notNull(),
  resultMetadata: text("result_metadata").notNull().default("{}"),
  decidedBy: text("decided_by").notNull(),
  decidedAt: text("decided_at").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const forgeApprovals = sqliteTable("forge_approvals", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  requesterUsername: text("requester_username").notNull(),
  approverUsername: text("approver_username").notNull(),
  projectId: text("project_id").notNull().default(""),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  sourcePath: text("source_path").notNull().default(""),
  title: text("title").notNull(),
  status: text("status").notNull().default("pending"),
  snapshotBefore: text("snapshot_before").notNull().default("{}"),
  snapshotAfter: text("snapshot_after").notNull().default("{}"),
  evidence: text("evidence").notNull().default(""),
  comment: text("comment").notNull().default(""),
  dueAt: text("due_at").notNull().default(""),
  decidedAt: text("decided_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_approvals_approver_idx").on(table.approverUsername, table.status, table.createdAt),
  index("forge_approvals_project_idx").on(table.projectId, table.status, table.createdAt),
]);

export const forgeAutomationRules = sqliteTable("forge_automation_rules", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  ownerUsername: text("owner_username").notNull(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  triggerType: text("trigger_type").notNull(),
  actionType: text("action_type").notNull(),
  actionConfig: text("action_config").notNull().default("{}"),
  requiresConfirmation: integer("requires_confirmation").notNull().default(1),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_automation_rules_project_idx").on(table.projectId, table.status, table.triggerType),
]);

export const forgeAutomationRuns = sqliteTable("forge_automation_runs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  ruleId: text("rule_id").notNull(),
  projectId: text("project_id").notNull(),
  triggeredBy: text("triggered_by").notNull(),
  triggerEventId: text("trigger_event_id").notNull(),
  status: text("status").notNull().default("pending"),
  inputSnapshot: text("input_snapshot").notNull().default("{}"),
  outputSnapshot: text("output_snapshot").notNull().default("{}"),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewedAt: text("reviewed_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("forge_automation_runs_group_event_idx").on(table.accountGroupId, table.ruleId, table.triggerEventId),
  index("forge_automation_runs_project_idx").on(table.projectId, table.status, table.createdAt),
]);

export const forgeContinuitySessions = sqliteTable("forge_continuity_sessions", {
  accountGroupId: text("account_group_id").notNull(),
  username: text("username").notNull(),
  surface: text("surface").notNull(),
  payload: text("payload").notNull(),
  summary: text("summary").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

export const forgeCycleOccurrenceKeys = sqliteTable("forge_cycle_occurrence_keys", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  cycleId: text("cycle_id").notNull(),
  occurrenceKey: text("occurrence_key").notNull(),
  actionId: text("action_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("forge_cycle_occurrence_cycle_key_idx").on(table.cycleId, table.occurrenceKey),
  index("forge_cycle_occurrence_action_idx").on(table.actionId),
]);

export const forgeCycles = sqliteTable("forge_cycles", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  ownerUsername: text("owner_username").notNull(),
  projectId: text("project_id").notNull().default(""),
  title: text("title").notNull(),
  recurrence: text("recurrence").notNull(),
  nextRunAt: text("next_run_at").notNull(),
  stopAt: text("stop_at").notNull().default(""),
  carryIncomplete: integer("carry_incomplete").notNull().default(1),
  reminderDays: integer("reminder_days").notNull().default(3),
  status: text("status").notNull().default("active"),
  payload: text("payload").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_cycles_user_next_idx").on(table.ownerUsername, table.status, table.nextRunAt),
  index("forge_cycles_project_idx").on(table.projectId, table.updatedAt),
]);

export const forgeEntityRevisions = sqliteTable("forge_entity_revisions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  version: integer("version").notNull(),
  snapshot: text("snapshot").notNull(),
  changeNote: text("change_note").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("forge_entity_revisions_entity_idx").on(table.entityType, table.entityId, table.version),
]);

// 外键的延迟检查属性由 SQL 迁移管理。
export const forgeEventDeliveries = sqliteTable("forge_event_deliveries", {
  eventId: text("event_id").notNull(),
  consumer: text("consumer").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  lastError: text("last_error").notNull().default(""),
  processedAt: text("processed_at").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.eventId, table.consumer] }),
  foreignKey({
    columns: [table.accountGroupId, table.eventId],
    foreignColumns: [forgeEventOutbox.accountGroupId, forgeEventOutbox.eventId],
  }),
  index("forge_event_deliveries_account_group_idx").on(table.accountGroupId),
  index("forge_event_deliveries_status_idx").on(table.status, table.availableAt),
  uniqueIndex("forge_event_deliveries_tenant_business_key_idx").on(
    table.accountGroupId,
    table.eventId,
    table.consumer,
  ),
]);

export const forgeEventOutbox = sqliteTable("forge_event_outbox", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  eventId: text("event_id").notNull(),
  projectId: text("project_id").notNull(),
  eventType: text("event_type").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  payload: text("payload").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  processedAt: text("processed_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("forge_event_outbox_event_idx").on(table.eventId),
  index("forge_event_outbox_status_idx").on(table.status, table.availableAt),
]);

export const forgeFiles = sqliteTable("forge_files", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  ownerUsername: text("owner_username").notNull(),
  objectKey: text("object_key").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  sensitivity: text("sensitivity").notNull().default("normal"),
  visibility: text("visibility").notNull().default("personal"),
  sourceModule: text("source_module").notNull().default("files"),
  sourceId: text("source_id").notNull().default(""),
  projectId: text("project_id").notNull().default(""),
  tags: text("tags").notNull().default("[]"),
  extractionStatus: text("extraction_status").notNull().default("pending"),
  extractedText: text("extracted_text").notNull().default(""),
  reviewDue: text("review_due").notNull().default(""),
  retentionUntil: text("retention_until").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_files_owner_idx").on(table.ownerUsername, table.updatedAt),
  index("forge_files_project_idx").on(table.projectId, table.updatedAt),
]);

export const forgeImportBatches = sqliteTable("forge_import_batches", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  destination: text("destination").notNull(),
  targetId: text("target_id").notNull().default(""),
  fileId: text("file_id").notNull().default(""),
  mapping: text("mapping").notNull().default("{}"),
  preview: text("preview").notNull().default("[]"),
  validationSummary: text("validation_summary").notNull().default("{}"),
  status: text("status").notNull().default("staged"),
  errorReport: text("error_report").notNull().default("[]"),
  createdAt: text("created_at").notNull(),
  confirmedAt: text("confirmed_at").notNull().default(""),
}, (table) => [
  index("forge_import_batches_user_idx").on(table.username, table.createdAt),
]);

export const forgeImportIdempotency = sqliteTable("forge_import_idempotency", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestDigest: text("request_digest").notNull(),
  resultId: text("result_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("forge_import_idempotency_group_actor_key_idx").on(
    table.accountGroupId,
    table.actorId,
    table.idempotencyKey,
  ),
  index("forge_import_idempotency_result_idx").on(table.resultId),
]);

export const forgePurgeJobs = sqliteTable("forge_purge_jobs", {
  id: text("id").primaryKey(),
  requestedBy: text("requested_by").notNull(),
  requesterRole: text("requester_role").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  title: text("title").notNull().default(""),
  payload: text("payload").notNull().default("{}"),
  status: text("status").notNull().default("pending"),
  phase: text("phase").notNull().default("queued"),
  totalSteps: integer("total_steps").notNull().default(3),
  completedSteps: integer("completed_steps").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  errorMessage: text("error_message").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  completedAt: text("completed_at").notNull().default(""),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  unique().on(table.accountGroupId, table.id),
  index("forge_purge_jobs_account_group_idx").on(table.accountGroupId),
  index("forge_purge_jobs_status_idx").on(table.status, table.availableAt),
  uniqueIndex("forge_purge_jobs_target_idx").on(table.accountGroupId, table.entityType, table.entityId),
  uniqueIndex("forge_purge_jobs_tenant_business_key_idx").on(table.accountGroupId, table.entityType, table.entityId),
]);

export const forgeRelations = sqliteTable("forge_relations", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  fromType: text("from_type").notNull(),
  fromId: text("from_id").notNull(),
  relationType: text("relation_type").notNull(),
  toType: text("to_type").notNull(),
  toId: text("to_id").notNull(),
  label: text("label").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("forge_relations_project_idx").on(table.projectId, table.createdAt),
]);

export const forgeSavedViews = sqliteTable("forge_saved_views", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  name: text("name").notNull(),
  scope: text("scope").notNull(),
  query: text("query").notNull().default("{}"),
  shared: integer("shared").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_saved_views_user_idx").on(table.username, table.updatedAt),
]);

export const forgeTemplates = sqliteTable("forge_templates", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  ownerUsername: text("owner_username").notNull(),
  name: text("name").notNull(),
  templateType: text("template_type").notNull(),
  description: text("description").notNull().default(""),
  scope: text("scope").notNull().default("personal"),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  payload: text("payload").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_templates_scope_idx").on(table.scope, table.templateType, table.updatedAt),
]);

export const forgeUserSummaries = sqliteTable("forge_user_summaries", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  workspaceId: text("workspace_id").notNull(),
  username: text("username").notNull(),
  pendingCount: integer("pending_count").notNull().default(0),
  unreadCount: integer("unread_count").notNull().default(0),
  messageUnreadCount: integer("message_unread_count").notNull().default(0),
  approvalCount: integer("approval_count").notNull().default(0),
  riskCount: integer("risk_count").notNull().default(0),
  dueTodayCount: integer("due_today_count").notNull().default(0),
  projectionRole: text("projection_role").notNull().default(""),
  projectionVersion: integer("projection_version").notNull().default(0),
  isStale: integer("is_stale").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.workspaceId, table.username] }),
  index("forge_user_summaries_account_group_idx").on(table.accountGroupId),
  index("forge_user_summaries_stale_idx").on(table.accountGroupId, table.isStale, table.updatedAt),
]);

// 知识库与全文检索

export const forgeSearchDocuments = sqliteTable("forge_search_documents", {
  rowid: integer("rowid").primaryKey({ autoIncrement: true }),
  docKey: text("doc_key").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  subtitle: text("subtitle").notNull().default(""),
  href: text("href").notNull(),
  ownerUsername: text("owner_username").notNull().default(""),
  visibility: text("visibility").notNull().default("personal"),
  projectId: text("project_id").notNull().default(""),
  audience: text("audience").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  unique().on(table.accountGroupId, table.docKey),
  index("forge_search_documents_access_idx").on(
    table.visibility,
    table.ownerUsername,
    table.projectId,
    table.updatedAt,
  ),
  index("forge_search_documents_account_group_idx").on(table.accountGroupId),
  index("forge_search_documents_entity_idx").on(table.entityType, table.entityId),
  uniqueIndex("forge_search_documents_tenant_business_key_idx").on(table.accountGroupId, table.docKey),
]);

// 虚拟表与下方四张影子表由迁移和 SQLite FTS5 管理。
export const forgeSearchFts = sqliteTable("forge_search_fts", {
  title: untyped("title"),
  body: untyped("body"),
  subtitle: untyped("subtitle"),
});

export const forgeSearchFtsConfig = sqliteTable("forge_search_fts_config", {
  k: untyped("k").primaryKey(),
  v: untyped("v"),
});

export const forgeSearchFtsData = sqliteTable("forge_search_fts_data", {
  id: integer("id").primaryKey(),
  block: blob("block"),
});

export const forgeSearchFtsDocsize = sqliteTable("forge_search_fts_docsize", {
  id: integer("id").primaryKey(),
  sz: blob("sz"),
});

export const forgeSearchFtsIdx = sqliteTable("forge_search_fts_idx", {
  segid: untyped("segid").notNull(),
  term: untyped("term").notNull(),
  pgno: untyped("pgno"),
}, (table) => [
  primaryKey({ columns: [table.segid, table.term] }),
]);

export const knowledgeCandidates = sqliteTable("knowledge_candidates", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  sourceName: text("source_name").notNull(),
  sourceObjectKey: text("source_object_key").notNull(),
  sourceType: text("source_type").notNull(),
  sourceSize: integer("source_size").notNull(),
  sourceLocations: text("source_locations").notNull(),
  submittedBy: text("submitted_by").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  domain: text("domain").notNull(),
  summary: text("summary").notNull(),
  reuseRule: text("reuse_rule").notNull(),
  boundary: text("boundary").notNull(),
  evidenceGrade: text("evidence_grade").notNull(),
  visibility: text("visibility").notNull(),
  reviewDue: text("review_due").notNull(),
  sourceAnchor: text("source_anchor").notNull(),
  tags: text("tags").notNull(),
  status: text("status").notNull(),
  extractionMode: text("extraction_mode").notNull(),
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at").notNull(),
  reviewer: text("reviewer").notNull(),
  reviewNote: text("review_note").notNull(),
  libraryScope: text("library_scope").notNull().default("shared"),
}, (table) => [
  index("knowledge_candidates_status_idx").on(table.status, table.createdAt),
  index("knowledge_candidates_submitter_idx").on(table.submittedBy, table.createdAt),
]);

export const knowledgeComments = sqliteTable("knowledge_comments", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  knowledgeId: text("knowledge_id").notNull(),
  username: text("username").notNull(),
  displayName: text("display_name").notNull(),
  content: text("content").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("knowledge_comments_item_idx").on(table.knowledgeId, table.status, table.createdAt),
  index("knowledge_comments_username_idx").on(table.username, table.createdAt),
]);

export const knowledgeItemTombstones = sqliteTable("knowledge_item_tombstones", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  deletedBy: text("deleted_by").notNull(),
  deletedAt: text("deleted_at").notNull(),
});

export const knowledgeItems = sqliteTable("knowledge_items", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  packId: text("pack_id").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  domain: text("domain").notNull(),
  summary: text("summary").notNull(),
  reuseRule: text("reuse_rule").notNull(),
  boundary: text("boundary").notNull(),
  evidenceGrade: text("evidence_grade").notNull(),
  visibility: text("visibility").notNull(),
  status: text("status").notNull(),
  reviewDue: text("review_due").notNull(),
  sourceRef: text("source_ref").notNull(),
  tags: text("tags").notNull(),
  seedVersion: text("seed_version").notNull(),
  ownerUsername: text("owner_username").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("knowledge_items_kind_idx").on(table.kind, table.status, table.visibility),
]);

export const knowledgeRevisions = sqliteTable("knowledge_revisions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  knowledgeId: text("knowledge_id").notNull(),
  version: integer("version").notNull(),
  snapshot: text("snapshot").notNull(),
  changeNote: text("change_note").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("knowledge_revisions_item_idx").on(table.knowledgeId, table.version),
]);

export const knowledgeUsageEvents = sqliteTable("knowledge_usage_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  role: text("role").notNull(),
  surface: text("surface").notNull(),
  phase: text("phase").notNull(),
  route: text("route").notNull(),
  projectId: text("project_id").notNull(),
  knowledgeIds: text("knowledge_ids").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("knowledge_usage_created_at_idx").on(table.createdAt),
  index("knowledge_usage_username_idx").on(table.username, table.createdAt),
]);

// 行政物资

export const administrationAcknowledgments = sqliteTable("administration_acknowledgments", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  notificationDeliveryId: text("notification_delivery_id").notNull(),
  operatorOpenId: text("operator_open_id").notNull(),
  operatorName: text("operator_name").notNull(),
  confirmedAt: text("confirmed_at").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  destinationJson: text("destination_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.notificationDeliveryId],
    foreignColumns: [administrationDeliveries.accountGroupId, administrationDeliveries.id],
  }),
  unique().on(table.accountGroupId, table.requestId),
  check("administration_acknowledgments_status_check", sql`${table.status} IN ('pending','sending','sent','failed')`),
  index("administration_acknowledgment_queue").on(
    table.accountGroupId,
    table.status,
    table.availableAt,
    table.leaseUntil,
  ),
]);

export const administrationCleanupOperations = sqliteTable("administration_cleanup_operations", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  kind: text("kind").notNull(),
  actorId: text("actor_id").notNull(),
  boundariesJson: text("boundaries_json").notNull(),
  previewCount: integer("preview_count").notNull(),
  affectedCount: integer("affected_count").notNull().default(0),
  createdAt: text("created_at").notNull(),
  completedAt: text("completed_at").notNull().default(""),
  warehouseId: text("warehouse_id").notNull().default("cn"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("administration_cleanup_operations_kind_check", sql`${table.kind} IN ('trash','audit')`),
  check("administration_cleanup_operations_boundaries_json_check", sql`json_valid(${table.boundariesJson})`),
  check("administration_cleanup_operations_preview_count_check", sql`${table.previewCount}>=0`),
  check("administration_cleanup_operations_affected_count_check", sql`${table.affectedCount}>=0`),
  check("administration_cleanup_operations_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  index("administration_cleanup_operations_warehouse_scope").on(table.accountGroupId, table.warehouseId),
  index("administration_cleanup_scope").on(table.accountGroupId, table.kind, table.completedAt),
]);

export const administrationDeliveries = sqliteTable("administration_deliveries", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  channel: text("channel").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  destinationJson: text("destination_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  unique().on(table.accountGroupId, table.requestId, table.channel),
  check("administration_deliveries_channel_check", sql`${table.channel} IN ('notification','ledger')`),
  check("administration_deliveries_status_check", sql`${table.status} IN ('pending','sending','sent','failed')`),
  index("administration_delivery_queue").on(table.status, table.availableAt, table.leaseUntil),
]);

export const administrationFulfillmentNotices = sqliteTable("administration_fulfillment_notices", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  noticeText: text("notice_text").notNull(),
  destinationJson: text("destination_json").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  unique().on(table.accountGroupId, table.requestId),
  check("administration_fulfillment_notices_notice_text_check", sql`length(${table.noticeText})<=4000`),
  check("administration_fulfillment_notices_destination_json_check", sql`json_valid(${table.destinationJson})`),
  check(
    "administration_fulfillment_notices_status_check",
    sql`${table.status} IN('pending','sending','sent','failed')`,
  ),
  check(
    "administration_fulfillment_notices_attempts_check",
    sql`typeof(${table.attempts})='integer' AND ${table.attempts} BETWEEN 0 AND 8`,
  ),
  index("administration_fulfillment_notices_pending").on(table.accountGroupId, table.status, table.availableAt),
]);

export const administrationHandlerSettings = sqliteTable("administration_handler_settings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  warehouseId: text("warehouse_id").notNull(),
  handlerKind: text("handler_kind").notNull(),
  recipientName: text("recipient_name").notNull(),
  recipientOpenId: text("recipient_open_id").notNull(),
  recipientUserId: text("recipient_user_id").notNull().default(""),
  recipientEmployeeId: text("recipient_employee_id").notNull().default(""),
  appId: text("app_id").notNull(),
  tenantKey: text("tenant_key").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.warehouseId, table.handlerKind] }),
  check("administration_handler_settings_warehouse_id_check", sql`${table.warehouseId} IN('cn','th')`),
  check("administration_handler_settings_handler_kind_check", sql`${table.handlerKind} IN('office','it')`),
  check("administration_handler_settings_version_check", sql`${table.version}>0`),
]);

export const administrationItemRegistrations = sqliteTable("administration_item_registrations", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  itemId: text("item_id").notNull(),
  itemJson: text("item_json").notNull(),
  destinationJson: text("destination_json").notNull(),
  sourceRecordId: text("source_record_id").notNull().default(""),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationItems.accountGroupId, administrationItems.id],
  }),
  unique().on(table.accountGroupId, table.itemId),
  check("administration_item_registrations_item_json_check", sql`json_valid(${table.itemJson})`),
  check("administration_item_registrations_destination_json_check", sql`json_valid(${table.destinationJson})`),
  check(
    "administration_item_registrations_status_check",
    sql`${table.status} IN('pending','sending','sent','failed')`,
  ),
  index("administration_item_registrations_pending").on(table.accountGroupId, table.status, table.availableAt),
]);

export const administrationItems = sqliteTable("administration_items", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  name: text("name").notNull(),
  specification: text("specification").notNull().default(""),
  category: text("category").notNull().default(""),
  unit: text("unit").notNull(),
  enabled: integer("enabled").notNull().default(1),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  stockQuantity: integer("stock_quantity"),
  stockVersion: integer("stock_version").notNull().default(1),
  warehouseId: text("warehouse_id").notNull().default("cn"),
  sourceRecordId: text("source_record_id").notNull().default(""),
  sourceCode: text("source_code").notNull().default(""),
  translationsJson: text("translations_json").notNull().default("{}"),
  externalStockQuantity: integer("external_stock_quantity"),
  sourceSyncAt: text("source_sync_at").notNull().default(""),
  itemType: text("item_type").notNull().default("office"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("administration_items_enabled_check", sql`${table.enabled} IN (0,1)`),
  check(
    "administration_items_stock_quantity_check",
    sql`${table.stockQuantity} IS NULL OR (typeof(${table.stockQuantity})='integer' AND ${table.stockQuantity} BETWEEN 0 AND 99999999)`,
  ),
  check(
    "administration_items_stock_version_check",
    sql`typeof(${table.stockVersion})='integer' AND ${table.stockVersion}>=1`,
  ),
  check("administration_items_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  check("administration_items_translations_json_check", sql`json_valid(${table.translationsJson})`),
  check(
    "administration_items_item_type_check",
    sql`${table.itemType} IN('office','laptop','monitor','memory','desktop')`,
  ),
  uniqueIndex("administration_external_item").on(table.accountGroupId, table.warehouseId, table.sourceRecordId)
    .where(sql`${table.sourceRecordId}<>''`),
  index("administration_items_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationMonthlyLimits = sqliteTable("administration_monthly_limits", {
  warehouseId: text("warehouse_id").notNull().default("cn"),
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  scope: text("scope").notNull(),
  subjectId: text("subject_id").notNull(),
  subjectName: text("subject_name").notNull(),
  monthlyLimit: integer("monthly_limit").notNull(),
  version: integer("version").notNull(),
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  requestJson: text("request_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.warehouseId, table.scope, table.subjectId, table.version),
  check("administration_monthly_limits_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  check("administration_monthly_limits_scope_check", sql`${table.scope} IN ('person','department')`),
  check(
    "administration_monthly_limits_monthly_limit_check",
    sql`typeof(${table.monthlyLimit})='integer' AND ${table.monthlyLimit} BETWEEN 0 AND 99999999`,
  ),
  check("administration_monthly_limits_version_check", sql`typeof(${table.version})='integer' AND ${table.version}>0`),
  check("administration_monthly_limits_request_json_check", sql`json_valid(${table.requestJson})`),
  index("administration_monthly_limit_latest").on(
    table.accountGroupId,
    table.warehouseId,
    table.scope,
    table.subjectId,
    sql`${table.version} DESC`,
  ),
]);

export const administrationPreferences = sqliteTable("administration_preferences", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  principalId: text("principal_id").notNull(),
  employeeId: text("employee_id").notNull().default(""),
  locale: text("locale").notNull().default("zh"),
  warehouseId: text("warehouse_id"),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.principalId] }),
  check("administration_preferences_locale_check", sql`${table.locale} IN('zh','th','vi')`),
  check(
    "administration_preferences_warehouse_id_check",
    sql`${table.warehouseId} IS NULL OR ${table.warehouseId} IN('cn','th')`,
  ),
  index("administration_preferences_employee").on(table.accountGroupId, table.employeeId),
]);

export const administrationPurchaseDecisions = sqliteTable("administration_purchase_decisions", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  decision: text("decision").notNull(),
  reason: text("reason").notNull(),
  operatorId: text("operator_id").notNull(),
  operatorName: text("operator_name").notNull(),
  decidedAt: text("decided_at").notNull(),
  noticeText: text("notice_text").notNull(),
  destinationJson: text("destination_json").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationPurchaseRequests.accountGroupId, administrationPurchaseRequests.id],
  }),
  unique().on(table.accountGroupId, table.requestId),
  check("administration_purchase_decisions_decision_check", sql`${table.decision} IN('accepted','rejected')`),
  check("administration_purchase_decisions_reason_check", sql`length(trim(${table.reason})) BETWEEN 1 AND 300`),
  check("administration_purchase_decisions_notice_text_check", sql`length(${table.noticeText})<=2000`),
  check("administration_purchase_decisions_destination_json_check", sql`json_valid(${table.destinationJson})`),
  check(
    "administration_purchase_decisions_status_check",
    sql`${table.status} IN('pending','sending','sent','failed')`,
  ),
  check(
    "administration_purchase_decisions_attempts_check",
    sql`typeof(${table.attempts})='integer' AND ${table.attempts} BETWEEN 0 AND 8`,
  ),
  index("administration_purchase_decisions_pending").on(table.accountGroupId, table.status, table.availableAt),
]);

export const administrationPurchaseRequests = sqliteTable("administration_purchase_requests", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  actorId: text("actor_id").notNull(),
  requestKey: text("request_key").notNull(),
  requestJson: text("request_json").notNull(),
  noticeText: text("notice_text").notNull(),
  destinationJson: text("destination_json").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  warehouseId: text("warehouse_id").notNull().default("cn"),
  handlerKind: text("handler_kind").notNull().default("office"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.requestKey),
  check(
    "administration_purchase_requests_request_json_check",
    sql`json_valid(${table.requestJson}) AND length(${table.requestJson})<=4000`,
  ),
  check("administration_purchase_requests_notice_text_check", sql`length(${table.noticeText})<=4000`),
  check("administration_purchase_requests_destination_json_check", sql`json_valid(${table.destinationJson})`),
  check("administration_purchase_requests_status_check", sql`${table.status} IN('pending','sending','sent','failed')`),
  check(
    "administration_purchase_requests_attempts_check",
    sql`typeof(${table.attempts})='integer' AND ${table.attempts} BETWEEN 0 AND 8`,
  ),
  check("administration_purchase_requests_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  check("administration_purchase_requests_handler_kind_check", sql`${table.handlerKind} IN('office','it')`),
  index("administration_purchase_requests_pending").on(table.accountGroupId, table.status, table.availableAt),
  index("administration_purchase_requests_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationPurchaseSubmissions = sqliteTable("administration_purchase_submissions", {
  accountGroupId: text("account_group_id").notNull(),
  submissionId: text("submission_id").notNull(),
  requestId: text("request_id").notNull(),
  payloadHash: text("payload_hash").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.submissionId] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationPurchaseRequests.accountGroupId, administrationPurchaseRequests.id],
  }).onDelete("cascade"),
  check(
    "administration_purchase_submissions_check",
    sql`(${table.submissionId}=${table.requestId} AND ${table.payloadHash}='') OR
      (${table.submissionId}<>${table.requestId} AND length(${table.payloadHash})=64 AND ${table.payloadHash} NOT GLOB '*[^0-9a-f]*')`,
  ),
  index("administration_purchase_submissions_request").on(table.accountGroupId, table.requestId),
]);

export const administrationRejectionLines = sqliteTable("administration_rejection_lines", {
  accountGroupId: text("account_group_id").notNull(),
  requestId: text("request_id").notNull(),
  rejectionId: text("rejection_id").notNull(),
  movementId: text("movement_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.requestId] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.rejectionId],
    foreignColumns: [administrationRejections.accountGroupId, administrationRejections.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.movementId],
    foreignColumns: [administrationStockMovements.accountGroupId, administrationStockMovements.id],
  }),
  unique().on(table.accountGroupId, table.movementId),
]);

export const administrationRejections = sqliteTable("administration_rejections", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  notificationDeliveryId: text("notification_delivery_id").notNull(),
  reason: text("reason").notNull(),
  operatorOpenId: text("operator_open_id").notNull(),
  operatorName: text("operator_name").notNull(),
  confirmedAt: text("confirmed_at").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  destinationJson: text("destination_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.notificationDeliveryId],
    foreignColumns: [administrationDeliveries.accountGroupId, administrationDeliveries.id],
  }),
  unique().on(table.accountGroupId, table.requestId),
  check("administration_rejections_reason_check", sql`length(trim(${table.reason})) BETWEEN 1 AND 300`),
  check("administration_rejections_status_check", sql`${table.status} IN ('pending','sending','sent','failed')`),
  index("administration_rejection_queue").on(
    table.accountGroupId,
    table.status,
    table.availableAt,
    table.leaseUntil,
  ),
]);

export const administrationRequestBatchLines = sqliteTable("administration_request_batch_lines", {
  accountGroupId: text("account_group_id").notNull(),
  batchId: text("batch_id").notNull(),
  requestId: text("request_id").notNull(),
  position: integer("position").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.requestId] }),
  foreignKey({
    columns: [table.accountGroupId, table.batchId],
    foreignColumns: [administrationRequestBatches.accountGroupId, administrationRequestBatches.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  unique().on(table.accountGroupId, table.batchId, table.position),
  check("administration_request_batch_lines_position_check", sql`${table.position} BETWEEN 0 AND 19`),
]);

export const administrationRequestBatches = sqliteTable("administration_request_batches", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requesterId: text("requester_id").notNull(),
  requestJson: text("request_json").notNull(),
  createdAt: text("created_at").notNull(),
  warehouseId: text("warehouse_id").notNull().default("cn"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.id],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  check("administration_request_batches_request_json_check", sql`json_valid(${table.requestJson})`),
  check("administration_request_batches_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  index("administration_request_batches_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationRequestVisibility = sqliteTable("administration_request_visibility", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  requestId: text("request_id").notNull(),
  version: integer("version").notNull(),
  deleted: integer("deleted").notNull(),
  action: text("action").notNull(),
  actorId: text("actor_id").notNull(),
  requestJson: text("request_json").notNull(),
  deletedAt: text("deleted_at").notNull(),
  deletedBy: text("deleted_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.requestId],
    foreignColumns: [administrationRequests.accountGroupId, administrationRequests.id],
  }),
  unique().on(table.accountGroupId, table.requestId, table.version),
  check("administration_request_visibility_version_check", sql`${table.version}>0`),
  check("administration_request_visibility_deleted_check", sql`${table.deleted} IN(0,1)`),
  check("administration_request_visibility_action_check", sql`${table.action} IN('trash_record','restore_record')`),
  check("administration_request_visibility_request_json_check", sql`json_valid(${table.requestJson})`),
  index("administration_visibility_latest").on(table.accountGroupId, table.requestId, sql`${table.version} DESC`),
]);

export const administrationRequests = sqliteTable("administration_requests", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  requesterId: text("requester_id").notNull(),
  requesterUsername: text("requester_username").notNull(),
  requesterName: text("requester_name").notNull(),
  itemId: text("item_id").notNull(),
  itemVersion: integer("item_version").notNull(),
  itemName: text("item_name").notNull(),
  specification: text("specification").notNull().default(""),
  unit: text("unit").notNull(),
  quantity: integer("quantity").notNull(),
  note: text("note").notNull().default(""),
  status: text("status").notNull().default("pending"),
  createdAt: text("created_at").notNull(),
  fulfilledAt: text("fulfilled_at").notNull().default(""),
  fulfilledBy: text("fulfilled_by").notNull().default(""),
  warehouseId: text("warehouse_id").notNull().default("cn"),
  translationsJson: text("translations_json").notNull().default("{}"),
  handlerKind: text("handler_kind").notNull().default("office"),
  processingAnchorId: text("processing_anchor_id").notNull().default(""),
  requesterDirectoryId: text("requester_directory_id").notNull().default(""),
  requesterUnionId: text("requester_union_id").notNull().default(""),
  requesterDepartmentId: text("requester_department_id").notNull().default(""),
  requesterDepartmentName: text("requester_department_name").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationItems.accountGroupId, administrationItems.id],
  }),
  check(
    "administration_requests_quantity_check",
    sql`typeof(${table.quantity})='integer' AND ${table.quantity} BETWEEN 1 AND 9999`,
  ),
  check("administration_requests_status_check", sql`${table.status} IN ('pending','fulfilled')`),
  check("administration_requests_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  check("administration_requests_translations_json_check", sql`json_valid(${table.translationsJson})`),
  check("administration_requests_handler_kind_check", sql`${table.handlerKind} IN('office','it')`),
  index("administration_request_processing_group").on(table.accountGroupId, table.processingAnchorId),
  index("administration_requests_department_snapshot").on(
    table.accountGroupId,
    table.warehouseId,
    table.requesterDepartmentId,
    table.createdAt,
  ),
  index("administration_requests_user_time").on(
    table.accountGroupId,
    table.requesterId,
    sql`${table.createdAt} DESC`,
    table.id,
  ),
  index("administration_requests_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationSafetyChanges = sqliteTable("administration_safety_changes", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  itemId: text("item_id").notNull(),
  actorId: text("actor_id").notNull(),
  requestJson: text("request_json").notNull(),
  resultVersion: integer("result_version").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationSafetyPolicies.accountGroupId, administrationSafetyPolicies.itemId],
  }),
  check(
    "administration_safety_changes_request_json_check",
    sql`json_valid(${table.requestJson}) AND length(${table.requestJson})<=2000`,
  ),
  check(
    "administration_safety_changes_result_version_check",
    sql`typeof(${table.resultVersion})='integer' AND ${table.resultVersion}>0`,
  ),
]);

export const administrationSafetyPolicies = sqliteTable("administration_safety_policies", {
  accountGroupId: text("account_group_id").notNull(),
  itemId: text("item_id").notNull(),
  safetyStock: integer("safety_stock").notNull(),
  version: integer("version").notNull(),
  lowState: integer("low_state").notNull().default(0),
  episode: integer("episode").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.itemId] }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationItems.accountGroupId, administrationItems.id],
  }),
  check(
    "administration_safety_policies_safety_stock_check",
    sql`typeof(${table.safetyStock})='integer' AND ${table.safetyStock} BETWEEN 0 AND 99999999`,
  ),
  check(
    "administration_safety_policies_version_check",
    sql`typeof(${table.version})='integer' AND ${table.version} BETWEEN 1 AND 9007199254740991`,
  ),
  check("administration_safety_policies_low_state_check", sql`${table.lowState} IN(0,1)`),
  check(
    "administration_safety_policies_episode_check",
    sql`typeof(${table.episode})='integer' AND ${table.episode} BETWEEN 0 AND 9007199254740991`,
  ),
  index("administration_safety_policies_low").on(table.accountGroupId, table.lowState, table.itemId),
]);

export const administrationSettings = sqliteTable("administration_settings", {
  accountGroupId: text("account_group_id").primaryKey().references(() => accountGroups.id),
  recipientName: text("recipient_name").notNull().default(""),
  recipientOpenId: text("recipient_open_id").notNull().default(""),
  recipientUserId: text("recipient_user_id").notNull().default(""),
  recipientEmployeeId: text("recipient_employee_id").notNull().default(""),
  appId: text("app_id").notNull().default(""),
  tenantKey: text("tenant_key").notNull().default(""),
  baseAppToken: text("base_app_token").notNull().default(""),
  baseTableId: text("base_table_id").notNull().default(""),
  baseUrl: text("base_url").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by").notNull(),
});

export const administrationStatisticsResets = sqliteTable("administration_statistics_resets", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  requestSequence: integer("request_sequence").notNull(),
  createdAt: text("created_at").notNull(),
  warehouseId: text("warehouse_id").notNull().default("cn"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "administration_statistics_resets_request_sequence_check",
    sql`typeof(${table.requestSequence})='integer' AND ${table.requestSequence}>=0`,
  ),
  check("administration_statistics_resets_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  index("administration_statistics_resets_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationStockAlerts = sqliteTable("administration_stock_alerts", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  itemId: text("item_id").notNull(),
  episode: integer("episode").notNull(),
  recipientFingerprint: text("recipient_fingerprint").notNull(),
  destinationJson: text("destination_json").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  sentAt: text("sent_at").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationSafetyPolicies.accountGroupId, administrationSafetyPolicies.itemId],
  }),
  unique().on(table.accountGroupId, table.itemId, table.episode, table.recipientFingerprint),
  check("administration_stock_alerts_episode_check", sql`typeof(${table.episode})='integer' AND ${table.episode}>0`),
  check(
    "administration_stock_alerts_destination_json_check",
    sql`json_valid(${table.destinationJson}) AND length(${table.destinationJson})<=10000`,
  ),
  check(
    "administration_stock_alerts_status_check",
    sql`${table.status} IN('pending','sending','sent','failed','cancelled')`,
  ),
  check(
    "administration_stock_alerts_attempts_check",
    sql`typeof(${table.attempts})='integer' AND ${table.attempts} BETWEEN 0 AND 8`,
  ),
  index("administration_stock_alerts_pending").on(table.accountGroupId, table.status, table.availableAt),
]);

export const administrationStockMovements = sqliteTable("administration_stock_movements", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  itemId: text("item_id").notNull(),
  kind: text("kind").notNull(),
  delta: integer("delta").notNull(),
  stockBefore: integer("stock_before"),
  stockAfter: integer("stock_after"),
  itemName: text("item_name").notNull(),
  specification: text("specification").notNull(),
  unit: text("unit").notNull(),
  occurredAt: text("occurred_at").notNull(),
  operatorId: text("operator_id").notNull(),
  operatorName: text("operator_name").notNull(),
  operatorUsername: text("operator_username").notNull(),
  note: text("note").notNull().default(""),
  requestJson: text("request_json").notNull(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  destinationJson: text("destination_json").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  warehouseId: text("warehouse_id").notNull().default("cn"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationItems.accountGroupId, administrationItems.id],
  }),
  check(
    "administration_stock_movements_kind_check",
    sql`${table.kind} IN ('inbound','adjustment','archive','metadata')`,
  ),
  check(
    "administration_stock_movements_delta_check",
    sql`typeof(${table.delta})='integer' AND ${table.delta} BETWEEN -99999999 AND 99999999`,
  ),
  check(
    "administration_stock_movements_stock_before_check",
    sql`${table.stockBefore} IS NULL OR (typeof(${table.stockBefore})='integer' AND ${table.stockBefore} BETWEEN 0 AND 99999999)`,
  ),
  check(
    "administration_stock_movements_stock_after_check",
    sql`${table.stockAfter} IS NULL OR (typeof(${table.stockAfter})='integer' AND ${table.stockAfter} BETWEEN 0 AND 99999999)`,
  ),
  check("administration_stock_movements_request_json_check", sql`json_valid(${table.requestJson})`),
  check(
    "administration_stock_movements_status_check",
    sql`${table.status} IN ('pending','sending','sent','failed','none')`,
  ),
  check("administration_stock_movements_destination_json_check", sql`json_valid(${table.destinationJson})`),
  check("administration_stock_movements_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  check(
    "administration_stock_movements_check",
    sql`(${table.kind}='inbound' AND ${table.delta}>0 AND ${table.stockAfter} IS NOT NULL AND ${table.stockAfter}=COALESCE(${table.stockBefore},0)+${table.delta} AND ${table.status}<>'none')
      OR (${table.kind}='adjustment' AND ${table.delta}<=0 AND ${table.stockAfter} IS NOT NULL AND ${table.stockAfter}=COALESCE(${table.stockBefore},0)+${table.delta} AND ${table.status}='none')
      OR (${table.kind} IN ('archive','metadata') AND ${table.delta}=0 AND ${table.stockAfter} IS ${table.stockBefore} AND ${table.status}='none')`,
  ),
  uniqueIndex("administration_stock_movement_archive").on(table.accountGroupId, table.itemId)
    .where(sql`${table.kind}='archive'`),
  index("administration_stock_movement_history").on(
    table.accountGroupId,
    table.itemId,
    sql`${table.occurredAt} DESC`,
    sql`${table.id} DESC`,
  ),
  index("administration_stock_movement_queue").on(
    table.accountGroupId,
    table.status,
    table.availableAt,
    table.leaseUntil,
  ),
  index("administration_stock_movements_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationStocktakeCancellations = sqliteTable("administration_stocktake_cancellations", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  stocktakeId: text("stocktake_id").notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.stocktakeId],
    foreignColumns: [administrationStocktakes.accountGroupId, administrationStocktakes.id],
  }),
  unique().on(table.accountGroupId, table.stocktakeId),
]);

export const administrationStocktakeLines = sqliteTable("administration_stocktake_lines", {
  accountGroupId: text("account_group_id").notNull(),
  stocktakeId: text("stocktake_id").notNull(),
  itemId: text("item_id").notNull(),
  position: integer("position").notNull(),
  itemName: text("item_name").notNull(),
  specification: text("specification").notNull().default(""),
  unit: text("unit").notNull(),
  bookQuantity: integer("book_quantity"),
  bookVersion: integer("book_version").notNull(),
  countedQuantity: integer("counted_quantity"),
  note: text("note").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.stocktakeId, table.itemId] }),
  foreignKey({
    columns: [table.accountGroupId, table.stocktakeId],
    foreignColumns: [administrationStocktakes.accountGroupId, administrationStocktakes.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.itemId],
    foreignColumns: [administrationItems.accountGroupId, administrationItems.id],
  }),
  check("administration_stocktake_lines_position_check", sql`${table.position} BETWEEN 0 AND 499`),
  check(
    "administration_stocktake_lines_book_quantity_check",
    sql`${table.bookQuantity} IS NULL OR (typeof(${table.bookQuantity})='integer' AND ${table.bookQuantity} BETWEEN 0 AND 99999999)`,
  ),
  check(
    "administration_stocktake_lines_book_version_check",
    sql`typeof(${table.bookVersion})='integer' AND ${table.bookVersion}>=1`,
  ),
  check(
    "administration_stocktake_lines_counted_quantity_check",
    sql`${table.countedQuantity} IS NULL OR (typeof(${table.countedQuantity})='integer' AND ${table.countedQuantity} BETWEEN 0 AND 99999999)`,
  ),
  check("administration_stocktake_lines_note_check", sql`length(${table.note})<=200`),
]);

export const administrationStocktakes = sqliteTable("administration_stocktakes", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  status: text("status").notNull().default("counting"),
  note: text("note").notNull().default(""),
  actorId: text("actor_id").notNull(),
  actorName: text("actor_name").notNull(),
  requestJson: text("request_json").notNull(),
  submitId: text("submit_id").notNull().default(""),
  submitRequestJson: text("submit_request_json").notNull().default(""),
  submittedAt: text("submitted_at").notNull().default(""),
  submittedBy: text("submitted_by").notNull().default(""),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  warehouseId: text("warehouse_id").notNull().default("cn"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("administration_stocktakes_status_check", sql`${table.status} IN ('counting','submitted')`),
  check("administration_stocktakes_note_check", sql`length(${table.note})<=300`),
  check("administration_stocktakes_request_json_check", sql`json_valid(${table.requestJson})`),
  check("administration_stocktakes_version_check", sql`typeof(${table.version})='integer' AND ${table.version}>=1`),
  check("administration_stocktakes_warehouse_id_check", sql`${table.warehouseId} IN ('cn','th')`),
  index("administration_stocktake_status").on(table.accountGroupId, table.status, sql`${table.createdAt} DESC`),
  index("administration_stocktakes_warehouse_scope").on(table.accountGroupId, table.warehouseId),
]);

export const administrationSupplyIdentities = sqliteTable("administration_supply_identities", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  requesterId: text("requester_id").notNull(),
  personId: text("person_id").notNull(),
  unionId: text("union_id").notNull(),
  hrApp: text("hr_app").notNull(),
  tenantKey: text("tenant_key").notNull(),
  createdAt: text("created_at").notNull(),
  legacyVerified: integer("legacy_verified").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.requesterId] }),
  unique().on(table.accountGroupId, table.unionId),
  unique().on(table.accountGroupId, table.personId),
  check("administration_supply_identities_legacy_verified_check", sql`${table.legacyVerified} IN (0,1)`),
]);

export const administrationWarehouseAdjustments = sqliteTable("administration_warehouse_adjustments", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  movementId: text("movement_id").notNull(),
  destinationJson: text("destination_json").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  externalId: text("external_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.movementId],
    foreignColumns: [administrationStockMovements.accountGroupId, administrationStockMovements.id],
  }),
  unique().on(table.accountGroupId, table.movementId),
  check("administration_warehouse_adjustments_destination_json_check", sql`json_valid(${table.destinationJson})`),
  check(
    "administration_warehouse_adjustments_status_check",
    sql`${table.status} IN('pending','sending','sent','failed')`,
  ),
  index("administration_warehouse_adjustments_pending").on(table.accountGroupId, table.status, table.availableAt),
]);

export const administrationWarehouses = sqliteTable("administration_warehouses", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  name: text("name").notNull(),
  enabled: integer("enabled").notNull().default(1),
  baseAppToken: text("base_app_token").notNull().default(""),
  inventoryTableId: text("inventory_table_id").notNull().default(""),
  inboundTableId: text("inbound_table_id").notNull().default(""),
  outboundTableId: text("outbound_table_id").notNull().default(""),
  baseUrl: text("base_url").notNull().default(""),
  ledgerKind: text("ledger_kind").notNull().default("legacy"),
  fieldMappingJson: text("field_mapping_json").notNull().default("{}"),
  version: integer("version").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  sourceSyncAt: text("source_sync_at").notNull().default(""),
  sourceErrorCode: text("source_error_code").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("administration_warehouses_id_check", sql`${table.id} IN ('cn','th')`),
  check("administration_warehouses_enabled_check", sql`${table.enabled} IN (0,1)`),
  check("administration_warehouses_ledger_kind_check", sql`${table.ledgerKind} IN ('legacy','linked')`),
  check("administration_warehouses_field_mapping_json_check", sql`json_valid(${table.fieldMappingJson})`),
]);

// 个人测评与对话偏好

export const mascotConversationTurns = sqliteTable("mascot_conversation_turns", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id").notNull(),
  userText: text("user_text").notNull(),
  assistantText: text("assistant_text").notNull(),
  createdAt: text("created_at").notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  unique().on(table.accountGroupId, table.id),
  index("mascot_conversation_turns_account_group_idx").on(table.accountGroupId),
  index("mascot_conversation_turns_owner_created_idx").on(table.ownerUserId, table.createdAt),
]);

export const mascotUserLanguageProfiles = sqliteTable("mascot_user_language_profiles", {
  ownerUserId: text("owner_user_id").notNull(),
  profileJson: text("profile_json").notNull().default("{}"),
  updatedAt: text("updated_at").notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.ownerUserId] }),
  index("mascot_user_language_profiles_account_group_idx").on(table.accountGroupId),
  uniqueIndex("mascot_user_language_profiles_tenant_business_key_idx").on(table.accountGroupId, table.ownerUserId),
]);

export const assessmentDirectoryInvitations = sqliteTable("assessment_directory_invitations", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  employeeId: text("employee_id").notNull(),
  personId: text("person_id").notNull(),
  identityJson: text("identity_json").notNull(),
  userId: text("user_id"),
  bindingId: text("binding_id"),
  createdBy: text("created_by").notNull(),
  dueAt: text("due_at").notNull(),
  assessmentScope: text("assessment_scope").notNull().default("fulfillment"),
  status: text("status").notNull().default("pending"),
  delivery: text("delivery").notNull().default("pending"),
  messageId: text("message_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({ columns: [table.accountGroupId, table.employeeId], foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id] }).onDelete("cascade"),
  check("assessment_directory_identity", sql`json_valid(${table.identityJson})`),
  check("assessment_directory_status", sql`${table.status} IN ('pending','completed','cancelled')`),
  check("assessment_directory_delivery", sql`${table.delivery} IN ('pending','sending','sent','skipped','failed')`),
  check("assessment_directory_scope", sql`${table.assessmentScope} IN ('fulfillment','ceiling','both')`),
  uniqueIndex("assessment_directory_pending").on(table.accountGroupId, table.employeeId).where(sql`${table.status}='pending'`),
  index("assessment_directory_queue").on(table.accountGroupId, table.delivery, table.createdAt, table.id),
]);

export const personalPotentialAssessments = sqliteTable("personal_potential_assessments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  userId: text("user_id").notNull().references(() => forgeUsers.id),
  id: text("id").notNull(),
  instrumentVersion: text("instrument_version").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  answersJson: text("answers_json").notNull(),
  reportJson: text("report_json").notNull().default(""),
  practiceJson: text("practice_json").notNull().default("{}"),
  model: text("model").notNull().default(""),
  error: text("error").notNull().default(""),
  runToken: text("run_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  providerStarted: integer("provider_started").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  startedAt: text("started_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "personal_potential_assessments_status_check",
    sql`${table.status} IN ('draft','analyzing','completed','failed')`,
  ),
  uniqueIndex("personal_potential_active").on(table.accountGroupId, table.userId)
    .where(sql`${table.status} <> 'completed'`),
  index("personal_potential_history").on(
    table.accountGroupId,
    table.userId,
    sql`${table.createdAt} DESC`,
    sql`${table.id} DESC`,
  ),
]);

export const potentialCeilingAssessments = sqliteTable("potential_ceiling_assessments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  userId: text("user_id").notNull().references(() => forgeUsers.id),
  id: text("id").notNull(),
  instrumentVersion: text("instrument_version").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("draft"),
  answersJson: text("answers_json").notNull(),
  reportJson: text("report_json").notNull().default(""),
  model: text("model").notNull().default(""),
  error: text("error").notNull().default(""),
  runToken: text("run_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  providerStarted: integer("provider_started").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  startedAt: text("started_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "potential_ceiling_assessments_status_check",
    sql`${table.status} IN ('draft','analyzing','completed','failed')`,
  ),
  uniqueIndex("potential_ceiling_active").on(table.accountGroupId, table.userId)
    .where(sql`${table.status} <> 'completed'`),
  index("potential_ceiling_history").on(
    table.accountGroupId,
    table.userId,
    sql`${table.createdAt} DESC`,
    sql`${table.id} DESC`,
  ),
]);

export const potentialCombinedAssessments = sqliteTable("potential_combined_assessments", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  userId: text("user_id").notNull().references(() => forgeUsers.id),
  id: text("id").notNull(),
  fulfillmentAssessmentId: text("fulfillment_assessment_id").notNull(),
  ceilingAssessmentId: text("ceiling_assessment_id").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status").notNull().default("analyzing"),
  reportJson: text("report_json").notNull().default(""),
  model: text("model").notNull().default(""),
  error: text("error").notNull().default(""),
  runToken: text("run_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  providerStarted: integer("provider_started").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  startedAt: text("started_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check(
    "potential_combined_assessments_status_check",
    sql`${table.status} IN ('analyzing','completed','failed')`,
  ),
  uniqueIndex("potential_combined_active").on(table.accountGroupId, table.userId)
    .where(sql`${table.status} = 'analyzing'`),
  index("potential_combined_history").on(
    table.accountGroupId,
    table.userId,
    sql`${table.createdAt} DESC`,
    sql`${table.id} DESC`,
  ),
]);

// HR 问答与假期余额

export const hrBotLeaveBalanceRows = sqliteTable("hr_bot_leave_balance_rows", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  snapshotId: text("snapshot_id").notNull(),
  feishuUserId: text("feishu_user_id").notNull(),
  employeeNo: text("employee_no").notNull().default(""),
  employeeName: text("employee_name").notNull().default(""),
  balancesJson: text("balances_json").notNull().default("{}"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.snapshotId, table.feishuUserId] }),
  foreignKey({
    columns: [table.accountGroupId, table.snapshotId],
    foreignColumns: [hrBotLeaveBalanceSnapshots.accountGroupId, hrBotLeaveBalanceSnapshots.id],
  }).onDelete("cascade"),
]);

export const hrBotLeaveBalanceSnapshots = sqliteTable("hr_bot_leave_balance_snapshots", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  version: integer("version").notNull().default(1),
  exportedAt: text("exported_at").notNull(),
  sourceFileName: text("source_file_name").notNull().default(""),
  sourceSha256: text("source_sha256").notNull().default(""),
  rowCount: integer("row_count").notNull().default(0),
  isCurrent: integer("is_current").notNull().default(1),
  uploadedBy: text("uploaded_by").notNull(),
  uploadedAt: text("uploaded_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("hr_bot_leave_balance_snapshots_version_check", sql`${table.version} > 0`),
  check("hr_bot_leave_balance_snapshots_row_count_check", sql`${table.rowCount} >= 0`),
  check("hr_bot_leave_balance_snapshots_is_current_check", sql`${table.isCurrent} IN (0, 1)`),
  index("idx_hr_bot_lbs_current").on(table.accountGroupId, table.isCurrent, sql`${table.version} DESC`),
]);

export const hrBotLogs = sqliteTable("hr_bot_logs", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  occurredAt: text("occurred_at").notNull(),
  receivedAt: text("received_at").notNull(),
  employeeKey: text("employee_key").notNull(),
  employeeName: text("employee_name").notNull().default(""),
  department: text("department").notNull().default(""),
  chatType: text("chat_type").notNull(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  outcome: text("outcome").notNull(),
  handoffTicketId: text("handoff_ticket_id").notNull().default(""),
  messageRole: text("message_role").notNull().default("employee"),
  handoffState: text("handoff_state").notNull().default(""),
  delivery: text("delivery").notNull(),
  durationMs: integer("duration_ms").notNull(),
  model: text("model").notNull().default(""),
  sourceTitlesJson: text("source_titles_json").notNull().default("[]"),
  policyEvidenceJson: text("policy_evidence_json"),
  errorCode: text("error_code").notNull().default(""),
  truncated: integer("truncated").notNull().default(0),
  reviewState: text("review_state").notNull().default("unreviewed"),
  reviewNote: text("review_note").notNull().default(""),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewedAt: text("reviewed_at").notNull().default(""),
  version: integer("version").notNull().default(1),
  workflowType: text("workflow_type").notNull().default("qa"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  check("hr_bot_logs_chat_type_check", sql`${table.chatType} IN ('p2p','group')`),
  check(
    "hr_bot_logs_outcome_check",
    sql`${table.outcome} IN ('answered','no_knowledge','model_error','delivery_error','processing_error','service_unavailable','human_pending','human_replied','human_closed')`,
  ),
  check("hr_bot_logs_delivery_check", sql`${table.delivery} IN ('sent','failed','unknown')`),
  check("hr_bot_logs_duration_ms_check", sql`${table.durationMs}>=0`),
  check(
    "hr_bot_logs_review_state_check",
    sql`${table.reviewState} IN ('unreviewed','reviewed','follow_up','knowledge_gap')`,
  ),
  check(
    "hr_bot_logs_workflow_type_check",
    sql`${table.workflowType} IN ('qa','handoff','supplies','probation','leave','remedy','travel_draft','mail','system')`,
  ),
  index("hr_bot_logs_employee").on(table.accountGroupId, table.employeeKey, sql`${table.occurredAt} DESC`),
  index("hr_bot_logs_ticket").on(table.accountGroupId, table.handoffTicketId, table.occurredAt),
  index("hr_bot_logs_time").on(table.accountGroupId, sql`${table.occurredAt} DESC`, table.id),
  index("idx_hr_bot_logs_workflow").on(table.accountGroupId, table.workflowType, sql`${table.occurredAt} DESC`),
]);

export const hrBotReviewEvents = sqliteTable("hr_bot_review_events", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  logId: text("log_id").notNull(),
  reviewState: text("review_state").notNull(),
  reviewNote: text("review_note").notNull().default(""),
  actorUsername: text("actor_username").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.logId],
    foreignColumns: [hrBotLogs.accountGroupId, hrBotLogs.id],
  }),
]);

// AI 运行与飞书助手

export const feishuAssistantRequests = sqliteTable("feishu_assistant_requests", {
  accountGroupId: text('account_group_id').notNull().references(() => accountGroups.id),
  id: text('id').notNull(),
  workId: text('work_id').notNull(),
  actorUserId: text('actor_user_id').notNull(),
  bindingId: text('binding_id').notNull(),
  bindingUpdatedAt: text('binding_updated_at').notNull(),
  query: text('query').notNull(),
  centralRunId: text('central_run_id').notNull().default(''),
  sourceRefs: text('source_refs').notNull().default('[]'),
  inputDigest: text('input_digest').notNull().default(''),
  model: text('model').notNull().default(''),
  outcome: text('outcome').notNull().default(''),
  backgroundRefs: text('background_refs').notNull().default('[]'),
  retryOfRequestId: text('retry_of_request_id').notNull().default(''),
  createdAt: text('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex('feishu_assistant_work').on(table.accountGroupId, table.workId),
  index('feishu_assistant_actor').on(table.accountGroupId, table.actorUserId, table.createdAt),
]);

export const feishuInboundWork = sqliteTable("feishu_inbound_work", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  appId: text("app_id").notNull(),
  tenantKey: text("tenant_key").notNull(),
  kind: text("kind").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  actorUserId: text("actor_user_id").notNull().references(() => forgeUsers.id),
  bindingId: text("binding_id").notNull(),
  bindingUpdatedAt: text("binding_updated_at").notNull(),
  openId: text("open_id").notNull(),
  actorScopeJson: text("actor_scope_json").notNull(),
  resourceId: text("resource_id").notNull(),
  payloadJson: text("payload_json").notNull(),
  aiRunRef: text("ai_run_ref").notNull().default(""),
  resultRef: text("result_ref").notNull().default(""),
  status: text("status").notNull().default("pending"),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex("feishu_inbound_dedupe").on(
    table.accountGroupId,
    table.appId,
    table.tenantKey,
    table.kind,
    table.dedupeKey,
  ),
  index("feishu_inbound_queue").on(table.status, table.availableAt, table.leaseUntil),
  index("feishu_inbound_actor").on(table.accountGroupId, table.actorUserId, table.createdAt),
]);

export const feishuResultOutbox = sqliteTable("feishu_result_outbox", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  workId: text("work_id").notNull(),
  resourceId: text("resource_id").notNull(),
  actorUserId: text("actor_user_id").notNull().references(() => forgeUsers.id),
  bindingId: text("binding_id").notNull(),
  bindingUpdatedAt: text("binding_updated_at").notNull(),
  appId: text("app_id").notNull(),
  tenantKey: text("tenant_key").notNull(),
  targetKind: text("target_kind").notNull(),
  targetOpenId: text("target_open_id").notNull().default(""),
  targetChatId: text("target_chat_id").notNull().default(""),
  targetProjectId: text("target_project_id").notNull().default(""),
  purpose: text("purpose").notNull(),
  cardJson: text("card_json").notNull().default(""),
  stableUuid: text("stable_uuid").notNull(),
  messageId: text("message_id").notNull().default(""),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  firstAttemptAt: text("first_attempt_at").notNull().default(""),
  uncertainAt: text("uncertain_at").notNull().default(""),
  availableAt: text("available_at").notNull(),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  uniqueIndex("feishu_result_once").on(table.accountGroupId, table.workId, table.purpose),
  foreignKey({
    columns: [table.accountGroupId, table.workId],
    foreignColumns: [feishuInboundWork.accountGroupId, feishuInboundWork.id],
  }),
  index("feishu_result_delivery_queue").on(table.accountGroupId, table.status, table.availableAt, table.leaseUntil),
]);

export const forgeAiApplyReceipts = sqliteTable("forge_ai_apply_receipts", {
  accountGroupId: text("account_group_id").notNull(),
  executionScope: text("execution_scope").notNull().default(""),
  id: text("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull(),
  runStore: text("run_store").notNull(),
  runId: text("run_id").notNull(),
  surface: text("surface").notNull(),
  status: text("status").notNull().default("pending"),
  reviewerUsername: text("reviewer_username").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  targetVersionBefore: integer("target_version_before").notNull().default(0),
  targetVersionAfter: integer("target_version_after").notNull().default(0),
  beforeSnapshot: text("before_snapshot").notNull().default("{}"),
  plannedSnapshot: text("planned_snapshot").notNull().default("{}"),
  afterSnapshot: text("after_snapshot").notNull().default("{}"),
  auditId: text("audit_id").notNull().default(""),
  correctionOfReceiptId: text("correction_of_receipt_id").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("forge_ai_apply_receipts_idempotency_idx").on(table.accountGroupId, table.idempotencyKey),
  index("forge_ai_apply_receipts_run_idx").on(table.runStore, table.runId),
  index("forge_ai_apply_receipts_target_idx").on(table.targetType, table.targetId, table.createdAt),
  check("forge_ai_apply_receipts_status_check", sql`${table.status} IN ('pending','applied','failed')`),
]);

export const forgeAiInputChunks = sqliteTable("forge_ai_input_chunks", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  runStore: text("run_store").notNull(),
  runId: text("run_id").notNull(),
  textId: integer("text_id").notNull(),
  chunkIndex: integer("chunk_index").notNull(),
  contentJson: text("content_json").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.runStore, table.runId, table.textId, table.chunkIndex] }),
  check("forge_ai_input_chunks_run_store_check", sql`${table.runStore} IN ('generic','recruitment')`),
  check("forge_ai_input_chunks_text_id_check", sql`${table.textId}>=0`),
  check("forge_ai_input_chunks_chunk_index_check", sql`${table.chunkIndex}>=0`),
]);

export const forgeAiRunEvents = sqliteTable("forge_ai_run_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  runStore: text("run_store").notNull(),
  runId: text("run_id").notNull(),
  eventType: text("event_type").notNull(),
  fromStatus: text("from_status").notNull().default(""),
  toStatus: text("to_status").notNull().default(""),
  actorUsername: text("actor_username").notNull().default(""),
  payload: text("payload").notNull().default("{}"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("forge_ai_run_events_run_idx").on(table.runStore, table.runId, table.createdAt),
]);

export const forgeAiRuns = sqliteTable("forge_ai_runs", {
  accountGroupId: text("account_group_id").notNull(),
  executionScope: text("execution_scope").notNull().default(""),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  surface: text("surface").notNull(),
  sourceId: text("source_id").notNull().default(""),
  projectId: text("project_id").notNull().default(""),
  sourcePath: text("source_path").notNull().default(""),
  status: text("status").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  schemaVersion: text("schema_version").notNull(),
  inputSnapshot: text("input_snapshot").notNull(),
  outputSnapshot: text("output_snapshot").notNull().default(""),
  queuedAt: text("queued_at").notNull().default(""),
  progressPhase: text("progress_phase").notNull().default("queued"),
  progressPercent: integer("progress_percent").notNull().default(0),
  heartbeatAt: text("heartbeat_at").notNull().default(""),
  cancelRequestedAt: text("cancel_requested_at").notNull().default(""),
  reviewStatus: text("review_status").notNull().default("pending"),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewNote: text("review_note").notNull().default(""),
  retryOfRunId: text("retry_of_run_id").notNull().default(""),
  leaseToken: text("lease_token").notNull().default(""),
  leaseExpiresAt: text("lease_expires_at").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  errorMessage: text("error_message").notNull().default(""),
  errorDetail: text("error_detail").notNull().default(""),
  evaluation: text("evaluation").notNull().default(""),
  startedAt: text("started_at").notNull(),
  completedAt: text("completed_at").notNull().default(""),
  durationMs: integer("duration_ms").notNull().default(0),
  updatedAt: text("updated_at").notNull().default(""),
}, (table) => [
  index("forge_ai_runs_user_idx").on(table.username, table.startedAt),
]);

// 绩效管理

export const forgePerformanceMetrics = sqliteTable("forge_performance_metrics", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  route: text("route").notNull(),
  metric: text("metric").notNull(),
  value: real("value").notNull(),
  rating: text("rating").notNull().default(""),
  navigationType: text("navigation_type").notNull().default(""),
  createdAt: text("created_at").notNull(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
}, (table) => [
  unique().on(table.accountGroupId, table.id),
  index("forge_performance_metrics_account_group_idx").on(table.accountGroupId),
  index("forge_performance_metrics_route_idx").on(table.route, table.metric, table.createdAt),
]);

export const performance360Invitations = sqliteTable("performance_360_invitations", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  reviewId: text("review_id").notNull(),
  giverUserId: text("giver_user_id").notNull(),
  inviterUserId: text("inviter_user_id").notNull(),
  status: text("status").notNull(),
  closesAt: text("closes_at").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceReviews.accountGroupId, performanceReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.giverUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.inviterUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.reviewId, table.giverUserId),
  unique().on(table.accountGroupId, table.id, table.reviewId, table.giverUserId),
  check(
    "performance_360_invitations_status_check",
    sql`${table.status} IN ('invited','submitted','expired','cancelled')`,
  ),
  check("performance_360_invitations_version_check", sql`${table.version}>0`),
  check("performance_360_invitations_check", sql`${table.giverUserId}<>${table.inviterUserId}`),
  index("performance_360_invitations_giver").on(
    table.accountGroupId,
    table.giverUserId,
    table.status,
    table.closesAt,
  ),
]);

export const performance360Responses = sqliteTable("performance_360_responses", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  invitationId: text("invitation_id").notNull(),
  reviewId: text("review_id").notNull(),
  giverUserId: text("giver_user_id").notNull(),
  responseJson: text("response_json").notNull(),
  submittedAt: text("submitted_at").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.invitationId, table.reviewId, table.giverUserId],
    foreignColumns: [performance360Invitations.accountGroupId, performance360Invitations.id, performance360Invitations.reviewId, performance360Invitations.giverUserId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceReviews.accountGroupId, performanceReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.giverUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.invitationId),
  check("performance_360_responses_response_json_check", sql`json_valid(${table.responseJson})`),
  check("performance_360_responses_version_check", sql`${table.version}>0`),
  index("performance_360_responses_review").on(table.accountGroupId, table.reviewId, table.submittedAt),
]);

export const performanceActionLinks = sqliteTable("performance_action_links", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  sourceType: text("source_type").notNull(),
  sourceId: text("source_id").notNull(),
  coachingId: text("coaching_id"),
  goalId: text("goal_id"),
  actionItemId: text("action_item_id").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.coachingId],
    foreignColumns: [performanceCoaching.accountGroupId, performanceCoaching.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.goalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.actionItemId],
    foreignColumns: [forgeActionItems.accountGroupId, forgeActionItems.id],
  }),
  unique().on(table.accountGroupId, table.actionItemId),
  check("performance_action_links_source_type_check", sql`${table.sourceType} IN ('coaching','goal')`),
  check("performance_action_links_version_check", sql`${table.version}>0`),
  check(
    "performance_action_links_check",
    sql`(${table.sourceType}='coaching' AND ${table.sourceId}=${table.coachingId} AND ${table.coachingId} IS NOT NULL AND ${table.goalId} IS NULL)
      OR (${table.sourceType}='goal' AND ${table.sourceId}=${table.goalId} AND ${table.goalId} IS NOT NULL AND ${table.coachingId} IS NULL)`,
  ),
  index("performance_action_links_source").on(table.accountGroupId, table.sourceType, table.sourceId),
]);

export const performanceAiDrafts = sqliteTable("performance_ai_drafts", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  feature: text("feature").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  targetVersion: integer("target_version").notNull(),
  inputRefsJson: text("input_refs_json").notNull(),
  userInputJson: text("user_input_json").notNull(),
  currentRevision: integer("current_revision").notNull(),
  selectedCandidateId: text("selected_candidate_id"),
  runId: text("run_id"),
  state: text("state").notNull(),
  creatorUserId: text("creator_user_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.creatorUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.runId],
    foreignColumns: [forgeAiRuns.accountGroupId, forgeAiRuns.id],
  }),
  check(
    "performance_ai_drafts_feature_check",
    sql`${table.feature} IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12','A13','A14')`,
  ),
  check("performance_ai_drafts_target_version_check", sql`${table.targetVersion}>0`),
  check("performance_ai_drafts_input_refs_json_check", sql`json_valid(${table.inputRefsJson})`),
  check("performance_ai_drafts_user_input_json_check", sql`json_valid(${table.userInputJson})`),
  check("performance_ai_drafts_current_revision_check", sql`${table.currentRevision}>0`),
  check(
    "performance_ai_drafts_state_check",
    sql`${table.state} IN ('draft','running','ready','adopted','cancelled','failed')`,
  ),
]);

export const performanceAnalyses = sqliteTable("performance_analyses", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  feature: text("feature").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  targetVersion: integer("target_version").notNull(),
  sourceRefsJson: text("source_refs_json").notNull(),
  sourceHash: text("source_hash").notNull(),
  resultJson: text("result_json").notNull(),
  reviewedBy: text("reviewed_by"),
  reviewedAt: text("reviewed_at"),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.createdBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  check(
    "performance_analyses_feature_check",
    sql`${table.feature} IN ('A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12','A13','A14')`,
  ),
  check("performance_analyses_target_version_check", sql`${table.targetVersion}>0`),
  check("performance_analyses_source_refs_json_check", sql`json_valid(${table.sourceRefsJson})`),
  check("performance_analyses_result_json_check", sql`json_valid(${table.resultJson})`),
  check(
    "performance_analyses_check",
    sql`(${table.reviewedBy} IS NULL AND ${table.reviewedAt} IS NULL) OR (${table.reviewedBy} IS NOT NULL AND ${table.reviewedAt} IS NOT NULL)`,
  ),
]);

export const performanceApplicationEvents = sqliteTable("performance_application_events", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  applicationId: text("application_id").notNull(),
  applicationVersion: integer("application_version").notNull(),
  eventType: text("event_type").notNull(),
  payloadJson: text("payload_json").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.applicationId],
    foreignColumns: [performanceApplications.accountGroupId, performanceApplications.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.actorUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  check("performance_application_events_application_version_check", sql`${table.applicationVersion}>0`),
  check(
    "performance_application_events_event_type_check",
    sql`${table.eventType} IN ('review','checkpoint','communication','closure','progress')`,
  ),
  check("performance_application_events_payload_json_check", sql`json_valid(${table.payloadJson})`),
  index("performance_application_events_application").on(
    table.accountGroupId,
    table.applicationId,
    table.createdAt,
    table.id,
  ),
]);

export const performanceApplications = sqliteTable("performance_applications", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  kind: text("kind").notNull(),
  sourceType: text("source_type").notNull(),
  resultId: text("result_id").notNull(),
  resultVersion: integer("result_version").notNull(),
  subjectType: text("subject_type").notNull(),
  employeeId: text("employee_id"),
  centerId: text("center_id"),
  departmentId: text("department_id"),
  payloadJson: text("payload_json").notNull(),
  state: text("state").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.createdBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.updatedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  check(
    "performance_applications_kind_check",
    sql`${table.kind} IN ('idp','pip','compensation','strategy_budget','department_bonus')`,
  ),
  check(
    "performance_applications_source_type_check",
    sql`${table.sourceType} IN ('employee_result','organization_result')`,
  ),
  check("performance_applications_result_version_check", sql`${table.resultVersion}>0`),
  check("performance_applications_subject_type_check", sql`${table.subjectType} IN ('employee','org')`),
  check("performance_applications_payload_json_check", sql`json_valid(${table.payloadJson})`),
  check(
    "performance_applications_state_check",
    sql`${table.state} IN ('draft','hr_review','communicated','active','closed','cancelled')`,
  ),
  check("performance_applications_version_check", sql`${table.version}>0`),
  check(
    "performance_applications_check",
    sql`(${table.kind} IN ('idp','pip','compensation') AND ${table.sourceType}='employee_result' AND ${table.subjectType}='employee' AND ${table.employeeId} IS NOT NULL AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL)
      OR (${table.kind} IN ('strategy_budget','department_bonus') AND ${table.sourceType}='organization_result' AND ${table.subjectType}='org' AND ${table.employeeId} IS NULL AND ${table.centerId} IS NOT NULL AND (${table.kind}<>'department_bonus' OR ${table.departmentId} IS NOT NULL))`,
  ),
  index("performance_applications_employee").on(
    table.accountGroupId,
    table.employeeId,
    table.kind,
    table.state,
    sql`${table.updatedAt} DESC`,
  ),
]);

export const performanceCalibrations = sqliteTable("performance_calibrations", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  reviewId: text("review_id").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  beforeGradeCode: text("before_grade_code"),
  afterGradeCode: text("after_grade_code").notNull(),
  reason: text("reason").notNull(),
  reviewBeforeVersion: integer("review_before_version").notNull(),
  reviewAfterVersion: integer("review_after_version").notNull(),
  requestId: text("request_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceReviews.accountGroupId, performanceReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.actorUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.reviewId, table.reviewAfterVersion),
  check("performance_calibrations_review_before_version_check", sql`${table.reviewBeforeVersion}>0`),
  check("performance_calibrations_review_after_version_check", sql`${table.reviewAfterVersion}>0`),
  check("performance_calibrations_check", sql`${table.reviewAfterVersion}=${table.reviewBeforeVersion}+1`),
  check("performance_calibrations_check_2", sql`length(trim(${table.reason}))>0`),
]);

export const performanceCoaching = sqliteTable("performance_coaching", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  goalId: text("goal_id"),
  coachingType: text("coaching_type").notNull(),
  subjectType: text("subject_type").notNull(),
  centerId: text("center_id"),
  departmentId: text("department_id"),
  employeeId: text("employee_id"),
  managerUserId: text("manager_user_id").notNull(),
  meetingDate: text("meeting_date").notNull(),
  topicsJson: text("topics_json").notNull(),
  notes: text("notes").notNull(),
  nextDate: text("next_date"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.goalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.managerUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  check(
    "performance_coaching_coaching_type_check",
    sql`${table.coachingType} IN ('strategy_review','org_review','one_to_one')`,
  ),
  check("performance_coaching_subject_type_check", sql`${table.subjectType} IN ('company','org','employee')`),
  check("performance_coaching_topics_json_check", sql`json_valid(${table.topicsJson})`),
  check("performance_coaching_version_check", sql`${table.version}>0`),
  check(
    "performance_coaching_check",
    sql`(${table.subjectType}='company' AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL AND ${table.employeeId} IS NULL)
      OR (${table.subjectType}='org' AND ${table.centerId} IS NOT NULL AND ${table.employeeId} IS NULL)
      OR (${table.subjectType}='employee' AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL AND ${table.employeeId} IS NOT NULL)`,
  ),
  index("performance_coaching_subject").on(
    table.accountGroupId,
    table.subjectType,
    table.employeeId,
    table.centerId,
    table.departmentId,
    sql`${table.meetingDate} DESC`,
  ),
]);

export const performanceCommands = sqliteTable("performance_commands", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  actorUserId: text("actor_user_id").notNull(),
  requestId: text("request_id").notNull(),
  commandJson: text("command_json").notNull(),
  resultJson: text("result_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.actorUserId, table.requestId] }),
  check("performance_commands_command_json_check", sql`json_valid(${table.commandJson})`),
  check("performance_commands_result_json_check", sql`json_valid(${table.resultJson})`),
]);

export const performanceCycles = sqliteTable("performance_cycles", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  ruleId: text("rule_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  scopeType: text("scope_type").notNull(),
  centerId: text("center_id"),
  departmentId: text("department_id"),
  employeeId: text("employee_id"),
  period: text("period").notNull(),
  startAt: text("start_at").notNull(),
  endAt: text("end_at").notNull(),
  selfDeadline: text("self_deadline").notNull(),
  managerDeadline: text("manager_deadline").notNull(),
  feedbackDeadline: text("feedback_deadline").notNull(),
  calibrationDeadline: text("calibration_deadline").notNull(),
  requires360: integer("requires_360").notNull(),
  ruleSnapshotJson: text("rule_snapshot_json").notNull(),
  participantSnapshotJson: text("participant_snapshot_json").notNull(),
  state: text("state").notNull(),
  activatedAt: text("activated_at"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.ruleId, table.ruleVersion],
    foreignColumns: [performanceRules.accountGroupId, performanceRules.id, performanceRules.version],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  unique().on(table.accountGroupId, table.id, table.version),
  check("performance_cycles_rule_version_check", sql`${table.ruleVersion}>0`),
  check("performance_cycles_scope_type_check", sql`${table.scopeType} IN ('company','org','employee')`),
  check("performance_cycles_requires_360_check", sql`${table.requires360} IN (0,1)`),
  check("performance_cycles_rule_snapshot_json_check", sql`json_valid(${table.ruleSnapshotJson})`),
  check("performance_cycles_participant_snapshot_json_check", sql`json_valid(${table.participantSnapshotJson})`),
  check("performance_cycles_state_check", sql`${table.state} IN ('draft','active','calibrating','closed','archived')`),
  check("performance_cycles_version_check", sql`${table.version}>0`),
  check(
    "performance_cycles_check",
    sql`(${table.scopeType}='company' AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL AND ${table.employeeId} IS NULL)
      OR (${table.scopeType}='org' AND ${table.centerId} IS NOT NULL AND ${table.employeeId} IS NULL)
      OR (${table.scopeType}='employee' AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL AND ${table.employeeId} IS NOT NULL)`,
  ),
  check(
    "performance_cycles_check_2",
    sql`${table.startAt}<=${table.selfDeadline} AND ${table.selfDeadline}<=${table.managerDeadline} AND ${table.managerDeadline}<=${table.calibrationDeadline} AND ${table.calibrationDeadline}<=${table.endAt}`,
  ),
  check(
    "performance_cycles_check_3",
    sql`${table.startAt}<=${table.feedbackDeadline} AND ${table.feedbackDeadline}<=${table.calibrationDeadline}`,
  ),
  index("performance_cycles_scope").on(
    table.accountGroupId,
    table.scopeType,
    table.employeeId,
    table.centerId,
    table.departmentId,
    table.state,
    sql`${table.startAt} DESC`,
  ),
]);

export const performanceFeedback = sqliteTable("performance_feedback", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  feedbackType: text("feedback_type").notNull(),
  giverUserId: text("giver_user_id").notNull(),
  receiverEmployeeId: text("receiver_employee_id").notNull(),
  content: text("content").notNull(),
  readAt: text("read_at"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.giverUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.receiverEmployeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  check("performance_feedback_feedback_type_check", sql`${table.feedbackType} IN ('praise','suggestion')`),
  check("performance_feedback_version_check", sql`${table.version}>0`),
  index("performance_feedback_receiver").on(
    table.accountGroupId,
    table.receiverEmployeeId,
    sql`${table.createdAt} DESC`,
  ),
]);

export const performanceFiles = sqliteTable("performance_files", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  parentType: text("parent_type").notNull(),
  parentId: text("parent_id").notNull(),
  authorizedOwnerUserId: text("authorized_owner_user_id").notNull(),
  objectKey: text("object_key").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  contentHash: text("content_hash").notNull(),
  uploadAttemptId: text("upload_attempt_id").notNull(),
  status: text("status").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.authorizedOwnerUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.objectKey),
  check("performance_files_parent_type_check", sql`${table.parentType} IN ('goal','update','coaching','feedback')`),
  check("performance_files_size_check", sql`${table.size}>0`),
  check("performance_files_status_check", sql`${table.status} IN ('uploading','ready','failed')`),
  check("performance_files_version_check", sql`${table.version}>0`),
  index("performance_files_parent").on(table.accountGroupId, table.parentType, table.parentId, table.status),
]);

export const performanceGoalMetrics = sqliteTable("performance_goal_metrics", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  goalId: text("goal_id").notNull(),
  id: text("id").notNull(),
  kind: text("kind").notNull(),
  unit: text("unit").notNull(),
  baseline: real("baseline"),
  target: real("target"),
  current: real("current"),
  direction: text("direction").notNull(),
  calculationBasis: text("calculation_basis").notNull(),
  additive: integer("additive").notNull(),
  weight: real("weight").notNull(),
  deliverable: text("deliverable").notNull(),
  acceptance: text("acceptance").notNull(),
  done: integer("done"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.goalId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.goalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  check("performance_goal_metrics_kind_check", sql`${table.kind} IN ('numeric','milestone','binary')`),
  check("performance_goal_metrics_direction_check", sql`${table.direction} IN ('increase','decrease')`),
  check("performance_goal_metrics_additive_check", sql`${table.additive} IN (0,1)`),
  check("performance_goal_metrics_weight_check", sql`${table.weight}>=0 AND ${table.weight}<=100`),
  check("performance_goal_metrics_done_check", sql`${table.done} IN (0,1)`),
  check("performance_goal_metrics_version_check", sql`${table.version}>0`),
]);

export const performanceGoalRevisions = sqliteTable("performance_goal_revisions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  goalId: text("goal_id").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  requestId: text("request_id").notNull(),
  beforeVersion: integer("before_version").notNull(),
  afterVersion: integer("after_version").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.goalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  unique().on(table.accountGroupId, table.goalId, table.afterVersion),
  check("performance_goal_revisions_snapshot_json_check", sql`json_valid(${table.snapshotJson})`),
]);

export const performanceGoals = sqliteTable("performance_goals", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  level: text("level").notNull(),
  employeeId: text("employee_id"),
  centerId: text("center_id"),
  departmentId: text("department_id"),
  ownerUserId: text("owner_user_id"),
  managerUserId: text("manager_user_id"),
  title: text("title").notNull(),
  description: text("description").notNull(),
  goalType: text("goal_type").notNull(),
  bscDimension: text("bsc_dimension"),
  period: text("period").notNull(),
  startDate: text("start_date"),
  endDate: text("end_date"),
  parentId: text("parent_id"),
  alignType: text("align_type").notNull(),
  crossLevel: integer("cross_level").notNull(),
  weight: real("weight").notNull(),
  lifecycle: text("lifecycle").notNull(),
  progress: real("progress"),
  health: text("health").notNull(),
  dropReason: text("drop_reason").notNull(),
  returnReason: text("return_reason").notNull().default(""),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.ownerUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.managerUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.parentId],
    foreignColumns: [table.accountGroupId, table.id],
  }),
  check("performance_goals_level_check", sql`${table.level} IN ('company','org','personal')`),
  check("performance_goals_goal_type_check", sql`${table.goalType} IN ('KPI','OKR','behavior','project')`),
  check(
    "performance_goals_bsc_dimension_check",
    sql`${table.bscDimension} IN ('financial','customer','internal_process','learning_growth')`,
  ),
  check("performance_goals_align_type_check", sql`${table.alignType} IN ('direct','support')`),
  check("performance_goals_cross_level_check", sql`${table.crossLevel} IN (0,1)`),
  check("performance_goals_weight_check", sql`${table.weight}>=0 AND ${table.weight}<=100`),
  check(
    "performance_goals_lifecycle_check",
    sql`${table.lifecycle} IN ('draft','pending_approval','published','archived')`,
  ),
  check("performance_goals_progress_check", sql`${table.progress}>=0 AND ${table.progress}<=100`),
  check("performance_goals_health_check", sql`${table.health} IN ('on_track','at_risk','off_track','done','dropped')`),
  check("performance_goals_version_check", sql`${table.version}>0`),
  check(
    "performance_goals_check",
    sql`(${table.level}='company' AND ${table.employeeId} IS NULL AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL) OR (${table.level}='org' AND ${table.employeeId} IS NULL AND ${table.centerId} IS NOT NULL) OR (${table.level}='personal' AND ${table.employeeId} IS NOT NULL AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL)`,
  ),
  check("performance_goals_check_2", sql`${table.health}<>'dropped' OR length(trim(${table.dropReason}))>0`),
  index("performance_goals_parent").on(table.accountGroupId, table.parentId),
  index("performance_goals_scope").on(
    table.accountGroupId,
    table.employeeId,
    table.centerId,
    table.departmentId,
    table.lifecycle,
    table.id,
  ),
]);

export const performanceGrants = sqliteTable("performance_grants", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  userId: text("user_id").notNull(),
  action: text("action").notNull(),
  scopeType: text("scope_type").notNull(),
  centerId: text("center_id"),
  departmentId: text("department_id"),
  active: integer("active").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.userId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  check("performance_grants_scope_type_check", sql`${table.scopeType} IN ('company','center','department')`),
  check("performance_grants_active_check", sql`${table.active} IN (0,1)`),
  check("performance_grants_version_check", sql`${table.version}>0`),
  check(
    "performance_grants_check",
    sql`(${table.scopeType}='company' AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL) OR (${table.scopeType}='center' AND ${table.centerId} IS NOT NULL AND ${table.departmentId} IS NULL) OR (${table.scopeType}='department' AND ${table.centerId} IS NOT NULL AND ${table.departmentId} IS NOT NULL)`,
  ),
  index("performance_grants_actor").on(table.accountGroupId, table.userId, table.action, table.active),
]);

export const performanceOrganizationCycles = sqliteTable("performance_organization_cycles", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  ruleId: text("rule_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  period: text("period").notNull(),
  startAt: text("start_at").notNull(),
  reviewDeadline: text("review_deadline").notNull(),
  calibrationDeadline: text("calibration_deadline").notNull(),
  endAt: text("end_at").notNull(),
  ruleSnapshotJson: text("rule_snapshot_json").notNull(),
  state: text("state").notNull(),
  activatedAt: text("activated_at"),
  closedAt: text("closed_at"),
  archivedAt: text("archived_at"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.ruleId, table.ruleVersion],
    foreignColumns: [performanceRules.accountGroupId, performanceRules.id, performanceRules.version],
  }),
  unique().on(table.accountGroupId, table.id, table.version),
  check("performance_organization_cycles_rule_version_check", sql`${table.ruleVersion}>0`),
  check("performance_organization_cycles_rule_snapshot_json_check", sql`json_valid(${table.ruleSnapshotJson})`),
  check(
    "performance_organization_cycles_state_check",
    sql`${table.state} IN ('draft','active','calibrating','closed','archived')`,
  ),
  check("performance_organization_cycles_version_check", sql`${table.version}>0`),
  check(
    "performance_organization_cycles_check",
    sql`${table.startAt}<=${table.reviewDeadline} AND ${table.reviewDeadline}<=${table.calibrationDeadline} AND ${table.calibrationDeadline}<=${table.endAt}`,
  ),
  index("performance_organization_cycles_period").on(table.accountGroupId, table.period, table.state),
  index("performance_organization_cycles_state").on(table.accountGroupId, table.state, sql`${table.startAt} DESC`),
]);

export const performanceOrganizationResults = sqliteTable("performance_organization_results", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  reviewId: text("review_id").notNull(),
  cycleId: text("cycle_id").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectKey: text("subject_key").notNull(),
  centerId: text("center_id").notNull(),
  departmentId: text("department_id"),
  reviewVersion: integer("review_version").notNull(),
  ruleId: text("rule_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  gradeCode: text("grade_code").notNull(),
  resultSnapshotJson: text("result_snapshot_json").notNull(),
  state: text("state").notNull(),
  supersedesResultId: text("supersedes_result_id"),
  correctionReason: text("correction_reason").notNull().default(""),
  publishedBy: text("published_by").notNull(),
  publishedAt: text("published_at").notNull(),
  acknowledgedBy: text("acknowledged_by"),
  acknowledgedAt: text("acknowledged_at"),
  closedAt: text("closed_at"),
  archivedAt: text("archived_at"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceOrganizationReviews.accountGroupId, performanceOrganizationReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.cycleId],
    foreignColumns: [performanceOrganizationCycles.accountGroupId, performanceOrganizationCycles.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.ruleId, table.ruleVersion],
    foreignColumns: [performanceRules.accountGroupId, performanceRules.id, performanceRules.version],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.publishedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.acknowledgedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.supersedesResultId],
    foreignColumns: [table.accountGroupId, table.id],
  }),
  unique().on(table.accountGroupId, table.reviewId, table.reviewVersion),
  check("performance_organization_results_subject_type_check", sql`${table.subjectType} IN ('center','department')`),
  check("performance_organization_results_review_version_check", sql`${table.reviewVersion}>0`),
  check("performance_organization_results_rule_version_check", sql`${table.ruleVersion}>0`),
  check("performance_organization_results_result_snapshot_json_check", sql`json_valid(${table.resultSnapshotJson})`),
  check(
    "performance_organization_results_state_check",
    sql`${table.state} IN ('published','acknowledged','closed','archived','superseded')`,
  ),
  check("performance_organization_results_version_check", sql`${table.version}>0`),
  check(
    "performance_organization_results_check",
    sql`(${table.subjectType}='center' AND ${table.departmentId} IS NULL AND ${table.subjectKey}='center:'||${table.centerId})
      OR (${table.subjectType}='department' AND ${table.departmentId} IS NOT NULL AND ${table.subjectKey}='department:'||${table.departmentId})`,
  ),
  check(
    "performance_organization_results_check_2",
    sql`${table.supersedesResultId} IS NULL OR ${table.supersedesResultId}<>${table.id}`,
  ),
  check(
    "performance_organization_results_check_3",
    sql`(${table.supersedesResultId} IS NULL AND ${table.correctionReason}='') OR (${table.supersedesResultId} IS NOT NULL AND length(trim(${table.correctionReason}))>0)`,
  ),
  check(
    "performance_organization_results_check_4",
    sql`(${table.acknowledgedBy} IS NULL AND ${table.acknowledgedAt} IS NULL) OR (${table.acknowledgedBy} IS NOT NULL AND ${table.acknowledgedAt} IS NOT NULL)`,
  ),
  check(
    "performance_organization_results_check_5",
    sql`(${table.state}='published' AND ${table.acknowledgedAt} IS NULL) OR ${table.state}<>'published'`,
  ),
  index("performance_organization_results_review").on(
    table.accountGroupId,
    table.reviewId,
    table.state,
    sql`${table.reviewVersion} DESC`,
  ),
  index("performance_organization_results_subject").on(
    table.accountGroupId,
    table.subjectType,
    table.centerId,
    table.departmentId,
    table.state,
    sql`${table.publishedAt} DESC`,
  ),
]);

export const performanceOrganizationReviewItems = sqliteTable("performance_organization_review_items", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  reviewId: text("review_id").notNull(),
  id: text("id").notNull(),
  kind: text("kind").notNull(),
  sourceGoalId: text("source_goal_id").notNull(),
  sourceGoalVersion: integer("source_goal_version").notNull(),
  sourceProgressVersion: integer("source_progress_version"),
  sourceProgressSourceVersion: integer("source_progress_source_version"),
  weight: real("weight").notNull(),
  frozenProgress: real("frozen_progress"),
  frozenWeightTotal: real("frozen_weight_total").notNull(),
  frozenWeightValid: integer("frozen_weight_valid").notNull(),
  frozenMissing: integer("frozen_missing").notNull(),
  goalSnapshotJson: text("goal_snapshot_json").notNull(),
  progressSnapshotJson: text("progress_snapshot_json").notNull(),
  evidenceJson: text("evidence_json").notNull(),
  reviewerScore: real("reviewer_score"),
  reviewerComment: text("reviewer_comment").notNull().default(""),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.reviewId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceOrganizationReviews.accountGroupId, performanceOrganizationReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.sourceGoalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  check("performance_organization_review_items_kind_check", sql`${table.kind} IN ('KPI','OKR','behavior')`),
  check("performance_organization_review_items_source_goal_version_check", sql`${table.sourceGoalVersion}>0`),
  check(
    "performance_organization_review_items_source_progress_version_check",
    sql`${table.sourceProgressVersion} IS NULL OR ${table.sourceProgressVersion}>0`,
  ),
  check(
    "performance_organization_review_items_source_progress_source_version_check",
    sql`${table.sourceProgressSourceVersion} IS NULL OR ${table.sourceProgressSourceVersion}>=0`,
  ),
  check("performance_organization_review_items_weight_check", sql`${table.weight}>=0 AND ${table.weight}<=100`),
  check(
    "performance_organization_review_items_frozen_progress_check",
    sql`${table.frozenProgress}>=0 AND ${table.frozenProgress}<=100`,
  ),
  check("performance_organization_review_items_frozen_weight_total_check", sql`${table.frozenWeightTotal}>=0`),
  check("performance_organization_review_items_frozen_weight_valid_check", sql`${table.frozenWeightValid} IN (0,1)`),
  check("performance_organization_review_items_frozen_missing_check", sql`${table.frozenMissing} IN (0,1)`),
  check("performance_organization_review_items_goal_snapshot_json_check", sql`json_valid(${table.goalSnapshotJson})`),
  check(
    "performance_organization_review_items_progress_snapshot_json_check",
    sql`json_valid(${table.progressSnapshotJson})`,
  ),
  check("performance_organization_review_items_evidence_json_check", sql`json_valid(${table.evidenceJson})`),
  check("performance_organization_review_items_reviewer_score_check", sql`${table.reviewerScore}>=0`),
  check("performance_organization_review_items_version_check", sql`${table.version}>0`),
  check(
    "performance_organization_review_items_check",
    sql`(${table.sourceProgressVersion} IS NULL AND ${table.sourceProgressSourceVersion} IS NULL)
      OR (${table.sourceProgressVersion} IS NOT NULL AND ${table.sourceProgressSourceVersion} IS NOT NULL)`,
  ),
  index("performance_organization_review_items_goal").on(
    table.accountGroupId,
    table.sourceGoalId,
    table.sourceGoalVersion,
  ),
]);

export const performanceOrganizationReviewRevisions = sqliteTable("performance_organization_review_revisions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  reviewId: text("review_id").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  action: text("action").notNull(),
  reason: text("reason").notNull().default(""),
  beforeVersion: integer("before_version").notNull(),
  afterVersion: integer("after_version").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  requestId: text("request_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceOrganizationReviews.accountGroupId, performanceOrganizationReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.actorUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.reviewId, table.afterVersion),
  check(
    "performance_organization_review_revisions_action_check",
    sql`${table.action} IN ('configure','activate','reassign','submit','calibrate','correct','archive')`,
  ),
  check("performance_organization_review_revisions_before_version_check", sql`${table.beforeVersion}>=0`),
  check("performance_organization_review_revisions_after_version_check", sql`${table.afterVersion}>0`),
  check("performance_organization_review_revisions_snapshot_json_check", sql`json_valid(${table.snapshotJson})`),
  check("performance_organization_review_revisions_check", sql`${table.afterVersion}=${table.beforeVersion}+1`),
  check(
    "performance_organization_review_revisions_check_2",
    sql`${table.action} NOT IN ('reassign','calibrate','correct') OR length(trim(${table.reason}))>0`,
  ),
  index("performance_organization_review_revisions_review").on(
    table.accountGroupId,
    table.reviewId,
    sql`${table.afterVersion} DESC`,
  ),
]);

export const performanceOrganizationReviews = sqliteTable("performance_organization_reviews", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  cycleId: text("cycle_id").notNull(),
  cycleVersion: integer("cycle_version").notNull(),
  ruleId: text("rule_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectKey: text("subject_key").notNull(),
  centerId: text("center_id").notNull(),
  departmentId: text("department_id"),
  assignedReviewerUserId: text("assigned_reviewer_user_id").notNull(),
  assignedReviewerMembershipVersion: integer("assigned_reviewer_membership_version").notNull(),
  organizationSnapshotJson: text("organization_snapshot_json").notNull(),
  reviewerSnapshotJson: text("reviewer_snapshot_json").notNull(),
  ruleSnapshotJson: text("rule_snapshot_json").notNull(),
  goalsSnapshotJson: text("goals_snapshot_json").notNull(),
  state: text("state").notNull(),
  reviewSubmittedAt: text("review_submitted_at"),
  reviewLate: integer("review_late").notNull().default(0),
  calibratedAt: text("calibrated_at"),
  calibrationLate: integer("calibration_late").notNull().default(0),
  finalGradeCode: text("final_grade_code"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.cycleId],
    foreignColumns: [performanceOrganizationCycles.accountGroupId, performanceOrganizationCycles.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.ruleId, table.ruleVersion],
    foreignColumns: [performanceRules.accountGroupId, performanceRules.id, performanceRules.version],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.centerId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.departmentId],
    foreignColumns: [forgeOrganizationOptions.accountGroupId, forgeOrganizationOptions.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.assignedReviewerUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.cycleId, table.subjectKey),
  unique().on(table.accountGroupId, table.id, table.version),
  check("performance_organization_reviews_cycle_version_check", sql`${table.cycleVersion}>0`),
  check("performance_organization_reviews_rule_version_check", sql`${table.ruleVersion}>0`),
  check("performance_organization_reviews_subject_type_check", sql`${table.subjectType} IN ('center','department')`),
  check(
    "performance_organization_reviews_assigned_reviewer_membership_version_check",
    sql`${table.assignedReviewerMembershipVersion}>0`,
  ),
  check(
    "performance_organization_reviews_organization_snapshot_json_check",
    sql`json_valid(${table.organizationSnapshotJson})`,
  ),
  check(
    "performance_organization_reviews_reviewer_snapshot_json_check",
    sql`json_valid(${table.reviewerSnapshotJson})`,
  ),
  check("performance_organization_reviews_rule_snapshot_json_check", sql`json_valid(${table.ruleSnapshotJson})`),
  check("performance_organization_reviews_goals_snapshot_json_check", sql`json_valid(${table.goalsSnapshotJson})`),
  check(
    "performance_organization_reviews_state_check",
    sql`${table.state} IN ('draft','review_pending','calibrating','completed','archived')`,
  ),
  check("performance_organization_reviews_review_late_check", sql`${table.reviewLate} IN (0,1)`),
  check("performance_organization_reviews_calibration_late_check", sql`${table.calibrationLate} IN (0,1)`),
  check("performance_organization_reviews_version_check", sql`${table.version}>0`),
  check(
    "performance_organization_reviews_check",
    sql`(${table.subjectType}='center' AND ${table.departmentId} IS NULL AND ${table.subjectKey}='center:'||${table.centerId})
      OR (${table.subjectType}='department' AND ${table.departmentId} IS NOT NULL AND ${table.subjectKey}='department:'||${table.departmentId})`,
  ),
  check(
    "performance_organization_reviews_check_2",
    sql`(${table.state} IN ('draft','review_pending') AND ${table.finalGradeCode} IS NULL) OR ${table.state}='calibrating' OR (${table.state} IN ('completed','archived') AND ${table.finalGradeCode} IS NOT NULL)`,
  ),
  index("performance_organization_reviews_cycle").on(
    table.accountGroupId,
    table.cycleId,
    table.state,
    table.subjectType,
    table.centerId,
    table.departmentId,
  ),
  index("performance_organization_reviews_reviewer").on(
    table.accountGroupId,
    table.assignedReviewerUserId,
    table.state,
  ),
]);

export const performanceProgress = sqliteTable("performance_progress", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  goalId: text("goal_id").notNull(),
  sourceVersion: integer("source_version").notNull(),
  progress: real("progress"),
  weightTotal: real("weight_total").notNull(),
  weightValid: integer("weight_valid").notNull(),
  missing: integer("missing").notNull(),
  sourceEpoch: text("source_epoch").notNull(),
  calculatedAt: text("calculated_at").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.goalId] }),
  foreignKey({
    columns: [table.accountGroupId, table.goalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  check("performance_progress_source_version_check", sql`${table.sourceVersion}>=0`),
  check("performance_progress_progress_check", sql`${table.progress}>=0 AND ${table.progress}<=100`),
  check("performance_progress_weight_total_check", sql`${table.weightTotal}>=0`),
  check("performance_progress_weight_valid_check", sql`${table.weightValid} IN (0,1)`),
  check("performance_progress_missing_check", sql`${table.missing} IN (0,1)`),
  check("performance_progress_version_check", sql`${table.version}>0`),
  index("performance_progress_calculated").on(table.accountGroupId, sql`${table.calculatedAt} DESC`),
]);

export const performanceResults = sqliteTable("performance_results", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  reviewId: text("review_id").notNull(),
  cycleId: text("cycle_id").notNull(),
  employeeId: text("employee_id").notNull(),
  reviewVersion: integer("review_version").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  gradeCode: text("grade_code").notNull(),
  resultSnapshotJson: text("result_snapshot_json").notNull(),
  state: text("state").notNull(),
  supersedesResultId: text("supersedes_result_id"),
  correctionReason: text("correction_reason").notNull().default(""),
  publishedBy: text("published_by").notNull(),
  publishedAt: text("published_at").notNull(),
  acknowledgedBy: text("acknowledged_by"),
  acknowledgedAt: text("acknowledged_at"),
  closedAt: text("closed_at"),
  archivedAt: text("archived_at"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceReviews.accountGroupId, performanceReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.cycleId],
    foreignColumns: [performanceCycles.accountGroupId, performanceCycles.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.publishedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.acknowledgedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.supersedesResultId],
    foreignColumns: [table.accountGroupId, table.id],
  }),
  unique().on(table.accountGroupId, table.reviewId, table.reviewVersion),
  check("performance_results_review_version_check", sql`${table.reviewVersion}>0`),
  check("performance_results_rule_version_check", sql`${table.ruleVersion}>0`),
  check("performance_results_result_snapshot_json_check", sql`json_valid(${table.resultSnapshotJson})`),
  check(
    "performance_results_state_check",
    sql`${table.state} IN ('published','acknowledged','closed','archived','superseded')`,
  ),
  check("performance_results_version_check", sql`${table.version}>0`),
  check(
    "performance_results_check",
    sql`${table.supersedesResultId} IS NULL OR ${table.supersedesResultId}<>${table.id}`,
  ),
  check(
    "performance_results_check_2",
    sql`(${table.supersedesResultId} IS NULL AND ${table.correctionReason}='') OR (${table.supersedesResultId} IS NOT NULL AND length(trim(${table.correctionReason}))>0)`,
  ),
  check(
    "performance_results_check_3",
    sql`(${table.state}='published' AND ${table.acknowledgedAt} IS NULL) OR ${table.state}<>'published'`,
  ),
  check(
    "performance_results_check_4",
    sql`(${table.acknowledgedAt} IS NULL AND ${table.acknowledgedBy} IS NULL) OR (${table.acknowledgedAt} IS NOT NULL AND ${table.acknowledgedBy} IS NOT NULL)`,
  ),
  index("performance_results_employee").on(
    table.accountGroupId,
    table.employeeId,
    table.state,
    sql`${table.publishedAt} DESC`,
  ),
]);

export const performanceReviewItems = sqliteTable("performance_review_items", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  reviewId: text("review_id").notNull(),
  id: text("id").notNull(),
  kind: text("kind").notNull(),
  sourceGoalId: text("source_goal_id"),
  sourceGoalVersion: integer("source_goal_version"),
  weight: real("weight").notNull(),
  selfScore: real("self_score"),
  managerScore: real("manager_score"),
  evidenceJson: text("evidence_json").notNull(),
  selfComment: text("self_comment").notNull(),
  managerComment: text("manager_comment").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.reviewId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceReviews.accountGroupId, performanceReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.sourceGoalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  check("performance_review_items_kind_check", sql`${table.kind} IN ('KPI','OKR','behavior')`),
  check("performance_review_items_weight_check", sql`${table.weight}>=0 AND ${table.weight}<=100`),
  check("performance_review_items_self_score_check", sql`${table.selfScore}>=0`),
  check("performance_review_items_manager_score_check", sql`${table.managerScore}>=0`),
  check("performance_review_items_evidence_json_check", sql`json_valid(${table.evidenceJson})`),
  check("performance_review_items_version_check", sql`${table.version}>0`),
  check(
    "performance_review_items_check",
    sql`(${table.sourceGoalId} IS NULL AND ${table.sourceGoalVersion} IS NULL) OR (${table.sourceGoalId} IS NOT NULL AND ${table.sourceGoalVersion}>0)`,
  ),
]);

export const performanceReviewRevisions = sqliteTable("performance_review_revisions", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  reviewId: text("review_id").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  action: text("action").notNull(),
  beforeVersion: integer("before_version").notNull(),
  afterVersion: integer("after_version").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  requestId: text("request_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.reviewId],
    foreignColumns: [performanceReviews.accountGroupId, performanceReviews.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.actorUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.reviewId, table.afterVersion),
  check("performance_review_revisions_before_version_check", sql`${table.beforeVersion}>=0`),
  check("performance_review_revisions_after_version_check", sql`${table.afterVersion}>0`),
  check("performance_review_revisions_snapshot_json_check", sql`json_valid(${table.snapshotJson})`),
  check("performance_review_revisions_check", sql`${table.afterVersion}=${table.beforeVersion}+1`),
]);

export const performanceReviews = sqliteTable("performance_reviews", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  cycleId: text("cycle_id").notNull(),
  cycleVersion: integer("cycle_version").notNull(),
  subjectKey: text("subject_key").notNull(),
  employeeId: text("employee_id").notNull(),
  subjectUserId: text("subject_user_id").notNull(),
  assignedManagerUserId: text("assigned_manager_user_id").notNull(),
  employeeSnapshotJson: text("employee_snapshot_json").notNull(),
  organizationSnapshotJson: text("organization_snapshot_json").notNull(),
  managerSnapshotJson: text("manager_snapshot_json").notNull(),
  ruleSnapshotJson: text("rule_snapshot_json").notNull(),
  goalsSnapshotJson: text("goals_snapshot_json").notNull(),
  state: text("state").notNull(),
  selfSubmittedAt: text("self_submitted_at"),
  selfLate: integer("self_late").notNull().default(0),
  managerSubmittedAt: text("manager_submitted_at"),
  managerLate: integer("manager_late").notNull().default(0),
  calibratedAt: text("calibrated_at"),
  calibrationLate: integer("calibration_late").notNull().default(0),
  finalGradeCode: text("final_grade_code"),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.cycleId],
    foreignColumns: [performanceCycles.accountGroupId, performanceCycles.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.subjectUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.assignedManagerUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.cycleId, table.subjectKey),
  check("performance_reviews_cycle_version_check", sql`${table.cycleVersion}>0`),
  check("performance_reviews_employee_snapshot_json_check", sql`json_valid(${table.employeeSnapshotJson})`),
  check("performance_reviews_organization_snapshot_json_check", sql`json_valid(${table.organizationSnapshotJson})`),
  check("performance_reviews_manager_snapshot_json_check", sql`json_valid(${table.managerSnapshotJson})`),
  check("performance_reviews_rule_snapshot_json_check", sql`json_valid(${table.ruleSnapshotJson})`),
  check("performance_reviews_goals_snapshot_json_check", sql`json_valid(${table.goalsSnapshotJson})`),
  check(
    "performance_reviews_state_check",
    sql`${table.state} IN ('self_pending','manager_pending','calibrating','completed','archived')`,
  ),
  check("performance_reviews_self_late_check", sql`${table.selfLate} IN (0,1)`),
  check("performance_reviews_manager_late_check", sql`${table.managerLate} IN (0,1)`),
  check("performance_reviews_calibration_late_check", sql`${table.calibrationLate} IN (0,1)`),
  check("performance_reviews_version_check", sql`${table.version}>0`),
  check("performance_reviews_check", sql`${table.subjectUserId}<>${table.assignedManagerUserId}`),
  index("performance_reviews_actor").on(
    table.accountGroupId,
    table.subjectUserId,
    table.assignedManagerUserId,
    table.state,
    table.cycleId,
  ),
]);

export const performanceRules = sqliteTable("performance_rules", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  ruleKey: text("rule_key").notNull(),
  name: text("name").notNull(),
  lifecycle: text("lifecycle").notNull(),
  version: integer("version").notNull(),
  gradesJson: text("grades_json").notNull(),
  weightsJson: text("weights_json").notNull(),
  anchorsJson: text("anchors_json").notNull(),
  scheduleJson: text("schedule_json").notNull(),
  anonymousMinimum: integer("anonymous_minimum").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.ruleKey, table.version),
  unique().on(table.accountGroupId, table.id, table.version),
  check("performance_rules_lifecycle_check", sql`${table.lifecycle} IN ('draft','published','archived')`),
  check("performance_rules_version_check", sql`${table.version}>0`),
  check("performance_rules_grades_json_check", sql`json_valid(${table.gradesJson})`),
  check("performance_rules_weights_json_check", sql`json_valid(${table.weightsJson})`),
  check("performance_rules_anchors_json_check", sql`json_valid(${table.anchorsJson})`),
  check("performance_rules_schedule_json_check", sql`json_valid(${table.scheduleJson})`),
  check(
    "performance_rules_anonymous_minimum_check",
    sql`${table.anonymousMinimum}>=0 AND ${table.anonymousMinimum}<=100`,
  ),
  index("performance_rules_key").on(
    table.accountGroupId,
    table.ruleKey,
    table.lifecycle,
    sql`${table.version} DESC`,
  ),
]);

export const performanceSurveyResponses = sqliteTable("performance_survey_responses", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  surveyId: text("survey_id").notNull(),
  participantUserId: text("participant_user_id").notNull(),
  surveyVersion: integer("survey_version").notNull(),
  answersJson: text("answers_json").notNull(),
  submittedAt: text("submitted_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.surveyId],
    foreignColumns: [performanceSurveys.accountGroupId, performanceSurveys.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.participantUserId],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  unique().on(table.accountGroupId, table.surveyId, table.participantUserId),
  check("performance_survey_responses_survey_version_check", sql`${table.surveyVersion}>0`),
  check("performance_survey_responses_answers_json_check", sql`json_valid(${table.answersJson})`),
]);

export const performanceSurveys = sqliteTable("performance_surveys", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull(),
  title: text("title").notNull(),
  subjectType: text("subject_type").notNull(),
  centerId: text("center_id"),
  departmentId: text("department_id"),
  employeeId: text("employee_id"),
  questionsJson: text("questions_json").notNull(),
  participantSnapshotJson: text("participant_snapshot_json").notNull(),
  minimumResponses: integer("minimum_responses").notNull(),
  opensAt: text("opens_at").notNull(),
  closesAt: text("closes_at").notNull(),
  state: text("state").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.employeeId],
    foreignColumns: [employeeRecords.accountGroupId, employeeRecords.id],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.createdBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  foreignKey({
    columns: [table.accountGroupId, table.updatedBy],
    foreignColumns: [accountGroupMemberships.accountGroupId, accountGroupMemberships.userId],
  }),
  check("performance_surveys_subject_type_check", sql`${table.subjectType} IN ('company','org','employee')`),
  check("performance_surveys_questions_json_check", sql`json_valid(${table.questionsJson})`),
  check("performance_surveys_participant_snapshot_json_check", sql`json_valid(${table.participantSnapshotJson})`),
  check("performance_surveys_minimum_responses_check", sql`${table.minimumResponses}>=3`),
  check("performance_surveys_state_check", sql`${table.state} IN ('draft','open','closed','archived')`),
  check("performance_surveys_version_check", sql`${table.version}>0`),
  check(
    "performance_surveys_check",
    sql`(${table.subjectType}='company' AND ${table.centerId} IS NULL AND ${table.departmentId} IS NULL AND ${table.employeeId} IS NULL)
      OR (${table.subjectType}='org' AND ${table.centerId} IS NOT NULL AND ${table.employeeId} IS NULL)
      OR (${table.subjectType}='employee' AND ${table.employeeId} IS NOT NULL)`,
  ),
]);

export const performanceUpdates = sqliteTable("performance_updates", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  goalId: text("goal_id").notNull(),
  goalVersion: integer("goal_version").notNull(),
  sourceVersion: integer("source_version").notNull(),
  valuesJson: text("values_json").notNull(),
  progressSnapshot: real("progress_snapshot"),
  progressText: text("progress_text").notNull(),
  nextText: text("next_text").notNull(),
  blockerText: text("blocker_text").notNull(),
  version: integer("version").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.goalId],
    foreignColumns: [performanceGoals.accountGroupId, performanceGoals.id],
  }),
  unique().on(table.accountGroupId, table.goalId, table.sourceVersion),
  check("performance_updates_source_version_check", sql`${table.sourceVersion}>0`),
  check("performance_updates_values_json_check", sql`json_valid(${table.valuesJson})`),
  check(
    "performance_updates_progress_snapshot_check",
    sql`${table.progressSnapshot}>=0 AND ${table.progressSnapshot}<=100`,
  ),
  check("performance_updates_version_check", sql`${table.version}>0`),
  index("performance_updates_goal_timeline").on(
    table.accountGroupId,
    table.goalId,
    sql`${table.sourceVersion} DESC`,
  ),
]);

// 薪酬与职级

export const compensationAnalysisRunsV2 = sqliteTable("compensation_analysis_runs_v2", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  analysisType: text("analysis_type").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull().default("completed"),
  primaryFileIds: text("primary_file_ids").notNull().default("[]"),
  correctionFileIds: text("correction_file_ids").notNull().default("[]"),
  inputSummary: text("input_summary").notNull().default("{}"),
  resultPayload: text("result_payload").notNull().default("{}"),
  skillReceipt: text("skill_receipt").notNull().default("{}"),
  employeeId: text("employee_id").notNull().default(""),
  centerId: text("center_id").notNull().default(""),
  centerName: text("center_name").notNull().default(""),
  departmentId: text("department_id").notNull().default(""),
  departmentName: text("department_name").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("compensation_analysis_runs_v2_owner_idx").on(table.createdBy, table.analysisType, table.createdAt),
  index("compensation_analysis_runs_v2_employee_idx").on(table.employeeId, table.createdAt),
  index("compensation_analysis_runs_v2_org_idx").on(
    table.analysisType,
    table.centerId,
    table.departmentId,
    table.createdAt,
  ),
]);

export const compensationIntelligenceFiles = sqliteTable("compensation_intelligence_files", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  objectKey: text("object_key").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  ownerUsername: text("owner_username").notNull(),
  entityType: text("entity_type").notNull().default(""),
  entityId: text("entity_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("compensation_intelligence_files_owner_idx").on(table.ownerUsername, table.kind, table.createdAt),
  index("compensation_intelligence_files_entity_idx").on(table.entityType, table.entityId, table.createdAt),
]);

export const compensationModels = sqliteTable("compensation_models", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  projectId: text("project_id").notNull().default(""),
  name: text("name").notNull(),
  scope: text("scope").notNull(),
  valueBase: text("value_base").notNull(),
  parameters: text("parameters").notNull(),
  version: integer("version").notNull().default(1),
  effectiveFrom: text("effective_from").notNull().default(""),
  status: text("status").notNull().default("draft"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("compensation_models_user_idx").on(table.username, table.updatedAt),
  index("compensation_models_project_idx").on(table.projectId, table.updatedAt),
]);

export const compensationPayrollDrafts = sqliteTable("compensation_payroll_drafts", {
  accountGroupId: text("account_group_id").notNull().references(()=>accountGroups.id),
  id: text("id").notNull(),
  familyId: text("family_id").notNull(),
  parentId: text("parent_id").notNull().default(""),
  requestKey: text("request_key").notNull(),
  requestHash: text("request_hash").notNull(),
  title: text("title").notNull(),
  month: text("month").notNull(),
  paymentMonth: text("payment_month").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  changesJson: text("changes_json").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [
  primaryKey({ columns: [t.accountGroupId, t.id] }),
  uniqueIndex("compensation_payroll_request").on(t.accountGroupId, t.createdBy, t.requestKey),
  uniqueIndex("compensation_payroll_one_successor").on(t.accountGroupId, t.parentId)
    .where(sql`${t.parentId}<>''`),
  check("compensation_payroll_snapshot", sql`json_valid(${t.snapshotJson})`),
  check("compensation_payroll_changes", sql`json_valid(${t.changesJson})`),
]);

export const compensationPayrollSources = sqliteTable("compensation_payroll_sources", {
  accountGroupId: text("account_group_id").notNull().references(()=>accountGroups.id),
  id: text("id").notNull(),
  month: text("month").notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [
  primaryKey({ columns: [t.accountGroupId, t.id] }),
  check("compensation_payroll_source_snapshot", sql`json_valid(${t.snapshotJson})`),
]);

export const compensationRuns = sqliteTable("compensation_runs", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  modelId: text("model_id").notNull(),
  username: text("username").notNull(),
  inputSnapshot: text("input_snapshot").notNull(),
  resultSnapshot: text("result_snapshot").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("compensation_runs_model_idx").on(table.modelId, table.createdAt),
]);

export const jobGradeFrameworks = sqliteTable("job_grade_frameworks", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sourceFileIds: text("source_file_ids").notNull().default("[]"),
  bandsPayload: text("bands_payload").notNull().default("[]"),
  modelPayload: text("model_payload").notNull().default("{}"),
  status: text("status").notNull().default("draft"),
  version: integer("version").notNull().default(1),
  sequenceType: text("sequence_type").notNull().default("professional"),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("job_grade_frameworks_status_idx").on(table.status, table.updatedAt),
  index("job_grade_frameworks_sequence_status_idx").on(
    table.sequenceType,
    table.status,
    table.version,
    table.updatedAt,
  ),
  check("job_grade_frameworks_sequence_type_check", sql`${table.sequenceType} IN ('professional','management')`),
]);

// 周报

export const weeklyReportDeliveries = sqliteTable("weekly_report_deliveries", {
  accountGroupId: text("account_group_id").notNull(),
  reportId: text("report_id").notNull(),
  kind: text("kind").notNull(),
  uuid: text("uuid").notNull().default(sql`(lower(hex(randomblob(16))))`),
  status: text("status").notNull().default("pending"),
  availableAt: integer("available_at").notNull().default(0),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: integer("lease_until").notNull().default(0),
  firstSendAt: integer("first_send_at"),
  attempts: integer("attempts").notNull().default(0),
  destination: text("destination").notNull().default(""),
  messageId: text("message_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.reportId, table.kind] }),
  foreignKey({
    columns: [table.accountGroupId, table.reportId],
    foreignColumns: [weeklyReports.accountGroupId, weeklyReports.id],
  }),
  unique().on(table.uuid),
  check("weekly_report_deliveries_kind_check", sql`${table.kind} IN ('invite','submission','feedback')`),
  check(
    "weekly_report_deliveries_status_check",
    sql`${table.status} IN ('pending','sending','sent','failed','uncertain','expired')`,
  ),
  index("weekly_report_deliveries_ready").on(
    table.accountGroupId,
    table.status,
    table.availableAt,
    table.leaseUntil,
  ),
]);

export const weeklyReportPlans = sqliteTable("weekly_report_plans", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  ownerId: text("owner_id").notNull(),
  startDay: integer("start_day").notNull(),
  startTime: text("start_time").notNull(),
  endDay: integer("end_day").notNull(),
  endTime: text("end_time").notNull(),
  recipientsJson: text("recipients_json").notNull(),
  enabled: integer("enabled").notNull(),
  version: integer("version").notNull().default(1),
  nextRunAt: integer("next_run_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.ownerId] }),
  check("weekly_report_plans_start_day_check", sql`${table.startDay} BETWEEN 1 AND 7`),
  check("weekly_report_plans_end_day_check", sql`${table.endDay} BETWEEN 1 AND 7`),
  check(
    "weekly_report_plans_recipients_json_check",
    sql`json_valid(${table.recipientsJson}) AND json_type(${table.recipientsJson})='array'`,
  ),
  check("weekly_report_plans_enabled_check", sql`${table.enabled} IN (0,1)`),
  index("weekly_report_plans_due").on(table.accountGroupId, table.nextRunAt).where(sql`${table.enabled}=1`),
]);

export const weeklyReports = sqliteTable("weekly_reports", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").notNull().default(sql`(lower(hex(randomblob(16))))`),
  ownerId: text("owner_id").notNull(),
  authorId: text("author_id").notNull(),
  ownerName: text("owner_name").notNull(),
  authorName: text("author_name").notNull(),
  week: text("week").notNull(),
  opensAt: integer("opens_at").notNull(),
  dueAt: integer("due_at").notNull(),
  status: text("status").notNull().default("open"),
  answersJson: text("answers_json").notNull().default("{}"),
  feedback: text("feedback").notNull().default(""),
  version: integer("version").notNull().default(1),
  submittedAt: integer("submitted_at"),
  reviewedAt: integer("reviewed_at"),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  foreignKey({
    columns: [table.accountGroupId, table.ownerId],
    foreignColumns: [weeklyReportPlans.accountGroupId, weeklyReportPlans.ownerId],
  }),
  unique().on(table.accountGroupId, table.ownerId, table.authorId, table.week),
  check("weekly_reports_due_at_check", sql`${table.dueAt}>${table.opensAt}`),
  check("weekly_reports_status_check", sql`${table.status} IN ('open','submitted','reviewed')`),
  check(
    "weekly_reports_answers_json_check",
    sql`json_valid(${table.answersJson}) AND json_type(${table.answersJson})='object'`,
  ),
  index("weekly_reports_inbox").on(table.accountGroupId, table.ownerId, table.week, table.status),
]);

// 文件存储补偿

export const fileStorageCompensations = sqliteTable("file_storage_compensations", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  objectKey: text("object_key").notNull(),
  domain: text("domain").notNull(),
  recordId: text("record_id").notNull().default(""),
  reasonCode: text("reason_code").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  lastErrorCode: text("last_error_code").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  resolvedAt: text("resolved_at").notNull().default(""),
}, (table) => [
  index("file_storage_compensations_pending_idx").on(table.status, table.availableAt, table.updatedAt),
]);
