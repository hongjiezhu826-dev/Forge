import { recruitmentTenant } from "../tenancy";
import { hasCapability } from "../../../app/auth/capabilities";
import { canAccessRecruitmentAiRun } from "../../../features/ai/recruitmentRunAccess";
import { hasRecruitmentWorkbenchAccess, hasRecruitmentWorkbenchAccessWithDb } from '../policy';
import { RECRUITMENT_RECYCLE_RETENTION_DAYS } from "../../../app/recruitment/recyclePolicy";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { parseOfferValues } from "../../../lib/validation/runtimeSchemas";
import type { TenantScope } from "../../accountGroupTypes";
import type { RecruitmentPersistenceAction } from "../repository";
import {
  applicationFor,
  array,
  canEditRequisition,
  canExecuteApplication,
  canMaintainPosition,
  canManageRequisition,
  candidatePublic,
  id,
  json,
  object,
  parse,
  positionFor,
  positionPublic,
  requisitionFor,
  text,
  type RecruitmentActor,
} from "./core";

type Row = Record<string, unknown>;

export type OfferRecycleSnapshot = {
  entity: Row;
  backgroundChecks: Row[];
  applicationId: string;
  candidateName: string;
  positionTitle: string;
  companyName: string;
  businessUnit: string;
  department: string;
  revertedApplicationStage: boolean;
  applicationVersionBeforeDelete: number;
  applicationVersionAfterDelete: number;
};

async function offerApplication(database: D1Database, group: string, offer: Row) {
  const application = await database.prepare(`SELECT a.current_stage,a.status,a.version,a.requisition_id,
    c.name AS candidate_name,r.title AS position_title,r.business_unit,r.department
    FROM recruitment_applications a
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=? AND c.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE a.account_group_id=? AND a.id=? AND a.deleted_at=''`).bind(offer.candidate_id, group, offer.application_id).first<Row>();
  if (!application) throw expectedHttpError("resource_not_found");
  return application;
}

async function assertOfferOperator(database: D1Database, actor: RecruitmentActor, scope: TenantScope, offer: Row) {
  const canOperateOffer = scope.platformRole === "platform_owner" || scope.effectiveRole === "hr_specialist" || scope.effectiveRole === "recruitment_specialist"
    || hasCapability(scope.effectiveRole, "recruitment.offer.handoverOperate") || String(offer.issuer_user_id) === scope.actorUserId;
  if (!canOperateOffer || !await canExecuteApplication(database, actor, String(offer.application_id))) {
    throw expectedHttpError("access_denied");
  }
}

/** @deprecated Import from app/recruitment/recyclePolicy in new callers. */
export const RECYCLE_RETENTION_DAYS = RECRUITMENT_RECYCLE_RETENTION_DAYS;

export type RecruitmentRecyclePurgeInput = {
  recycleId: string;
  confirmed: boolean;
};

function assertConfirmedPurge(recycle: Row, input: RecruitmentRecyclePurgeInput, purgedAt: string) {
  if (!input.confirmed || !Number.isFinite(Date.parse(String(recycle.deleted_at))) || !Number.isFinite(Date.parse(purgedAt))) {
    throw expectedHttpError("state_conflict");
  }
}
export type RecruitmentActionPersistence = (
  action: RecruitmentPersistenceAction,
  input: Row,
  auditId?: string,
) => Promise<Row>;

export async function purgeRecruitmentRecycleItem(
  database: D1Database,
  actor: RecruitmentActor,
  input: RecruitmentRecyclePurgeInput,
  purgedAt: string,
  persist: (action: RecruitmentPersistenceAction, input: Record<string, unknown>, auditId?: string) => Promise<Record<string, unknown>>,
) {

  const scope = await recruitmentTenant(database, actor);
  const group = scope.accountGroupId;
  const recycle = await database.prepare("SELECT * FROM recruitment_recycle_items WHERE recruitment_recycle_items.account_group_id=?1 AND ( id=?2 AND status='active') ")
    .bind(group,input.recycleId).first<Record<string, unknown>>();
  if (!recycle) throw expectedHttpError("resource_not_found");
  const entityType = String(recycle.entity_type);
  const entityId = String(recycle.entity_id);

  if (entityType === "offer") {
    if (!hasRecruitmentWorkbenchAccess(scope.effectiveRole)) throw expectedHttpError("access_denied");
    assertConfirmedPurge(recycle, input, purgedAt);
    await persist("purge_recycle_item", {
      entityId, recycleId: input.recycleId, entityType, recycleDeletedAt: recycle.deleted_at,
      afterSnapshot: { purged: true }, metadata: { purgedAt, manualPurge: true },
    });
    return { id: input.recycleId, entityType, purged: true, cleanupPending: false };
  }

  if (entityType === "candidate") {
    const current = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<Record<string, unknown>>();
    if (!current) throw expectedHttpError("resource_not_found");
    if (!await hasRecruitmentWorkbenchAccessWithDb(database,await recruitmentTenant(database,actor)) && String(current.owner_username).toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
    if (!String(current.deleted_at || "")) throw expectedHttpError("state_conflict");
    assertConfirmedPurge(recycle, input, purgedAt);
    const documentRows = await database.prepare(`SELECT object_key FROM recruitment_documents
      WHERE recruitment_documents.account_group_id=?1 AND ( (entity_type='candidate' AND entity_id=?2)
         OR (entity_type='application' AND entity_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?3) ))
         OR (entity_type='interview' AND entity_id IN (SELECT id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?4) )) ))) `)
      .bind(group,entityId, entityId, entityId).all<{ object_key: string }>();
    const objectKeys = [...new Set((documentRows.results ?? []).map((row) => String(row.object_key || "")).filter(Boolean))];
    await persist("purge_recycle_item", {
      entityId, recycleId: input.recycleId, entityType, recycleDeletedAt: recycle.deleted_at, beforeSnapshot: current, afterSnapshot: { purged: true }, metadata: { purgedAt, manualPurge: true },
    });
    return { id: input.recycleId, entityType, purged: true, cleanupPending: objectKeys.length > 0 };
  }

  if (entityType === "position") {
    const current = await database.prepare("SELECT * FROM recruitment_positions WHERE recruitment_positions.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<Record<string, unknown>>();
    if (!current) throw expectedHttpError("resource_not_found");
    const businessUnit = String(current.business_unit || "");
    if (!await canMaintainPosition(database, actor, businessUnit)) throw expectedHttpError("access_denied");
    if (!String(current.deleted_at || "")) throw expectedHttpError("state_conflict");
    assertConfirmedPurge(recycle, input, purgedAt);
    await persist("purge_recycle_item", {
      entityId, recycleId: input.recycleId, entityType, recycleDeletedAt: recycle.deleted_at, beforeSnapshot: current, afterSnapshot: { purged: true }, metadata: { purgedAt, manualPurge: true },
    });
    return { id: input.recycleId, entityType, purged: true, cleanupPending: false };
  }

  throw expectedHttpError("invalid_request");
}

export async function restoreRecruitmentRecycleItem(
  database: D1Database,
  actor: RecruitmentActor,
  input: Record<string, unknown>,
  persist: RecruitmentActionPersistence,
) {

  const scope = await recruitmentTenant(database, actor);
  const group = scope.accountGroupId;
    const recycleId = text(input.id, 100);
    const recycle = await database.prepare("SELECT * FROM recruitment_recycle_items WHERE recruitment_recycle_items.account_group_id=?1 AND ( id=?2 AND status='active') ")
      .bind(group,recycleId).first<Record<string, unknown>>();
    if (!recycle) throw expectedHttpError("resource_not_found");
    const entityType = String(recycle.entity_type);
    const entityId = String(recycle.entity_id);
    if (entityType === "offer") {
      const snapshot = JSON.parse(String(recycle.snapshot_payload)) as OfferRecycleSnapshot;
      const { entity, applicationId, backgroundChecks } = snapshot;
      const application = await offerApplication(database, group, entity);
      await assertOfferOperator(database, actor, scope, entity);
      const activeOffer = !["revoked", "rejected", "declined"].includes(String(entity.status));
      const conflictingOffer = await database.prepare(`SELECT 1 FROM recruitment_offer_deliveries
        WHERE (account_group_id=? AND (id=? OR (?=1 AND application_id=? AND status NOT IN ('revoked','rejected','declined'))))
        OR (token_hash<>'' AND token_hash=?) LIMIT 1`).bind(group, entityId, Number(activeOffer), applicationId, entity.token_hash).first();
      if (conflictingOffer) throw expectedHttpError("state_conflict");
      for (const check of backgroundChecks) {
        const conflict = await database.prepare("SELECT 1 FROM recruitment_background_checks WHERE (account_group_id=? AND id=?) OR token_hash=? LIMIT 1")
          .bind(group, check.id, check.token_hash).first();
        if (conflict) throw expectedHttpError("state_conflict");
      }
      const restoreApplicationStage = snapshot.revertedApplicationStage && application.current_stage === "offer"
        && application.status === "active" && Number(application.version) === snapshot.applicationVersionAfterDelete;
      await persist("restore_recycle_item", {
        entityId, recycleId, entityType, recycleDeletedAt: recycle.deleted_at, applicationId,
        candidateId: entity.candidate_id, requisitionId: application.requisition_id,
        snapshotPayload: snapshot, restoreApplicationStage,
        afterSnapshot: { restored: true, restoreApplicationStage }, metadata: { recycleId },
      });
      return { item: { id: entityId, entityType, restored: true } };
    }
    const snapshot = object(parse(recycle.snapshot_payload));
    const entity = object(snapshot.entity);
    if (entityType === "candidate") {
      const current = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<Record<string, unknown>>();
      if (!current) throw expectedHttpError("resource_not_found");
      if (!await hasRecruitmentWorkbenchAccessWithDb(database,await recruitmentTenant(database,actor)) && String(current.owner_username).toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
      if (!String(current.deleted_at || "")) throw expectedHttpError("state_conflict");
      const applications = array(snapshot.applications).map(object);
      const persisted = await persist("restore_recycle_item", {
        entityId, recycleId, entityType, recycleDeletedAt: recycle.deleted_at, restoredStatus: text(entity.status, 40) || "active",
        applications: applications.map((application) => ({ id: application.id, status: text(application.status, 40) || "active" })),
        beforeSnapshot: current, metadata: { recycleId },
      });
      return { item: persisted.item ? candidatePublic(object(persisted.item)) : null };
    }
    if (entityType === "position") {
      const current = await database.prepare("SELECT * FROM recruitment_positions WHERE recruitment_positions.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<Record<string, unknown>>();
      if (!current) throw expectedHttpError("resource_not_found");
      const businessUnit = String(current.business_unit || "");
      if (!await canMaintainPosition(database, actor, businessUnit)) throw expectedHttpError("access_denied");
      if (!String(current.deleted_at || "")) throw expectedHttpError("state_conflict");
      const persisted = await persist("restore_recycle_item", {
        entityId, recycleId, entityType, recycleDeletedAt: recycle.deleted_at, restoredStatus: text(entity.status, 40) || "active",
        beforeSnapshot: current, metadata: { recycleId },
      });
      return { item: persisted.item ? positionPublic(object(persisted.item)) : null };
    }
    throw expectedHttpError("invalid_request");
}
export async function canAccessAnalysis(database: D1Database, actor: RecruitmentActor, row: Row) {
  const scope = await recruitmentTenant(database, actor);
  return canAccessRecruitmentAiRun(database, actor, { id: "source-check", account_group_id: scope.accountGroupId, ...row });
}

/** Mutation always checks the selected enterprise and canonical source, including for Owner. */
export async function canWriteAnalysis(database: D1Database, actor: RecruitmentActor, row: Row) {
  const scope = await recruitmentTenant(database, actor);
  return canAccessRecruitmentAiRun(database, actor, { id: "source-check", account_group_id: scope.accountGroupId, ...row }, true);
}

export async function softDelete(
  database: D1Database,
  actor: RecruitmentActor,
  action: string,
  entityId: string,
  createdAt: string,
  persist: (action: RecruitmentPersistenceAction, input: Record<string, unknown>, auditId?: string) => Promise<Record<string, unknown>>,
  getDocument: (actor: RecruitmentActor, documentId: string) => Promise<{ row: Row } | null>,
) {

  const scope = await recruitmentTenant(database, actor);
  const group = scope.accountGroupId;
  if (action === "delete_offer_delivery") {
    const before = await database.prepare("SELECT * FROM recruitment_offer_deliveries WHERE account_group_id=? AND id=?").bind(group, entityId).first<Row>();
    if (!before) throw expectedHttpError("resource_not_found");
    const applicationId = String(before.application_id);
    const application = await offerApplication(database, group, before);
    await assertOfferOperator(database, actor, scope, before);
    if (before.status === "sending" || application.current_stage === "hired") throw expectedHttpError("state_conflict");
    const { results: backgroundChecks } = await database.prepare("SELECT * FROM recruitment_background_checks WHERE account_group_id=? AND offer_id=?")
      .bind(group, entityId).all<Row>();
    if (backgroundChecks.some((check) => check.status === "sending")) throw expectedHttpError("state_conflict");
    const revertApplicationStage = application.current_stage === "accepted" && application.status === "active"
      && !await database.prepare("SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=? AND application_id=? AND id<>? AND status='accepted'")
        .bind(group, applicationId, entityId).first();
    const applicationVersion = Number(application.version);
    const snapshotPayload: OfferRecycleSnapshot = {
      entity: before, backgroundChecks, applicationId,
      candidateName: String(application.candidate_name), positionTitle: String(application.position_title),
      companyName: parseOfferValues(before.values_json).companyName ?? "",
      businessUnit: String(application.business_unit), department: String(application.department),
      revertedApplicationStage: revertApplicationStage, applicationVersionBeforeDelete: applicationVersion,
      applicationVersionAfterDelete: applicationVersion + Number(revertApplicationStage),
    };
    const recycleId = id("RRI");
    await persist("delete_offer_delivery", {
      entityId, recycleId, applicationId, candidateId: before.candidate_id, requisitionId: application.requisition_id,
      title: `录用通知书 · ${snapshotPayload.candidateName}`, snapshotPayload,
      beforeSnapshot: { status: before.status, version: before.version },
      afterSnapshot: { recycled: true, revertedApplicationStage: revertApplicationStage }, metadata: { recycleId },
    });
  } else if (action === "delete_requisition") {
    if (!await canEditRequisition(database, actor, entityId)) throw expectedHttpError("access_denied");
    const before = await requisitionFor(database, entityId, actor); if (!before) throw expectedHttpError("resource_not_found");
    const active = await database.prepare("SELECT count(*) AS count FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( requisition_id=?2 AND deleted_at='' AND status='active') ").bind(group,entityId).first<{ count: number }>();
    if (Number(active?.count ?? 0) > 0) throw expectedHttpError("state_conflict");
    await persist("delete_requisition", {
      entityId, requisitionId: entityId, beforeSnapshot: before, afterSnapshot: { ...before, deleted_at: createdAt }, metadata: {},
    });
  } else if (action === "delete_position") {
    const before = await positionFor(database, entityId, actor);
    if (!before) throw expectedHttpError("resource_not_found");
    if (!await canMaintainPosition(database, actor, String(before.business_unit))) throw expectedHttpError("access_denied");
    const recycleId = id("RRI");
    await persist("delete_position", {
      entityId, positionId: entityId, recycleId, title: String(before.title || "待确认岗位"),
      snapshotPayload: json({ entity: before }), beforeSnapshot: before, afterSnapshot: { ...before, deleted_at: createdAt }, metadata: { recycleId },
    });
  } else if (action === "delete_candidate") {
    const before = await database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group,entityId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    if (!await hasRecruitmentWorkbenchAccessWithDb(database,await recruitmentTenant(database,actor)) && String(before.owner_username).toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
    const active = await database.prepare("SELECT count(*) AS count FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2 AND deleted_at='' AND status='active') ").bind(group,entityId).first<{ count: number }>();
    if (Number(active?.count ?? 0) > 0) throw expectedHttpError("state_conflict");
    const applications = await database.prepare(`SELECT a.*,COALESCE(r.title,'') AS requisition_title
      FROM recruitment_applications a
      LEFT JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
      WHERE a.account_group_id=?1 AND ( a.candidate_id=?2 AND a.deleted_at=''
      ) ORDER BY a.updated_at DESC,a.created_at DESC`).bind(group,entityId).all<Record<string, unknown>>();
    const recycleId = id("RRI");
    await persist("delete_candidate", {
      entityId, candidateId: entityId, recycleId, title: String(before.name || "待识别候选人"),
      snapshotPayload: json({ entity: before, applications: applications.results ?? [] }),
      beforeSnapshot: before, afterSnapshot: { ...before, deleted_at: createdAt }, metadata: { recycleId },
    });
  } else if (action === "delete_application") {
    const before = await applicationFor(database, entityId, actor); if (!before) throw expectedHttpError("resource_not_found");
    if (!await canManageRequisition(database, actor, String(before.requisition_id))) throw expectedHttpError("access_denied");
    await persist("delete_application", {
      entityId, applicationId: entityId, beforeSnapshot: before, afterSnapshot: { ...before, deleted_at: createdAt }, metadata: {},
    });
  } else if (action === "delete_interview") {
    const before = await database.prepare("SELECT * FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group,entityId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    if (!await canExecuteApplication(database, actor, String(before.application_id))) throw expectedHttpError("access_denied");
    await persist("delete_interview", {
      entityId, interviewId: entityId, beforeSnapshot: before, afterSnapshot: { ...before, status: "cancelled" }, metadata: {},
    });
  } else {
    const current = await getDocument(actor, entityId); if (!current) throw expectedHttpError("resource_not_found");
    if (!await hasRecruitmentWorkbenchAccessWithDb(database,await recruitmentTenant(database,actor)) && String(current.row.uploaded_by).toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
    return persist("delete_document", {
      entityId, documentId: entityId, documentEntityType: current.row.entity_type, documentEntityId: current.row.entity_id,
      objectKey: current.row.object_key, beforeSnapshot: current.row, afterSnapshot: { ...current.row, deleted_at: createdAt }, metadata: {},
    });
  }
  return { id: entityId, deleted: true };
}
