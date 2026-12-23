import { recruitmentTenant } from "../tenancy";
import { hasRecruitmentWorkbenchAccess } from "../policy";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import {
  candidatePublic,
  canExecuteApplication,
  decimal,
  id,
  integer,
  json,
  object,
  parse,
  scopeFor,
  text,
} from "./core";
import type { RecruitmentActionContext } from "./actionContext";

export async function runCandidateAction(
  context: RecruitmentActionContext,
  action: "create_candidate" | "update_candidate" | "set_candidate_position_link" | "promote_candidate" | "archive_candidate",
  input: Record<string, unknown>,
) {
  const { actor, database, persist } = context;
  const tenant = await recruitmentTenant(database, actor);
  const group = tenant.accountGroupId;
  if (action === "set_candidate_position_link") {
    if (!hasRecruitmentWorkbenchAccess(tenant.effectiveRole)) throw expectedHttpError("access_denied");
    const candidateId = text(input.candidateId, 100), positionId = text(input.positionId, 100);
    const { linked, expectedPositionVersion } = input;
    if (!candidateId || !positionId || typeof linked !== "boolean" || !Number.isInteger(expectedPositionVersion)) throw expectedHttpError("invalid_request");
    const candidate = await database.prepare("SELECT status,version,profile_payload FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(group, candidateId).first<{status:string;version:number;profile_payload:string}>();
    const position = await database.prepare("SELECT status,version FROM recruitment_positions WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(group, positionId).first<{status:string;version:number}>();
    if (!candidate || !position) throw expectedHttpError("resource_not_found");
    const profile = JSON.parse(candidate.profile_payload) as {positionCategoryIds?: string[]; intakeReview?: { status:string; identityStatus?:string }};
    const review = profile.intakeReview;
    if (candidate.status !== "active" || (review?.status === "pending_review" && review.identityStatus !== "distinct")
      || position.version !== expectedPositionVersion || (linked && !["active", "paused"].includes(position.status))) throw expectedHttpError("state_conflict");
    const current = profile.positionCategoryIds ?? [];
    const item = {candidateId, positionId, linked};
    if (current.includes(positionId) === linked) return {item};
    const positionCategoryIds = linked ? [positionId, ...current] : current.filter(id => id !== positionId);
    await persist(action, {
      entityId: candidateId, ...item, positionCategoryIds, expectedPositionVersion, expectedVersion: candidate.version,
      beforeSnapshot: {positionCategoryIds: current}, afterSnapshot: {positionCategoryIds}, metadata: {positionId, linked},
    });
    return {item};
  }
  if (action === "create_candidate") {
    const scope = await scopeFor(database, actor); if (!scope.elevated && !scope.memberships.length) throw expectedHttpError("access_denied");
    const name = text(input.name, 160); if (!name) throw expectedHttpError("invalid_request");
    const candidateId = id("CAN");
    const profile = object(input.profilePayload);
    if ("positionCategoryIds" in profile) throw expectedHttpError("invalid_request");
    const candidateStatus = input.status === "pending_review" ? "pending_review" : "active";
    if (input.school !== undefined) profile.school = text(input.school, 240);
    if (input.major !== undefined) profile.major = text(input.major, 240);
    if (input.skills !== undefined) profile.skills = Array.isArray(input.skills) ? input.skills.map(value => text(value,240)).filter(Boolean) : [];
    if (input.resumeText !== undefined) profile.resumeText = text(input.resumeText, 120_000);
    if (input.source !== undefined) profile.source = text(input.source, 240);
    const persisted = await persist("create_candidate", {
      entityId: candidateId, candidateId, name, email: text(input.email, 320), phone: text(input.phone, 80),
      currentTitle: text(input.currentTitle, 240), experienceYears: input.experienceYears === null || input.experienceYears === undefined ? null : decimal(input.experienceYears, 0, 0, 80, 1),
      education: text(input.education, 240), location: text(input.location, 240), summary: text(input.summary, 6_000),
      profilePayload: json(profile), candidateStatus, beforeSnapshot: {}, metadata: {},
    });
    return { item: persisted.item ? candidatePublic(object(persisted.item)) : null };
  }

  if (action === "promote_candidate" || action === "archive_candidate") {
    const candidateId = text(input.id, 100);
    const before = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, candidateId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    const scope = await scopeFor(database, actor);
    if (!scope.elevated) {
      const linked = await database.prepare("SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2 AND deleted_at='' ) ").bind(group, candidateId).all<{ id: string }>();
      if (!(await Promise.all((linked.results ?? []).map((item) => canExecuteApplication(database, actor, item.id)))).some(Boolean)) throw expectedHttpError("access_denied");
    }
    const status = action === "promote_candidate" ? "active" : "archived";
    const profile = object(parse(before.profile_payload));
    if (action === "promote_candidate" && (object(profile.intakeReview).status === "pending_review" && object(profile.intakeReview).identityStatus !== "distinct")) throw expectedHttpError("state_conflict");
    if (action === "promote_candidate") profile.libraryEntrySource = "manual_talent_pool";
    const persisted = await persist(action, {
      entityId: candidateId, candidateId, expectedVersion: Number(before.version), profilePayload: json(profile), status, beforeSnapshot: before, metadata: {},
    });
    return { item: persisted.item ? candidatePublic(object(persisted.item)) : null };
  }

  if (action === "update_candidate") {
    const candidateId = text(input.id, 100); const before = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, candidateId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    const scope = await scopeFor(database, actor);
    if (!scope.elevated) {
      const linked = await database.prepare("SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2 AND deleted_at='' ) ").bind(group, candidateId).all<{ id: string }>();
      if (!(await Promise.all((linked.results ?? []).map((item) => canExecuteApplication(database, actor, item.id)))).some(Boolean)) throw expectedHttpError("access_denied");
    }
    const expectedVersion = integer(input.version, Number(before.version), 1);
    const originalProfile = object(parse(before.profile_payload));
    if ((object(originalProfile.intakeReview).status === "pending_review" && object(originalProfile.intakeReview).identityStatus !== "distinct") && input.profilePayload !== undefined) throw expectedHttpError("state_conflict");
    const profile = input.profilePayload !== undefined ? {...object(input.profilePayload)} : {...originalProfile};
    // Intake records and position categories are maintained by their own actions.
    // A normal profile editor may send a partial or older snapshot.
    if (input.profilePayload !== undefined) {
      for (const key of ["externalRegistration", "externalRegistrationHistory", "externalRegistrationSubmittedAt", "intakeReview", "intakePositionTasks", "intakeMergedInto", "positionCategoryIds"]) {
        if (key in originalProfile) profile[key] = originalProfile[key];
        else delete profile[key];
      }
      if (originalProfile.libraryEntrySource === "external_registration") profile.libraryEntrySource = originalProfile.libraryEntrySource;
    }
    if (input.school !== undefined) profile.school = text(input.school, 240);
    if (input.major !== undefined) profile.major = text(input.major, 240);
    if (input.skills !== undefined) profile.skills = Array.isArray(input.skills) ? input.skills.map(value => text(value,240)).filter(Boolean) : [];
    if (input.resumeText !== undefined) profile.resumeText = text(input.resumeText, 120_000);
    if (input.source !== undefined) profile.source = text(input.source, 240);
    const persisted = await persist("update_candidate", {
      entityId: candidateId, candidateId, expectedVersion,
      name: text(input.name, 160) || before.name,
      email: input.email !== undefined ? text(input.email, 320) : before.email,
      phone: input.phone !== undefined ? text(input.phone, 80) : before.phone,
      currentTitle: input.currentTitle !== undefined ? text(input.currentTitle, 240) : before.current_title,
      experienceYears: input.experienceYears === null ? null : input.experienceYears !== undefined ? decimal(input.experienceYears, 0, 0, 80, 1) : before.experience_years,
      education: input.education !== undefined ? text(input.education, 240) : before.education,
      location: input.location !== undefined ? text(input.location, 240) : before.location,
      summary: input.summary !== undefined ? text(input.summary, 6_000) : before.summary,
      profilePayload: json(profile), beforeSnapshot: before, metadata: {},
    });
    return { item: persisted.item ? candidatePublic(object(persisted.item)) : null };
  }

  throw expectedHttpError("invalid_request");
}
