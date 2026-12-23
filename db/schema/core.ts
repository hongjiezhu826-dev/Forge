import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";

// 账号、凭据与账号组

export const accountGroupAuditEvents = sqliteTable("account_group_audit_events", {
  id: text("id").primaryKey(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  actorUserId: text("actor_user_id").notNull(),
  actorUsername: text("actor_username").notNull(),
  actorPlatformRole: text("actor_platform_role").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull().default(""),
  beforeSnapshot: text("before_snapshot").notNull().default("{}"),
  afterSnapshot: text("after_snapshot").notNull().default("{}"),
  correlationId: text("correlation_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("account_group_audit_events_group_idx").on(table.accountGroupId, table.createdAt, table.id),
]);

export const accountGroupDataRevisions = sqliteTable("account_group_data_revisions", {
  targetGroupId: text("target_group_id").primaryKey(),
  revision: integer("revision").notNull().default(0),
}, (table) => [
  check("account_group_data_revisions_revision_check", sql`${table.revision} >= 0`),
]);

export const accountGroupDeletionAccounts = sqliteTable("account_group_deletion_accounts", {
  jobId: text("job_id").notNull().references(() => accountGroupDeletionJobs.id),
  userId: text("user_id").notNull(),
  username: text("username").notNull(),
  avatarKey: text("avatar_key").notNull().default(""),
  status: text("status").notNull().default("pending"),
}, (table) => [
  primaryKey({ columns: [table.jobId, table.userId] }),
  check("account_group_deletion_accounts_status_check", sql`${table.status} IN ('pending','deleted')`),
]);

export const accountGroupDeletionJobs = sqliteTable("account_group_deletion_jobs", {
  id: text("id").primaryKey(),
  targetGroupId: text("target_group_id").notNull(),
  groupCode: text("group_code").notNull(),
  groupName: text("group_name").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  actorTokenVersion: integer("actor_token_version").notNull(),
  status: text("status").notNull(),
  stage: text("stage").notNull(),
  version: integer("version").notNull().default(1),
  leaseToken: text("lease_token").notNull().default(""),
  leaseUntil: text("lease_until").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: text("next_attempt_at").notNull().default(""),
  countsJson: text("counts_json").notNull().default("{}"),
  processedObjects: integer("processed_objects").notNull().default(0),
  processedRows: integer("processed_rows").notNull().default(0),
  errorCode: text("error_code").notNull().default(""),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  completedAt: text("completed_at").notNull().default(""),
}, (table) => [
  unique().on(table.targetGroupId),
  unique().on(table.groupCode),
  unique().on(table.idempotencyKey),
  check("account_group_deletion_jobs_actor_token_version_check", sql`${table.actorTokenVersion} >= 0`),
  check(
    "account_group_deletion_jobs_status_check",
    sql`${table.status} IN ('pending','running','blocked','completed')`,
  ),
  check(
    "account_group_deletion_jobs_stage_check",
    sql`${table.stage} IN ('freeze','drain','inventory','objects','rows','identities','verify')`,
  ),
  check("account_group_deletion_jobs_version_check", sql`${table.version} > 0`),
  check("account_group_deletion_jobs_attempts_check", sql`${table.attempts} >= 0`),
  check("account_group_deletion_jobs_counts_json_check", sql`json_valid(${table.countsJson})`),
  check("account_group_deletion_jobs_processed_objects_check", sql`${table.processedObjects} >= 0`),
  check("account_group_deletion_jobs_processed_rows_check", sql`${table.processedRows} >= 0`),
  index("account_group_deletion_jobs_queue").on(table.status, table.nextAttemptAt, table.leaseUntil),
]);

export const accountGroupDeletionObjects = sqliteTable("account_group_deletion_objects", {
  jobId: text("job_id").notNull().references(() => accountGroupDeletionJobs.id),
  objectKey: text("object_key").notNull(),
  source: text("source").notNull(),
  bytes: integer("bytes").notNull(),
  uploadId: text("upload_id").notNull().default(""),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  errorCode: text("error_code").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
  referenceLocked: integer("reference_locked").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.jobId, table.objectKey, table.uploadId] }),
  check("account_group_deletion_objects_bytes_check", sql`${table.bytes} >= 0`),
  check(
    "account_group_deletion_objects_status_check",
    sql`${table.status} IN ('pending','deleted','verified','blocked')`,
  ),
  check("account_group_deletion_objects_attempts_check", sql`${table.attempts} >= 0`),
  check("account_group_deletion_objects_reference_locked_check", sql`${table.referenceLocked} IN(0,1)`),
]);

export const accountGroupDeletionPreviews = sqliteTable("account_group_deletion_previews", {
  tokenHash: text("token_hash").primaryKey(),
  targetGroupId: text("target_group_id").notNull(),
  groupVersion: integer("group_version").notNull(),
  dataRevision: integer("data_revision").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  actorTokenVersion: integer("actor_token_version").notNull(),
  inventoryDigest: text("inventory_digest").notNull(),
  countsJson: text("counts_json").notNull(),
  expiresAt: text("expires_at").notNull(),
  consumedJobId: text("consumed_job_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  inventoryJson: text("inventory_json").notNull().default("{}"),
}, (table) => [
  check("account_group_deletion_previews_group_version_check", sql`${table.groupVersion} > 0`),
  check("account_group_deletion_previews_data_revision_check", sql`${table.dataRevision} >= 0`),
  check("account_group_deletion_previews_actor_token_version_check", sql`${table.actorTokenVersion} >= 0`),
  check("account_group_deletion_previews_counts_json_check", sql`json_valid(${table.countsJson})`),
  check("account_group_deletion_previews_inventory_json_check", sql`json_valid(${table.inventoryJson})`),
  index("account_group_deletion_previews_expiry").on(table.expiresAt),
]);

export const accountGroupDeletionRuntime = sqliteTable("account_group_deletion_runtime", {
  id: text("id").primaryKey(),
  epoch: integer("epoch").notNull(),
  runtimeId: text("runtime_id").notNull(),
  state: text("state").notNull(),
  deploymentSha: text("deployment_sha").notNull(),
  dataRootFingerprint: text("data_root_fingerprint").notNull(),
  quiescenceGeneration: integer("quiescence_generation").notNull().default(0),
  proofDigest: text("proof_digest").notNull().default(""),
  version: integer("version").notNull().default(1),
}, (table) => [
  check("account_group_deletion_runtime_id_check", sql`${table.id}='local'`),
  check("account_group_deletion_runtime_epoch_check", sql`${table.epoch}>0`),
  check("account_group_deletion_runtime_runtime_id_check", sql`length(${table.runtimeId})>0`),
  check(
    "account_group_deletion_runtime_state_check",
    sql`${table.state} IN('running','quiescing','offline','recovery')`,
  ),
  check("account_group_deletion_runtime_quiescence_generation_check", sql`${table.quiescenceGeneration}>=0`),
  check("account_group_deletion_runtime_version_check", sql`${table.version}>0`),
]);

export const accountGroupDeletionScanObjects = sqliteTable("account_group_deletion_scan_objects", {
  jobId: text("job_id").notNull(),
  purpose: text("purpose").notNull(),
  generation: integer("generation").notNull(),
  objectKey: text("object_key").notNull(),
  source: text("source").notNull(),
  bytes: integer("bytes").notNull().default(0),
  etag: text("etag").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.jobId, table.purpose, table.generation, table.objectKey] }),
  foreignKey({
    columns: [table.jobId, table.purpose],
    foreignColumns: [accountGroupDeletionScans.jobId, accountGroupDeletionScans.purpose],
  }),
  check("account_group_deletion_scan_objects_generation_check", sql`${table.generation}>=1`),
  check("account_group_deletion_scan_objects_bytes_check", sql`${table.bytes}>=0`),
]);

export const accountGroupDeletionScans = sqliteTable("account_group_deletion_scans", {
  jobId: text("job_id").notNull().references(() => accountGroupDeletionJobs.id),
  purpose: text("purpose").notNull(),
  generation: integer("generation").notNull(),
  version: integer("version").notNull(),
  cursorJson: text("cursor_json").notNull(),
  status: text("status").notNull(),
  schemaSnapshot: text("schema_snapshot").notNull(),
  referenceSnapshot: text("reference_snapshot").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.jobId, table.purpose] }),
  check("account_group_deletion_scans_purpose_check", sql`${table.purpose} IN ('inventory','verify')`),
  check("account_group_deletion_scans_generation_check", sql`${table.generation}>=1`),
  check("account_group_deletion_scans_version_check", sql`${table.version}>=1`),
  check("account_group_deletion_scans_cursor_json_check", sql`json_valid(${table.cursorJson})`),
  check("account_group_deletion_scans_status_check", sql`${table.status} IN ('scanning','complete')`),
]);

export const accountGroupDeletionStorageAttempts = sqliteTable("account_group_deletion_storage_attempts", {
  id: text("id").primaryKey(),
  jobId: text("job_id").notNull().references(() => accountGroupDeletionJobs.id),
  objectKey: text("object_key").notNull(),
  uploadId: text("upload_id").notNull().default(""),
  operation: text("operation").notNull(),
  runtimeId: text("runtime_id").notNull(),
  runtimeEpoch: integer("runtime_epoch").notNull(),
  claimVersion: integer("claim_version").notNull(),
  claimToken: text("claim_token").notNull(),
  state: text("state").notNull().default("issued"),
  issuedAt: text("issued_at").notNull(),
  settledAt: text("settled_at").notNull().default(""),
  outcome: text("outcome").notNull().default("unknown"),
  version: integer("version").notNull().default(1),
  errorCode: text("error_code").notNull().default(""),
}, (table) => [
  check("account_group_deletion_storage_attempts_object_key_check", sql`length(${table.objectKey})>0`),
  check("account_group_deletion_storage_attempts_operation_check", sql`${table.operation} IN('delete','abort')`),
  check("account_group_deletion_storage_attempts_runtime_id_check", sql`length(${table.runtimeId})>0`),
  check("account_group_deletion_storage_attempts_runtime_epoch_check", sql`${table.runtimeEpoch}>0`),
  check("account_group_deletion_storage_attempts_claim_version_check", sql`${table.claimVersion}>0`),
  check("account_group_deletion_storage_attempts_claim_token_check", sql`length(${table.claimToken})>0`),
  check(
    "account_group_deletion_storage_attempts_state_check",
    sql`${table.state} IN('issued','uncertain','settled','recovered')`,
  ),
  check(
    "account_group_deletion_storage_attempts_outcome_check",
    sql`${table.outcome} IN('unknown','success','not_found','failure')`,
  ),
  check("account_group_deletion_storage_attempts_version_check", sql`${table.version}>0`),
  check(
    "account_group_deletion_storage_attempts_check",
    sql`(${table.operation}='delete' AND ${table.uploadId}='') OR (${table.operation}='abort' AND ${table.uploadId}<>'')`,
  ),
  index("deletion_storage_attempt_job_state").on(table.jobId, table.state),
  uniqueIndex("deletion_storage_attempt_unresolved").on(
    table.jobId,
    table.objectKey,
    table.uploadId,
    table.operation,
  ).where(sql`${table.state} IN('issued','uncertain')`),
]);

export const accountGroupFileIo = sqliteTable("account_group_file_io", {
  id: text("id").primaryKey(),
  targetGroupId: text("target_group_id").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  objectKey: text("object_key").notNull(),
  operation: text("operation").notNull(),
  uploadId: text("upload_id").notNull().default(""),
  state: text("state").notNull().default("active"),
  leaseUntil: text("lease_until").notNull(),
  createdAt: text("created_at").notNull(),
  settledAt: text("settled_at").notNull().default(""),
  errorCode: text("error_code").notNull().default(""),
  runtimeId: text("runtime_id").notNull().default(""),
  runtimeEpoch: integer("runtime_epoch").notNull().default(0),
  recoveryGeneration: integer("recovery_generation").notNull().default(0),
  recoveryOutcome: text("recovery_outcome").notNull().default(""),
}, (table) => [
  check(
    "account_group_file_io_operation_check",
    sql`${table.operation} IN ('put','copy','multipart_create','multipart_part','multipart_complete','multipart_abort')`,
  ),
  check("account_group_file_io_state_check", sql`${table.state} IN ('active','settled','uncertain','cleaned')`),
  check("account_group_file_io_runtime_epoch_check", sql`${table.runtimeEpoch}>=0`),
  check("account_group_file_io_recovery_generation_check", sql`${table.recoveryGeneration}>=0`),
  index("account_group_file_io_drain").on(table.targetGroupId, table.state, table.leaseUntil),
]);

export const accountGroupMemberships = sqliteTable("account_group_memberships", {
  id: text("id").primaryKey(),
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  userId: text("user_id").notNull().unique().references(() => forgeUsers.id),
  role: text("role").notNull(),
  status: text("status").notNull().default("active"),
  version: integer("version").notNull().default(1),
  assignedBy: text("assigned_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("account_group_memberships_group_idx").on(table.accountGroupId, table.status, table.role),
]);

export const accountGroupRollout = sqliteTable("account_group_rollout", {
  id: text("id").primaryKey(),
  mode: text("mode").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const accountGroups = sqliteTable("account_groups", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const authRateLimitBuckets = sqliteTable("auth_rate_limit_buckets", {
  scope: text("scope").notNull(),
  keyHash: text("key_hash").notNull(),
  bucketStart: integer("bucket_start").notNull(),
  expiresAt: integer("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.scope, table.keyHash, table.bucketStart] }),
  index("auth_rate_limit_buckets_expiry_idx").on(table.expiresAt),
]);

export const forgeAccountTombstones = sqliteTable("forge_account_tombstones", {
  id: text("id").primaryKey(),
  usernameNormalized: text("username_normalized").notNull().unique(),
  formerUserId: text("former_user_id").notNull().unique(),
  deletedAt: text("deleted_at").notNull(),
  deletedBy: text("deleted_by").notNull(),
  releasedAt: text("released_at").notNull().default(""),
  releasedBy: text("released_by").notNull().default(""),
}, (table) => [
  index("forge_account_tombstones_active_idx").on(table.usernameNormalized, table.releasedAt),
]);

export const forgeCredentialResetRequirements = sqliteTable("forge_credential_reset_requirements", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().unique(),
  reason: text("reason").notNull(),
  requiredAt: text("required_at").notNull(),
  resolvedAt: text("resolved_at").notNull().default(""),
  resolvedBy: text("resolved_by").notNull().default(""),
}, (table) => [
  index("forge_credential_reset_requirements_unresolved_idx").on(table.userId, table.resolvedAt),
]);

export const forgeUsers = sqliteTable("forge_users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  role: text("role").notNull(),
  platformRole: text("platform_role").notNull().default("standard"),
  displayName: text("display_name").notNull().default(""),
  avatarKey: text("avatar_key").notNull().default(""),
  passwordIterations: integer("password_iterations").notNull(),
  passwordSalt: text("password_salt").notNull(),
  passwordHash: text("password_hash").notNull(),
  tokenVersion: integer("token_version").notNull().default(1),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("forge_users_username_idx").on(table.username),
  uniqueIndex("forge_users_username_ci_unique").on(sql`lower(${table.username})`),
  index("forge_users_role_idx").on(table.role, table.status),
]);

// 组织选项与外部目录链接

export const forgeOrganizationOptions = sqliteTable("forge_organization_options", {
  accountGroupId: text("account_group_id").notNull(),
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  centerId: text("center_id").notNull().default(""),
  departmentId: text("department_id").notNull().default(""),
  status: text("status").notNull().default("active"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("forge_organization_option_scope_idx").on(
    table.accountGroupId,
    table.kind,
    table.label,
    table.centerId,
    table.departmentId,
  ),
  index("forge_organization_option_lookup_idx").on(
    table.kind,
    table.status,
    table.centerId,
    table.departmentId,
    table.sortOrder,
    table.label,
  ),
]);

export const orgUnitExternalLinks = sqliteTable("org_unit_external_links", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  provider: text("provider").notNull(),
  externalDeptId: text("external_dept_id").notNull(),
  externalDeptName: text("external_dept_name").notNull().default(""),
  centerId: text("center_id").notNull().default(""),
  departmentId: text("department_id").notNull().default(""),
  matchMode: text("match_mode").notNull(),
  status: text("status").notNull().default("active"),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.provider, table.externalDeptId),
]);

// 飞书身份、目录与集成配置

export const feishuBindings = sqliteTable("feishu_bindings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  userId: text("user_id").notNull().references(() => forgeUsers.id, { onDelete: "cascade" }),
  id: text("id").notNull(),
  appId: text("app_id").notNull(),
  tenantKey: text("tenant_key").notNull(),
  openId: text("open_id").notNull(),
  displayName: text("display_name").notNull(),
  enabled: integer("enabled").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  verifiedBindingId: text("verified_binding_id").notNull().default(""),
  verifiedUserId: text("verified_user_id").notNull().default(""),
  verifiedUnionId: text("verified_union_id").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.userId] }),
  unique().on(table.appId, table.tenantKey, table.openId),
  check("feishu_bindings_enabled_check", sql`${table.enabled} IN (0,1)`),
]);

export const feishuCalendar = sqliteTable("feishu_calendar", {
  accountGroupId: text("account_group_id").primaryKey().references(() => accountGroups.id),
  calendarId: text("calendar_id").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const feishuCalendarEvents = sqliteTable("feishu_calendar_events", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  taskId: text("task_id").notNull(),
  eventId: text("event_id").notNull(),
  content: text("content").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.taskId] }),
]);

export const feishuDocumentGrants = sqliteTable("feishu_document_grants", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  userId: text("user_id").notNull().references(() => forgeUsers.id),
  bindingId: text("binding_id").notNull(),
  bindingUpdatedAt: text("binding_updated_at").notNull(),
  appId: text("app_id").notNull(),
  tenantKey: text("tenant_key").notNull(),
  openId: text("open_id").notNull(),
  accessCipher: text("access_cipher").notNull(),
  refreshCipher: text("refresh_cipher").notNull(),
  expiresAt: text("expires_at").notNull(),
  refreshExpiresAt: text("refresh_expires_at").notNull(),
  version: integer("version").notNull().default(1),
  scopes: text("scopes").notNull(),
  revokedAt: text("revoked_at").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
  refreshLease: text("refresh_lease").notNull().default(""),
  refreshLeaseUntil: text("refresh_lease_until").notNull().default(""),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.userId] }),
]);

export const feishuDocumentOauthStates = sqliteTable("feishu_document_oauth_states", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  userId: text("user_id").notNull().references(() => forgeUsers.id),
  stateHash: text("state_hash").notNull().unique(),
  cookieHash: text("cookie_hash").notNull(),
  bindingId: text("binding_id").notNull(),
  bindingUpdatedAt: text("binding_updated_at").notNull(),
  appId: text("app_id").notNull(),
  grantVersion: integer("grant_version").notNull().default(0),
  expiresAt: text("expires_at").notNull(),
  consumedAt: text("consumed_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
]);

export const feishuEventReceipts = sqliteTable("feishu_event_receipts", {
  id: text("id"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
]);

export const feishuFeaturePolicy = sqliteTable("feishu_feature_policy", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  feature: text("feature").notNull(),
  enabled: integer("enabled").notNull().default(0),
  allowedUserIds: text("allowed_user_ids").notNull().default("[]"),
  allowedProjectIds: text("allowed_project_ids").notNull().default("[]"),
  activatedAt: text("activated_at").notNull().default(""),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.feature] }),
]);

export const feishuLoginStates = sqliteTable("feishu_login_states", {
  id: text("id"),
  cookieHash: text("cookie_hash").notNull(),
  consumed: integer("consumed").notNull().default(0),
  expiresAt: text("expires_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.id] }),
]);

export const feishuOauthStates = sqliteTable("feishu_oauth_states", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  userId: text("user_id").notNull().references(() => forgeUsers.id, { onDelete: "cascade" }),
  tokenVersion: integer("token_version").notNull(),
  appId: text("app_id").notNull(),
  cookieHash: text("cookie_hash").notNull(),
  consumed: integer("consumed").notNull().default(0),
  expiresAt: text("expires_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
]);

export const tenantIntegrationMappings = sqliteTable("tenant_integration_mappings", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  id: text("id").notNull(),
  integrationKey: text("integration_key").notNull(),
  configVersion: integer("config_version").notNull().default(1),
  mappingJson: text("mapping_json").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.id] }),
  unique().on(table.accountGroupId, table.integrationKey),
  check(
    "tenant_integration_mappings_integration_key_check",
    sql`${table.integrationKey} IN ('feishu_offer_approval','feishu_directory_sync')`,
  ),
  check("tenant_integration_mappings_config_version_check", sql`${table.configVersion} > 0`),
  check("tenant_integration_mappings_mapping_json_check", sql`json_valid(${table.mappingJson})`),
]);

// 运行状态

export const forgeRuntimeState = sqliteTable("forge_runtime_state", {
  accountGroupId: text("account_group_id").notNull().references(() => accountGroups.id),
  key: text("key").notNull(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.accountGroupId, table.key] }),
  index("forge_runtime_state_account_group_idx").on(table.accountGroupId),
]);
