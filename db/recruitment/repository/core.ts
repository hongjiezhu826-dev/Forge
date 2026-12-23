import { hasOwnerPermissions } from "../../../app/auth/roles";
import { assessmentList } from "../../../lib/recruitment/assessmentExport";
import { parseHrAssessment } from '../../../lib/recruitment/hrAssessment';
import { readInterviewFeedback } from '../../../lib/recruitment/interviewEvaluation';
import { positionStandardBinding, withoutPositionStandardBinding } from "../../../lib/recruitment/positionStandardBinding";
import { offerSummaryLabels } from "../../../app/recruitment/recruitmentTypes";
import type {
  RecruitmentMembership,
  RecruitmentRole,
} from "../../../app/recruitment/recruitmentTypes";
import { normalizeCandidateName, normalizeJobTitle } from "../../../app/recruitment/titleNormalizer";
import { expectedHttpError, unexpectedDomainError } from "../../../lib/server/httpErrors";
import type { OfferDeliveryStatus } from "../../../lib/recruitmentOffer/delivery";
import { parseOfferValues } from "../../../lib/validation/runtimeSchemas";
import { recruitmentRuntimeDatabase } from "../../recruitmentRuntime";
import { hasManagedRecruitmentDepartment } from "../policy";
import { publicRecruitmentRow } from "../mappers";
import { createRecruitmentRetentionRepository } from "./retention";
import type { OfferRecycleSnapshot } from "./recycle";
import {
  canAccessApplication as policyCanAccessApplication,
  canAccessRequisition as policyCanAccessRequisition,
  canEditRequisition as policyCanEditRequisition,
  canExecuteApplication as policyCanExecuteApplication,
  canExecuteRequisition as policyCanExecuteRequisition,
  canGovernRequisition as policyCanGovernRequisition,
  canManageRequisition as policyCanManageRequisition,
  canSubmitRequisition as policyCanSubmitRequisition,
  resolveRecruitmentScope,
} from "../policy";
import { ensureRecruitmentSchema } from "../schema";
import type { RecruitmentActor } from "../types";
import { recruitmentTenant } from "../tenancy";
import { runTenantTransaction } from "../../tenantTransactions";

export type { RecruitmentActor } from "../types";

export type RecruitmentAnalysisType =
  | "job_extraction"
  | "candidate_profile"
  | "application_match"
  | "interview_transcript";

export const MEMBERSHIP_ROLES = new Set(["hrbp", "recruiter", "recruitment_lead"]);
export const ASSIGNMENT_ROLES = new Set(["hrbp", "recruiter", "recruitment_lead"]);
export const PARTICIPANT_ROLES = new Set(["hiring_manager", "approver", "interviewer"]);

export const REQUISITION_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ["submitted", "cancelled"],
  submitted: ["clarification", "approved", "cancelled"],
  clarification: ["submitted", "cancelled"],
  approved: ["assigned", "staffed", "open", "on_hold", "cancelled"],
  assigned: ["open", "on_hold", "cancelled"],
  staffed: ["open", "on_hold", "cancelled"],
  open: ["on_hold", "filled", "closed", "cancelled"],
  on_hold: ["open", "closed", "cancelled"],
  filled: [], closed: [], cancelled: [],
};

export const APPLICATION_TRANSITIONS: Record<string, readonly string[]> = {
  new: ["screening", "rejected", "withdrawn", "talent_pool"],
  screening: ["interview", "rejected", "withdrawn", "talent_pool"],
  interview_passed: ["offer", "rejected", "withdrawn", "talent_pool"],
  interview: ["offer", "rejected", "withdrawn", "talent_pool"],
  offer: ["accepted", "rejected", "withdrawn", "talent_pool"],
  accepted: ["hired", "withdrawn"],
  hired: [], rejected: ["screening"], withdrawn: ["screening"], talent_pool: ["screening"],
};

export function d1() {
  return recruitmentRuntimeDatabase(unexpectedDomainError);
}

export async function ready(database = d1()) { return ensureRecruitmentSchema(database); }

export function text(value: unknown, max = 6_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function integer(value: unknown, fallback = 0, min = 0, max = 1_000_000) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

export function decimal(value: unknown, fallback = 0, min = 0, max = 1_000_000, precision = 2) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const factor = 10 ** precision;
  return Math.round(Math.max(min, Math.min(max, parsed)) * factor) / factor;
}

export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function parse(value: unknown, fallback: unknown = {}) {
  if (typeof value !== "string") return value ?? fallback;
  try { return JSON.parse(value) as unknown; } catch { return fallback; }
}

export function json(value: unknown, max = 180_000) {
  const serialized = JSON.stringify(value ?? {});
  return serialized.length > max ? JSON.stringify({ truncated: true, preview: serialized.slice(0, max - 80) }) : serialized;
}

export function now() { return new Date().toISOString(); }

// Browser datetime-local values do not carry an offset. Recruitment users enter
// those values in China Standard Time, while D1 and Workers operate on UTC.
// Persist one canonical UTC instant so elapsed-time calculations never depend on
// the browser or Worker locale.
export function normalizeTimestamp(value: unknown, fallback = "") {
  const raw = text(value, 80);
  if (!raw) return fallback;
  const localChinaTime = raw.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/);
  const candidate = localChinaTime ? `${localChinaTime[1]}:${localChinaTime[2] || "00"}+08:00` : raw;
  const date = new Date(candidate);
  return Number.isFinite(date.getTime()) ? date.toISOString() : fallback;
}

export function normalizeDate(value: unknown) {
  const raw = text(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const date = new Date(`${raw}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : "";
}
export function actualArrivalDate(value:unknown, recordedAt:string) {
  const day = normalizeDate(value);
  const current = Date.parse(recordedAt);
  return day && Number.isFinite(current) && day <= new Date(current + 8*3_600_000).toISOString().slice(0,10) ? day : '';
}
export function id(prefix: string) { return `${prefix}-${crypto.randomUUID()}`; }

export async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

export function publicRow(row: Record<string, unknown>) {
  return publicRecruitmentRow(row);
}

type RecruitmentMembershipRow = Record<string, unknown> & {
  id: string;
  username: string;
  role: RecruitmentRole;
  business_unit: string;
  status: RecruitmentMembership["status"];
  assigned_by: string;
  created_at: string;
  updated_at: string;
};

export function recruitmentMembershipPublic(row: RecruitmentMembershipRow): RecruitmentMembership {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    businessUnit: row.business_unit,
    status: row.status,
    assignedBy: row.assigned_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type RecruitmentScope = Awaited<ReturnType<typeof resolveRecruitmentScope>>;
type Scope = RecruitmentScope;

export function scopeFor(database: D1Database, actor: RecruitmentActor): Promise<Scope> {
  return resolveRecruitmentScope(database, actor);
}

export function hasBusinessUnit(scope: Scope, businessUnit: string, roles?: string[]) {
  if (scope.elevated) return true;
  return scope.memberships.some((membership) =>
    (!roles || roles.includes(membership.role)) && (membership.businessUnit === "*" || membership.businessUnit === businessUnit));
}

export function hasManagerDepartment(scope: Scope, businessUnit: string, department: string) {
  return hasManagedRecruitmentDepartment(scope, businessUnit, department);
}

export function hasScopedRequisition(scope: Scope, requisitionId: string) {
  return scope.assignedRequisitionIds.has(requisitionId) || scope.participantRequisitionIds.has(requisitionId);
}

export async function requisitionFor(database: D1Database, requisitionId: string, actor?: RecruitmentActor) {
  const group = (await recruitmentTenant(database, actor)).accountGroupId;
  return database.prepare(`SELECT r.*,
    COALESCE((SELECT l.position_id FROM recruitment_position_requisitions l WHERE l.account_group_id=?1 AND ( l.requisition_id=r.id ) LIMIT 1),'') AS position_id
    FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND ( r.id=?2 AND r.deleted_at='') `)
    .bind(group, requisitionId).first<Record<string, unknown>>();
}

export async function positionFor(database: D1Database, positionId: string, actor?: RecruitmentActor) {
  const group = (await recruitmentTenant(database, actor)).accountGroupId;
  return database.prepare(`SELECT p.*,
    COALESCE((SELECT SUM(r.headcount) FROM recruitment_position_requisitions l
      INNER JOIN recruitment_requisitions r ON r.id=l.requisition_id AND r.deleted_at=''
      WHERE l.account_group_id=?1 AND r.account_group_id=?1 AND ( l.position_id=p.id AND r.status NOT IN ('filled','staffed','closed','cancelled','rejected')) ),0) AS reserved_headcount
    FROM recruitment_positions p WHERE p.account_group_id=?1 AND ( p.id=?2 AND p.deleted_at='') `)
    .bind(group, positionId).first<Record<string, unknown>>();
}

export async function positionForRequisition(database: D1Database, requisitionId: string, actor?: RecruitmentActor) {
  const group = (await recruitmentTenant(database, actor)).accountGroupId;
  const link = await database.prepare("SELECT position_id FROM recruitment_position_requisitions WHERE recruitment_position_requisitions.account_group_id=?1 AND ( requisition_id=?2) ")
    .bind(group, requisitionId).first<{ position_id: string }>();
  return link?.position_id ? positionFor(database, link.position_id, actor) : null;
}

export async function canMaintainPosition(database: D1Database, actor: RecruitmentActor, businessUnit: string) {
  const scope = await scopeFor(database, actor);
  return hasBusinessUnit(scope, businessUnit, ["hrbp"]);
}

export function recruitmentTarget(requisition: Record<string, unknown>) {
  return {
    id: String(requisition.id),
    businessUnit: String(requisition.business_unit),
    department: String(requisition.department),
    createdBy: String(requisition.created_by),
    hrbpUsername: String(requisition.hrbp_username),
    status: String(requisition.status),
  };
}

export async function canAccessRequisition(database: D1Database, actor: RecruitmentActor, requisitionId: string) {
  const requisition = await requisitionFor(database, requisitionId, actor);
  if (!requisition) return false;
  return policyCanAccessRequisition(await resolveRecruitmentScope(database, actor), recruitmentTarget(requisition));
}

export async function canManageRequisition(database: D1Database, actor: RecruitmentActor, requisitionId: string) {
  const requisition = await requisitionFor(database, requisitionId, actor);
  if (!requisition) return false;
  return policyCanManageRequisition(await resolveRecruitmentScope(database, actor), recruitmentTarget(requisition));
}

export async function canEditRequisition(database: D1Database, actor: RecruitmentActor, requisitionId: string) {
  const requisition = await requisitionFor(database, requisitionId, actor);
  return Boolean(requisition && policyCanEditRequisition(await resolveRecruitmentScope(database, actor), recruitmentTarget(requisition)));
}

export async function canSubmitRequisition(database: D1Database, actor: RecruitmentActor, requisitionId: string) {
  const requisition = await requisitionFor(database, requisitionId, actor);
  return Boolean(requisition && policyCanSubmitRequisition(await resolveRecruitmentScope(database, actor), recruitmentTarget(requisition)));
}

export async function canGovernRequisition(database: D1Database, actor: RecruitmentActor, requisitionId: string) {
  const requisition = await requisitionFor(database, requisitionId, actor);
  if (!requisition) return false;
  return policyCanGovernRequisition(await resolveRecruitmentScope(database, actor), recruitmentTarget(requisition));
}

export async function canExecuteRequisition(database: D1Database, actor: RecruitmentActor, requisitionId: string) {
  const requisition = await requisitionFor(database, requisitionId, actor);
  if (!requisition) return false;
  return policyCanExecuteRequisition(await resolveRecruitmentScope(database, actor), recruitmentTarget(requisition));
}

export async function listRecruitmentMembershipsForGovernance(actor: RecruitmentActor): Promise<RecruitmentMembership[]> {
  const tenant=await recruitmentTenant(await ready(),actor);
  if (!hasOwnerPermissions(tenant.effectiveRole)) throw expectedHttpError("access_denied");
  return [];
}

export async function revokeRecruitmentMembershipsForGlobalRole(_username: string, actor?: RecruitmentActor): Promise<number> {
  await recruitmentTenant(await ready(),actor);
  throw expectedHttpError("access_denied");
}

export async function applicationFor(database: D1Database, applicationId: string, actor?: RecruitmentActor) {
  const group = (await recruitmentTenant(database, actor)).accountGroupId;
  return database.prepare(`SELECT a.*,COALESCE(l.position_id,'') AS position_id FROM recruitment_applications a LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=?1 AND a.id=?2 AND a.deleted_at=''`).bind(group, applicationId).first<Record<string, unknown>>();
}

export async function canAccessApplication(database: D1Database, actor: RecruitmentActor, applicationId: string) {
  const application = await applicationFor(database, applicationId, actor);
  if (!application) return false;
  const requisition = await requisitionFor(database, String(application.requisition_id), actor);
  return Boolean(requisition && policyCanAccessApplication(await resolveRecruitmentScope(database, actor), {
    id: applicationId, requisition: recruitmentTarget(requisition),
  }));
}

export async function canExecuteApplication(database: D1Database, actor: RecruitmentActor, applicationId: string) {
  const application = await applicationFor(database, applicationId, actor);
  const requisition = application && await requisitionFor(database, String(application.requisition_id), actor);
  return Boolean(application && requisition && policyCanExecuteApplication(await resolveRecruitmentScope(database, actor), {
    id: applicationId, requisition: recruitmentTarget(requisition),
  }));
}

export async function audit(database: D1Database, actor: RecruitmentActor, action: string, entityType: string, entityId: string, before: unknown, after: unknown, metadata: unknown = {}) {
  const scope = await recruitmentTenant(database, actor);
  await runTenantTransaction(database, scope, [database.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .bind(scope.accountGroupId, id("RAE"), scope.actorUsername, action, entityType, entityId, json(before), json(after), json(metadata), now())], { requiredChanges: [0] });
}

export function requisitionPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  const profile = object(item.jobProfilePayload);
  const outcomes = profile.roleOutcomes ?? profile.outcomes ?? "";
  delete item.reason;
  return {
    ...item,
    title: normalizeJobTitle(item.title) || "待识别岗位",
    businessUnit: text(item.businessUnit, 120),
    department: text(item.department, 120),
    businessReason: text(item.businessReason, 6_000),
    targetDate: profile.targetDate ?? "",
    priority: profile.priority ?? "normal",
    roleOutcomes: Array.isArray(outcomes) ? outcomes.map(String).join("\n") : String(outcomes || ""),
    jobProfile: typeof profile.narrative === "string" ? profile.narrative : JSON.stringify(profile, null, 2),
    approvalNote: profile.approvalNote ?? "",
  } as unknown as Record<string, unknown> & { id: string };
}

export function candidatePublic(row: Record<string, unknown>, includePositionCategories = false) {
  const item = publicRow(row);
  const {positionCategoryIds, ...profile} = object(item.profilePayload);
  return {
    ...item,
    profilePayload: profile,
    ...(includePositionCategories ? {positionCategoryIds: array(positionCategoryIds)} : {}),
    id: text(item.id, 100),
    name: normalizeCandidateName(item.name) || "待识别候选人",
    school: text(profile.school, 240),
    major: text(profile.major, 240),
    skills: array(profile.skills).map(value => text(value, 240)).filter(Boolean),
    resumeText: text(profile.resumeText, 120_000),
    source: text(profile.source, 240),
    libraryEntrySource: text(profile.libraryEntrySource, 80),
  };
}

export function managedIntakeCandidateIds(
  scope: RecruitmentScope,
  candidates: Record<string, unknown>[],
  applications: Record<string, unknown>[],
  requisitions: Record<string, unknown>[],
) {
  const managed = new Set<string>();
  if (scope.readOnly) return managed;
  for (const candidate of candidates) {
    if (scope.elevated || (scope.memberships.length > 0 && String(candidate.owner_username).toLowerCase() === scope.actor.username.toLowerCase())) {
      managed.add(String(candidate.id));
    }
  }
  const executable = new Set(requisitions.filter(row => policyCanExecuteRequisition(scope, recruitmentTarget(row))).map(row => String(row.id)));
  for (const application of applications) {
    if (executable.has(String(application.requisition_id))) managed.add(String(application.candidate_id));
  }
  return managed;
}

export function workspaceCandidatePublic(row: Record<string, unknown>, mayReadIntake: boolean, includePositionCategories = false) {
  const candidate = candidatePublic(row, includePositionCategories);
  if (mayReadIntake) return candidate;
  const profile = {...candidate.profilePayload};
  delete profile.externalRegistration;
  delete profile.externalRegistrationHistory;
  delete profile.intakePositionTasks;
  delete profile.intakeReview;
  return {...candidate, profilePayload: profile};
}

export function openingPublic(row: Record<string, unknown>, requisition?: Record<string, unknown>) {
  const item = publicRow(row);
  const requisitionItem: Record<string, unknown> = requisition ? requisitionPublic(requisition) : {};
  const profile = object(requisitionItem.jobProfilePayload);
  const status = item.status === "open" ? "active" : item.status;
  return {
    ...item,
    id: text(item.id, 100),
    title: normalizeJobTitle(item.title) || "待识别岗位",
    status,
    businessUnit: text(requisitionItem.businessUnit, 120),
    department: text(requisitionItem.department, 120),
    summary: text(requisitionItem.businessReason ?? profile.summary, 6_000),
    profile: typeof profile.narrative === "string" ? profile.narrative : JSON.stringify(profile, null, 2),
    headcount: Number(requisitionItem.headcount ?? 1),
  };
}

export function positionPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  const authorizedHeadcount = Number(item.authorizedHeadcount || 0);
  const filledHeadcount = Number(item.filledHeadcount || 0);
  const reservedHeadcount = Number(item.reservedHeadcount || 0);
  const profile = object(item.profilePayload);
  const orgStandardUnbound = Number(item.orgStandardUnbound ?? 0);
  const binding = orgStandardUnbound === 1
    ? { roleStandardMode: "custom" as const }
    : positionStandardBinding(profile);
  const content = withoutPositionStandardBinding(profile);
  const profilePayload = { ...content, ...binding };
  const recruitmentStartDate = typeof profile.recruitmentStartDate === "string" ? profile.recruitmentStartDate.trim() : "";
  const recruitmentClosedAt = normalizeDate(profile.recruitmentClosedAt);
  delete content.isKeyPosition;
  delete content.recruitmentStartDate;
  delete content.recruitmentClosedAt;
  return {
    ...item,
    ...binding,
    profilePayload,
    orgPositionId: orgStandardUnbound === 1 ? "" : String(item.orgPositionId ?? ""),
    orgStandardUnbound,
    title: normalizeJobTitle(item.title) || "待确认岗位",
    businessUnit: text(item.businessUnit, 120) || "待确认中心",
    department: text(item.department, 120) || "待确认部门",
    authorizedHeadcount,
    filledHeadcount,
    reservedHeadcount,
    availableHeadcount: Math.max(0, authorizedHeadcount - filledHeadcount),
    summary: text(item.summary, 6_000),
    isKeyPosition: Boolean(profile.isKeyPosition),
    recruitmentStartDate,
    ...(recruitmentClosedAt && { recruitmentClosedAt }),
    profile: typeof profile.narrative === "string"
      ? profile.narrative
      : Object.keys(content).length ? JSON.stringify(content, null, 2) : "",
  };
}

export function applicationPublic(row: Record<string, unknown>, stageEnteredAt = "", jobId = "") {
  const item = publicRow(row);
  return {
    ...item,
    id: text(item.id, 100),
    candidateId: text(item.candidateId, 100),
    positionId: text(item.positionId, 100),
    stage: item.currentStage,
    ownerUsername: text(item.recruiterUsername, 100),
    stageEnteredAt,
    jobId: jobId || text(item.requisitionId, 100),
  };
}

export function archivePublic(row: Record<string, unknown>) {
  return publicRow(row);
}

export function recycleItemPublic(row: Record<string, unknown>, requisitionById: Map<string, Record<string, unknown>> = new Map()) {
  const item = publicRow(row);
  delete item.snapshotPayload;
  if (row.entity_type === "offer") {
    const { entity, companyName, positionTitle, businessUnit, department } = JSON.parse(String(row.snapshot_payload)) as
      Pick<OfferRecycleSnapshot, "entity" | "companyName" | "positionTitle" | "businessUnit" | "department">;
    const { candidateEmail } = parseOfferValues(entity.values_json);
    return {
      ...item,
      detail: [companyName, offerSummaryLabels[entity.status as OfferDeliveryStatus], candidateEmail].filter(Boolean).join(" · "),
      jobGroup: positionTitle, businessUnit, department,
    };
  }
  const snapshot = object(parse(row.snapshot_payload));
  const entity = object(snapshot.entity);
  const businessUnit = text(entity.business_unit, 120) || "待确认中心";
  const department = text(entity.department, 120) || "待确认部门";
  const applications = Array.isArray(snapshot.applications) ? snapshot.applications.map(object) : [];
  const primaryApplication = applications[0] ?? {};
  const requisitionId = text(primaryApplication.requisition_id, 120);
  const jobGroup = text(primaryApplication.requisition_title, 240)
    || text(requisitionById.get(requisitionId)?.title, 240)
    || "尚未关联岗位";
  const detail = row.entity_type === "position"
    ? `${businessUnit} · ${department} · 核定 ${Number(entity.authorized_headcount || 0)} 人`
    : `${text(entity.current_title, 240) || "当前职位待确认"}${applications.length ? ` · ${applications.length} 条应聘记录` : ""}`;
  return {
    ...item,
    detail,
    ...(row.entity_type === "candidate" ? { jobGroup } : { businessUnit, department }),
  };
}

export async function retentionRepository(database: D1Database, actor?: RecruitmentActor) {
  return createRecruitmentRetentionRepository(database, { id, object, parse, json }, await recruitmentTenant(database, actor));
}

export async function markCandidateHired(database: D1Database, candidateId: string, updatedAt: string, actor?: RecruitmentActor) {
  return (await retentionRepository(database, actor)).markCandidateHired(candidateId, updatedAt);
}

export async function synchronizeHiredApplication(
  database: D1Database,
  applicationId: string,
  updatedAt: string,
  hireDate = "",
  actor?: RecruitmentActor,
) {
  return (await retentionRepository(database, actor)).synchronizeHiredApplication(applicationId, updatedAt, hireDate);
}

export async function synchronizeHiredCandidateStates(database: D1Database, updatedAt: string, actor?: RecruitmentActor) {
  return (await retentionRepository(database, actor)).synchronizeHiredCandidateStates(updatedAt);
}

export async function runRecruitmentRetention(database: D1Database, referenceAt: string, actor?: RecruitmentActor) {
  return (await retentionRepository(database, actor)).runRetention(referenceAt);
}

// Compatibility name retained for audit/test discovery; hired candidates now archive after the seven-day retention clock.
export function assignmentPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  return { ...item, role: item.assignmentRole };
}

export function stageEventPublic(row: Record<string, unknown>): Record<string,unknown> {
  const item = publicRow(row);
  if (String(item.id).startsWith("ASE-OFFLINE-")) {
    const result = object(parse(item.evidence));
    return {...item, note:item.reason, recordSource:result.recordSource, occurredOn:result.occurredOn, evidence:result.evidence};
  }
  return { ...item, note: item.reason };
}

export function documentPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  return {
    ...item,
    ownerType: item.entityType,
    ownerId: item.entityId,
    fileName: item.originalName,
    mimeType: item.contentType,
    status: item.extractionStatus,
    suggestions: item.proposedFields,
    errorMessage: item.extractionError,
  };
}

function hasAnalysisContent(value: unknown): boolean {
  if (typeof value === "string") return Boolean(value.trim());
  if (typeof value === "number" || typeof value === "boolean") return true;
  return Boolean(value && typeof value === "object" && Object.values(value).some(hasAnalysisContent));
}

function analysisSwotLines(value: unknown) {
  return assessmentList(array(value).map(entry => {
    if (typeof entry === "string") return entry.trim();
    const record = object(entry);
    return { ...record, description: [record.description, record.text, record.criterion].flat() };
  })).filter(Boolean);
}

export function analysisPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  const output = object(item.outputSnapshot);
  const swot = object(output.swot);
  const inputSnapshot = object(item.inputSnapshot);
  const storedInput = object(inputSnapshot.data);
  const providerPayload = storedInput.contract === "forge-ai-provider/v1" ? object(storedInput.payload) : {};
  const inputData = storedInput.contract === "forge-ai-provider/v1" ? object(providerPayload.context) : storedInput;
  const inputCandidate = object(inputData.candidate);
  const inputDocument = object(inputData.document);
  const analysisType = text(item.analysisType, 60);
  const documentId = text(providerPayload.documentId, 120);
  const fileName = text(inputDocument.fileName ?? inputDocument.originalName, 500);
  const applyTarget = analysisType === "candidate_profile" && text(inputCandidate.id, 120)
    ? { type: "recruitment-candidate-autofill", id: text(inputCandidate.id, 120), version: Number(inputCandidate.version ?? 0) }
    : documentId
      ? { type: "recruitment-document-proposal", id: documentId, version: Number(inputDocument.version ?? 0) }
      : { type: "recruitment-analysis-review", id: text(item.id, 120), version: Number(item.version ?? 1) };
  const companyContext = object(inputData.companyContext);
  const sourceItems = analysisType === "application_match" && Array.isArray(output.companyBackgroundSources)
    ? output.companyBackgroundSources : array(companyContext.items);
  const companyBackgroundSources = sourceItems.map((entry) => {
    const source = object(entry);
    return {
      id: text(source.id, 120), title: text(source.title, 240), evidenceGrade: text(source.evidenceGrade, 20),
      reviewDue: text(source.reviewDue, 40), sourceRef: text(source.sourceRef, 500), boundary: text(source.boundary, 2_000),
    };
  }).filter((source) => source.id && source.title);
  const startedAt = text(item.startedAt, 80);
  const completedAt = text(item.completedAt, 80);
  const startedTime = new Date(startedAt).getTime();
  const completedTime = new Date(completedAt).getTime();
  const displayList = (value: unknown) => array(value).map((entry) => {
    if (typeof entry === "string") return entry;
    const record = object(entry);
    return text(record.point ?? record.project ?? record.summary ?? record.criterion ?? record.evidence, 4_000) || JSON.stringify(record);
  });
  const sourceRecord = (value: unknown) => object(value);
  const inputSources = [
    { type: "requisition", label: text(sourceRecord(inputData.requisition).title, 240), id: text(sourceRecord(inputData.requisition).id, 120) },
    { type: "candidate", label: text(sourceRecord(inputData.candidate).name, 240), id: text(sourceRecord(inputData.candidate).id, 120) },
    { type: "application", label: text(sourceRecord(inputData.application).id, 240), id: text(sourceRecord(inputData.application).id, 120) },
    { type: "interview", label: text(sourceRecord(inputData.interview).roundName ?? sourceRecord(inputData.interview).title, 240), id: text(sourceRecord(inputData.interview).id, 120) },
    { type: "document", label: text(sourceRecord(inputData.document).fileName, 240), id: text(sourceRecord(inputData.document).id, 120) },
  ].filter((source) => source.label || source.id);
  if (array(inputData.feedback).length) inputSources.push({ type: "feedback", label: `${array(inputData.feedback).length} 份独立反馈`, id: "" });
  if (companyBackgroundSources.length) inputSources.push({ type: "company_context", label: `${companyBackgroundSources.length} 条已启用背景`, id: "" });
  return {
    ...item,
    inputSnapshot: null,
    hasSavedOutput: hasAnalysisContent(output),
    ...(analysisType === "candidate_profile" ? {
      basicInfo:object(output.basicInfo),skills:displayList(output.skills),
      resumeEvidence:array(output.evidence).map(value=>{
        const row = object(value);
        return typeof value === "string" ? value : [text(row.field,120),text(row.quote,2000)].filter(Boolean).join(" · ");
      }).filter(Boolean),
    } : {}),
    sourceDocumentId:documentId || text(inputDocument.id,120) || undefined,
    sourceResume:fileName ? {fileName,uploadedAt:text(inputDocument.createdAt,80)} : undefined,
    ownerType: item.subjectType,
    ownerId: item.subjectId,
    version: Number(item.version ?? 1),
    status: item.status === "succeeded" ? "completed" : item.status === "partial" ? "needs_review" : item.status === "canceled" ? "cancelled" : item.status,
    applyTargetType: applyTarget.type,
    applyTargetId: applyTarget.id,
    applyTargetVersionBefore: applyTarget.version,
    conclusion: output.conclusion ?? "",
    summary: output.summary ?? "",
    matchScore: output.matchScore ?? null,
    matchRating: output.matchRating ? object(output.matchRating) : undefined,
    strengths: displayList(output.strengths), gaps: displayList(output.gaps), risks: displayList(output.risks),
    projectHighlights: displayList(output.projectHighlights),
    swot: {
      strengths: analysisSwotLines(swot.strengths),
      gaps: analysisSwotLines([...array(swot.gaps), ...array(swot.weaknesses)]),
      opportunities: analysisSwotLines(swot.opportunities),
      threats: analysisSwotLines(swot.threats),
    },
    evidence: displayList(output.evidence), criteria: output.criteria ?? [],
    companyContextAssessment: object(output.companyContextAssessment),
    ...(Array.isArray(output.roleStandardChecklist) ? {roleStandardChecklist:output.roleStandardChecklist,roleStandardReference:output.roleStandardReference} : {}),
    companyBackgroundSources,
    reportTitle: output.reportTitle ?? "",
    overallScore: output.overallScore ?? null,
    grade: output.grade ?? "",
    candidateSnapshot: object(output.candidateSnapshot),
    careerTimeline: array(output.careerTimeline),
    experienceCalculation: object(output.experienceCalculation),
    competencyScores: array(output.competencyScores),
    recommendationReasons: displayList(output.recommendationReasons),
    developmentSuggestions: displayList(output.developmentSuggestions),
    followUpQuestions: displayList(output.followUpQuestions),
    supportsPrior: displayList(output.supportsPrior),
    revisesPrior: displayList(output.revisesPrior),
    overturnsPrior: displayList(output.overturnsPrior),
    contradictions: displayList(output.contradictions),
    uncoveredCriteria: displayList(output.uncoveredCriteria),
    missingEvidence: displayList(output.missingEvidence),
    uncertainties: displayList(output.uncertainties),
    inputSources,
    snapshotAt: text(inputSnapshot.capturedAt, 80) || startedAt,
    startedAt,
    completedAt,
    durationMs: Number.isFinite(startedTime) && Number.isFinite(completedTime) && completedTime >= startedTime ? completedTime - startedTime : null,
    createdAt: text(item.queuedAt, 80) || startedAt,
    reviewedAt: item.reviewedBy ? item.updatedAt : "",
  };
}

export function interviewPublic(row: Record<string, unknown>, transcriptText = "") {
  const item = publicRow(row);
  delete item.schedulerUserId;
  const {directoryInterviewers, ...rubric} = object(item.rubricSnapshot);
  return {
    ...item,
    meetingUrl: typeof item.meetingUrl === 'string' ? item.meetingUrl : '',
    id: String(item.id),
    createdBy: String(row.created_by ?? item.createdBy ?? ""),
    roundName: item.title,
    interviewers: item.interviewerUsernames ?? [],
    directoryInterviewers: object(directoryInterviewers),
    scorecard: typeof rubric.text === "string" ? rubric.text : Object.keys(rubric).length ? JSON.stringify(rubric, null, 2) : "",
    transcriptText,
  };
}

export function feedbackPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  const evidence = object(item.evidencePayload);
  return {
    ...item,
    interviewId: String(item.interviewId),
    version: Number(item.version),
    interviewerUsername: item.reviewerUsername,
    evidence: text(evidence.evidence, 8_000),
    risks: text(evidence.risks, 8_000),
    hrAssessment: parseHrAssessment(evidence.hrAssessment) || undefined,
    evaluation: readInterviewFeedback(evidence.evaluation) || undefined,
  };
}

export function decisionPublic(row: Record<string, unknown>) {
  const item = publicRow(row);
  const evidence = object(item.evidencePayload);
  const followUpOn=item.decision==='hold' ? normalizeDate(evidence.followUpOn) : '';
  return { ...item, outcome: item.decision, evidence: text(evidence.evidence, 8_000), ...(followUpOn && {followUpOn}) };
}

export function legacyRecordPublic(row: Record<string, unknown>) {
  return {
    id: String(row.id || ""),
    username: String(row.username || ""),
    kind: row.kind === "job" ? "job" : "talent",
    title: String(row.title || ""),
    summary: String(row.summary || ""),
    status: String(row.status || "active"),
    linkedJobIds: array(parse(row.linked_job_ids, [])).filter((item): item is string => typeof item === "string"),
    sourceSubmodule: String(row.source_submodule || ""),
    payload: object(parse(row.payload)),
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
  };
}
