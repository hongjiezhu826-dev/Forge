import { recruitmentTenant } from "../tenancy";
import { hasOwnerPermissions } from "../../../app/auth/roles";
import { normalizeJobTitle } from "../../../app/recruitment/titleNormalizer";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { positionStandardBinding, withoutPositionStandardBinding } from "../../../lib/recruitment/positionStandardBinding";
import { activeOrgPosition } from "../../orgPositionBridge";
import { readStoredStandards } from "../../roleStandardStorage";
import {
  array,
  ASSIGNMENT_ROLES,
  canEditRequisition,
  canGovernRequisition,
  canManageRequisition,
  canSubmitRequisition,
  hasBusinessUnit,
  id,
  integer,
  json,
  object,
  parse,
  PARTICIPANT_ROLES,
  positionForRequisition,
  positionFor,
  requisitionFor,
  requisitionPublic,
  REQUISITION_TRANSITIONS,
  scopeFor,
  text,
} from "./core";
import { assertActiveRecruitmentUser, type RecruitmentActionContext } from "./actionContext";

async function applyTargetLevel(database: D1Database, group: string, profile: Record<string, unknown>, requested: unknown) {
  if (requested === undefined || profile.roleStandardMode === "custom") return;
  if (typeof requested !== "string") throw expectedHttpError("invalid_request");
  const targetLevel = text(requested, 80);
  const { roleStandardId } = positionStandardBinding(profile);
  if (targetLevel && roleStandardId) {
    const [standard] = await readStoredStandards(database, group, { id: roleStandardId, status: "published" });
    if (!standard?.levels.some(level => level.level === targetLevel)) throw expectedHttpError("invalid_request");
  }
  profile.targetLevel = targetLevel;
}

export async function runRequisitionAction(
  context: RecruitmentActionContext,
  action: "create_requisition" | "update_requisition" | "transition_requisition" | "assign" | "unassign" | "add_participant" | "remove_participant",
  input: Record<string, unknown>,
) {
  const { actor, database, persist } = context;
  const group = (await recruitmentTenant(database, actor)).accountGroupId;
  if (action === "create_requisition") {
    const positionId = text(input.recruitmentPositionId, 160);
    const position = positionId ? await positionFor(database, positionId, actor) : null;
    if (positionId && !position) throw expectedHttpError("resource_not_found");
    if (position && position.status !== "active") throw expectedHttpError("state_conflict");
    const businessUnit = position ? String(position.business_unit) : text(input.businessUnit, 120);
    const department = position ? String(position.department) : text(input.department, 120);
    const title = position ? String(position.title) : normalizeJobTitle(text(input.title, 240));
    const explicitOrgId = text(input.orgPositionId, 160);
    const businessReason = text(input.businessReason, 6_000);
    if (!businessUnit || !department || !title || !businessReason) throw expectedHttpError("invalid_request");
    const scope = await scopeFor(database, actor);
    if (!hasOwnerPermissions(actor.role) && !hasBusinessUnit(scope, businessUnit, ["hrbp"])) throw expectedHttpError("access_denied");
    const explicitOrg = !position && explicitOrgId ? await activeOrgPosition(database, group, explicitOrgId) : null;
    if (!position && explicitOrgId && !explicitOrg) throw expectedHttpError("resource_not_found");
    const unbound = Number(position?.org_standard_unbound) === 1;
    const orgPositionId = unbound ? "" : String(position?.org_position_id ?? explicitOrg?.id ?? "");
    const centerId = String(position?.center_id ?? explicitOrg?.centerId ?? "");
    const departmentId = String(position?.department_id ?? explicitOrg?.departmentId ?? "");
    const requisitionId = id("REQ");
    const requestedHeadcount = integer(input.headcount, 1, 1, 10_000);
    if (position && requestedHeadcount > Number(position.authorized_headcount) - Number(position.filled_headcount) - Number(position.reserved_headcount)) {
      throw expectedHttpError("state_conflict");
    }
    const requestedProfile = object(input.jobProfilePayload ?? input.jobProfile);
    const profile: Record<string, unknown> = {
      ...withoutPositionStandardBinding(requestedProfile),
      ...(unbound ? { roleStandardMode: "custom" } : positionStandardBinding(object(parse(position?.profile_payload)))),
    };
    await applyTargetLevel(database, group, profile, input.targetLevel ?? requestedProfile.targetLevel);
    if (input.targetDate) profile.targetDate = text(input.targetDate, 40);
    if (input.priority) profile.priority = text(input.priority, 40);
    if (input.roleOutcomes) profile.roleOutcomes = typeof input.roleOutcomes === "string" ? text(input.roleOutcomes, 12_000) : array(input.roleOutcomes).slice(0, 30);
    const hrbp = text(input.hrbpUsername, 80) || actor.username;
    const profileVersionId = id("JPV");
    const openingId = id("OPEN");
    const assignmentId = id("RAS");
    const persisted = await persist("create_requisition", {
      entityId: requisitionId, requisitionId, title, businessUnit, department, headcount: requestedHeadcount, orgPositionId, centerId, departmentId,
      reason: businessReason, businessReason, jobProfilePayload: json(profile), hrbpUsername: hrbp,
      ...(position && { positionId, positionVersion: position.version, positionLinkId: id("RDL") }),
      profileVersionId, profileVersion: 1, openingId, assignmentId, beforeSnapshot: {}, metadata: {},
    });
    return { item: persisted.item ? { ...requisitionPublic(object(persisted.item)), jobId: openingId } : null };
  }

  if (action === "update_requisition") {
    const requisitionId = text(input.id, 100); if (!await canEditRequisition(database, actor, requisitionId)) throw expectedHttpError("access_denied");
    const before = await requisitionFor(database, requisitionId, actor); if (!before) throw expectedHttpError("resource_not_found");
    if (!hasOwnerPermissions(actor.role) && !["draft", "clarification"].includes(String(before.status))) throw expectedHttpError("state_conflict");
    const expectedVersion = integer(input.version, Number(before.version), 1);
    const openingStatus = String(before.status) === "open" ? "open" : "draft";
    const previousProfile = object(parse(before.job_profile_payload));
    const requestedProfile = object(input.jobProfilePayload ?? input.jobProfile);
    const profile = input.jobProfilePayload !== undefined || input.jobProfile !== undefined
      ? { ...withoutPositionStandardBinding(requestedProfile), ...positionStandardBinding(previousProfile) }
      : previousProfile;
    await applyTargetLevel(database, group, profile, input.targetLevel ?? requestedProfile.targetLevel);
    if (input.targetDate !== undefined) profile.targetDate = text(input.targetDate, 40);
    if (input.priority !== undefined) profile.priority = text(input.priority, 40);
    if (input.roleOutcomes !== undefined) profile.roleOutcomes = typeof input.roleOutcomes === "string" ? text(input.roleOutcomes, 12_000) : array(input.roleOutcomes).slice(0, 30);
    const linkedPosition = await positionForRequisition(database, requisitionId, actor);
    const nextBusinessUnit = linkedPosition ? String(linkedPosition.business_unit) : input.businessUnit !== undefined ? text(input.businessUnit, 120) : String(before.business_unit || "");
    const nextDepartment = linkedPosition ? String(linkedPosition.department) : input.department !== undefined ? text(input.department, 120) : String(before.department || "");
    const nextBusinessReason = input.businessReason !== undefined ? text(input.businessReason, 6_000) : String(before.business_reason || "");
    const nextHeadcount = integer(input.headcount, Number(before.headcount), 1, 10_000);
    if (!nextBusinessUnit || !nextDepartment || !nextBusinessReason) throw expectedHttpError("invalid_request");
    if (linkedPosition) {
      const maximumRequest = Math.max(0, Number(linkedPosition.authorized_headcount || 0) - Number(linkedPosition.filled_headcount || 0) - Number(linkedPosition.reserved_headcount || 0) + Number(before.headcount || 0));
      if (nextHeadcount > maximumRequest) throw expectedHttpError("state_conflict");
    }
    const nextTitle = linkedPosition ? linkedPosition.title : text(input.title, 240) || before.title;
    const nextProfilePayload = json(profile);
    const profileChanged = json(parse(before.job_profile_payload)) !== nextProfilePayload;
    const latestProfile = await database.prepare("SELECT * FROM recruitment_job_profile_versions WHERE recruitment_job_profile_versions.account_group_id=?1 AND ( requisition_id=?2 ) ORDER BY version DESC LIMIT 1")
      .bind(group, requisitionId).first<Record<string, unknown>>();
    const latestPublishedProfile = String(before.status) === "open"
      ? await database.prepare("SELECT * FROM recruitment_job_profile_versions WHERE recruitment_job_profile_versions.account_group_id=?1 AND ( requisition_id=?2 AND status='published' ) ORDER BY version DESC LIMIT 1")
        .bind(group, requisitionId).first<Record<string, unknown>>()
      : null;
    let profileVersionId = "";
    let profileVersion = Number(latestProfile?.version ?? 0);
    if (profileChanged || (!latestProfile && openingStatus !== "open")) {
      const current = await database.prepare("SELECT max(version) AS version FROM recruitment_job_profile_versions WHERE recruitment_job_profile_versions.account_group_id=?1 AND ( requisition_id=?2) ")
        .bind(group, requisitionId).first<{ version: number | null }>();
      profileVersion = Number(current?.version ?? 0) + 1;
      profileVersionId = id("JPV");
    }
    const openingFallbackProfileVersionId = openingStatus === "open" && !latestPublishedProfile ? id("JPV") : "";
    const openingFallbackProfileVersion = openingFallbackProfileVersionId
      ? (profileVersionId ? profileVersion : Number(latestProfile?.version ?? 0)) + 1
      : 0;
    const opening = await database.prepare("SELECT * FROM recruitment_openings WHERE recruitment_openings.account_group_id=?1 AND ( requisition_id=?2 ) ORDER BY created_at LIMIT 1")
      .bind(group, requisitionId).first<Record<string, unknown>>();
    const openingId = String(opening?.id || id("OPEN"));
    const persisted = await persist("update_requisition", {
      entityId: requisitionId, requisitionId, title: nextTitle, businessUnit: nextBusinessUnit, department: nextDepartment,
      headcount: nextHeadcount, reason: nextBusinessReason, businessReason: nextBusinessReason, jobProfilePayload: nextProfilePayload,
      hrbpUsername: text(input.hrbpUsername, 80) || before.hrbp_username, expectedVersion,
      ...(profileVersionId ? { profileVersionId, profileVersion } : {}), openingId,
      ...(openingFallbackProfileVersionId ? { openingFallbackProfileVersionId, openingFallbackProfileVersion } : {}),
      openingMode: opening ? "update" : "insert",
      openingProfileVersionId: openingStatus === "open"
        ? String(latestPublishedProfile?.id || openingFallbackProfileVersionId)
        : profileVersionId || String(latestProfile?.id || ""),
      openingTitle: nextTitle, openingStatus, beforeSnapshot: before, metadata: {},
    });
    return { item: persisted.item ? requisitionPublic(object(persisted.item)) : null };
  }

  if (action === "transition_requisition") {
    const requisitionId = text(input.id, 100);
    const before = await requisitionFor(database, requisitionId, actor); if (!before) throw expectedHttpError("resource_not_found");
    const from = String(before.status); const to = text(input.toStatus, 40);
    const ownerApproval = from === "submitted" && ["approved", "clarification"].includes(to);
    const submission = ["draft", "clarification"].includes(from) && to === "submitted";
    const governanceAction = ["assigned", "staffed", "open", "on_hold", "filled", "closed"].includes(to);
    const allowed = ownerApproval
      ? hasOwnerPermissions(actor.role)
      : submission
        ? await canSubmitRequisition(database, actor, requisitionId)
        : governanceAction
          ? await canGovernRequisition(database, actor, requisitionId)
          : await canManageRequisition(database, actor, requisitionId);
    if (!allowed) throw expectedHttpError("access_denied");
    if (!REQUISITION_TRANSITIONS[from]?.includes(to)) throw expectedHttpError("state_conflict");
    const isResume = from === "on_hold" && to === "open";
    if (["assigned", "staffed", "open"].includes(to) && !isResume) {
      const roles = await database.prepare(`SELECT DISTINCT a.assignment_role FROM recruitment_assignments a
        JOIN forge_users u ON lower(u.username)=lower(a.username) AND u.status='active'
        JOIN account_group_memberships m ON m.account_group_id=a.account_group_id AND m.user_id=u.id AND m.status='active' AND m.role NOT IN ('visitor','department_manager')
        WHERE a.account_group_id=? AND a.requisition_id=? AND a.is_primary=1`).bind(group,requisitionId).all<{assignment_role:string}>();
      const present = new Set((roles.results ?? []).map((item) => item.assignment_role));
      const hrbpUsername = String(before.hrbp_username || before.created_by || "").trim();
      if (!hrbpUsername) throw expectedHttpError("state_conflict");
      if (!present.has("recruiter") && !present.has("recruitment_lead")) throw expectedHttpError("state_conflict");
    }
    const expectedVersion = integer(input.version, Number(before.version), 1); const approved = to === "approved";
    const needsOpening = approved || to === "open";
    let profileVersionId = "";
    let profileVersion = 0;
    let openingId = "";
    let openingMode = "";
    let openingProfileVersionId = "";
    if (needsOpening) {
      let profile = approved ? null : await database.prepare("SELECT * FROM recruitment_job_profile_versions WHERE recruitment_job_profile_versions.account_group_id=?1 AND ( requisition_id=?2 AND status='published' ) ORDER BY version DESC LIMIT 1")
        .bind(group, requisitionId).first<Record<string, unknown>>();
      if (approved || !profile) {
        const current = await database.prepare("SELECT max(version) AS version FROM recruitment_job_profile_versions WHERE recruitment_job_profile_versions.account_group_id=?1 AND ( requisition_id=?2) ")
          .bind(group, requisitionId).first<{ version: number | null }>();
        profileVersion = Number(current?.version ?? 0) + 1;
        profileVersionId = id("JPV");
        profile = { id: profileVersionId };
      }
      openingProfileVersionId = String(profile?.id || "");
      const opening = await database.prepare("SELECT * FROM recruitment_openings WHERE recruitment_openings.account_group_id=?1 AND ( requisition_id=?2 ) ORDER BY created_at LIMIT 1")
        .bind(group, requisitionId).first<Record<string, unknown>>();
      openingId = String(opening?.id || id("OPEN"));
      openingMode = opening ? "update" : "insert";
    }
    const persisted = await persist("transition_requisition", {
      entityId: requisitionId, requisitionId, toStatus: to, status: to, approved: approved ? 1 : 0, expectedVersion,
      jobProfilePayload: String(before.job_profile_payload || "{}"), headcount: Number(before.headcount || 0),
      ...(profileVersionId ? { profileVersionId, profileVersion, profileStatus: "published" } : {}),
      ...(openingId ? { openingId, openingMode, openingProfileVersionId, openingTitle: before.title, openingStatus: to === "open" ? "open" : "draft" } : {}),
      incrementPositionFilled: to === "filled", closeOpenings: ["filled", "closed", "cancelled"].includes(to),
      beforeSnapshot: before, metadata: { reason: text(input.reason, 2_000) },
    });
    return { item: persisted.item ? requisitionPublic(object(persisted.item)) : null };
  }

  if (action === "assign" || action === "add_participant") {
    const requisitionId = text(input.requisitionId, 100);
    const username = await assertActiveRecruitmentUser(database, text(input.username, 80), actor);
    if (action === "assign") {
      const role = text(input.assignmentRole, 40); if (!ASSIGNMENT_ROLES.has(role)) throw expectedHttpError("invalid_request");
      const requisition = await requisitionFor(database, requisitionId, actor);
      if (!requisition) throw expectedHttpError("resource_not_found");
      const scope = await scopeFor(database, actor);
      const leadInScope = scope.elevated || Boolean(scope.leadRequisitionIds?.has(requisitionId));
      const leadAssignmentAllowed = leadInScope && (role === "recruiter" || (role === "recruitment_lead" && username.toLowerCase() === actor.username.toLowerCase()));
      if (!hasOwnerPermissions(actor.role) && !leadAssignmentAllowed) throw expectedHttpError("access_denied");
      const assignmentId = id("RAS");
      const persisted = await persist("assign", {
        entityId: assignmentId, requisitionId, username, assignmentRole: role, isPrimary: input.isPrimary ? 1 : 0,
        clearPrimary: Boolean(input.isPrimary), beforeSnapshot: {}, metadata: {},
      });
      return { item: object(persisted.item) };
    }
    if (!await canGovernRequisition(database, actor, requisitionId)) throw expectedHttpError("access_denied");
    const role = text(input.participantRole, 40); if (!PARTICIPANT_ROLES.has(role)) throw expectedHttpError("invalid_request");
    const participantId = id("RPT");
    const persisted = await persist("add_participant", {
      entityId: participantId, requisitionId, username, participantRole: role, beforeSnapshot: {}, metadata: {},
    });
    return { item: object(persisted.item) };
  }

  if (action === "unassign" || action === "remove_participant") {
    const table = action === "unassign" ? "recruitment_assignments" : "recruitment_participants";
    const entityId = text(input.id, 100);
    const before = await database.prepare(`SELECT * FROM ${table} WHERE account_group_id=? AND id=?`).bind(group,entityId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    if (action === "unassign" && !hasOwnerPermissions(actor.role)) {
      const requisition = await requisitionFor(database, String(before.requisition_id), actor);
      const scope = await scopeFor(database, actor);
      const leadInScope = Boolean(requisition && (scope.elevated || scope.leadRequisitionIds?.has(String(requisition.id))));
      const role = String(before.assignment_role);
      const mayRemove = leadInScope && (role === "recruiter" || (role === "recruitment_lead" && String(before.username).toLowerCase() === actor.username.toLowerCase()));
      if (!mayRemove) throw expectedHttpError("access_denied");
    } else if (action === "remove_participant" && !await canGovernRequisition(database, actor, String(before.requisition_id))) {
      throw expectedHttpError("access_denied");
    }
    await persist(action, { entityId, beforeSnapshot: before, afterSnapshot: {}, metadata: {} });
    return { item: { id: entityId, deleted: true } };
  }

  throw expectedHttpError("invalid_request");
}
