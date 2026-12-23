import { recruitmentTenant } from "../tenancy";
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import { canRecordOfflineResult, offlineResultLabels, type OfflineResult } from "../../../lib/recruitment/offlineResult";
import { getOfferApprovalPolicy, listOfferApprovals } from "../offerApprovals";
import { hiredEmployeeHandoff } from "../../employeeGovernance";
import { prepareDirectPositionBridge } from '../directPosition';
import { APPLICATION_LIBRARY_SOURCES, hasRecruitmentWorkbenchAccess } from "../policy";
import { identicalApplicationArgs, identicalResumeApplication } from "../identicalResumeApplication";
import {
  APPLICATION_TRANSITIONS,
  applicationFor,
  applicationPublic,
  canExecuteApplication,
  canAccessApplication,
  canExecuteRequisition,
  canManageRequisition,
  integer,
  id,
  json,
  actualArrivalDate,
  object,
  parse,
  scopeFor,
  publicRow,
  text,
} from "./core";
import type { RecruitmentActionContext } from "./actionContext";

async function existingLibraryApplication(context: RecruitmentActionContext, group: string, positionId: string, candidateId: string) {
  const {database,actor} = context;
  const row = await database.prepare(`SELECT a.*,l.position_id FROM recruitment_applications a
    JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    WHERE a.account_group_id=? AND l.position_id=? AND a.candidate_id=? AND a.deleted_at=''
    ORDER BY a.current_stage IN ('hired','rejected','withdrawn','talent_pool'),a.created_at DESC,a.id LIMIT 1`)
    .bind(group,positionId,candidateId).first<Record<string,unknown>>();
  if (!row) return null;
  if (!await canAccessApplication(database,actor,String(row.id))) throw expectedHttpError("access_denied");
  return {item:{...applicationPublic(row,String(row.updated_at)),reusedPositionApplication:true}};
}

async function existingIdenticalApplication(context: RecruitmentActionContext, group:string, candidateId:string, positionId:string, requisitionId:string) {
  const row = await context.database.prepare(identicalResumeApplication+`
    ORDER BY EXISTS(SELECT 1 FROM recruitment_interviews i WHERE i.account_group_id=a.account_group_id AND i.application_id=a.id AND i.status<>'cancelled') DESC,
      (a.current_stage NOT IN ('new','screening')) DESC,a.created_at,a.id LIMIT 1`)
    .bind(...identicalApplicationArgs(group,candidateId,positionId,requisitionId)).first<Record<string,unknown>>();
  if (!row) return null;
  if (!await canAccessApplication(context.database,context.actor,String(row.id))) throw expectedHttpError("access_denied");
  return {item:{...applicationPublic(row,String(row.updated_at)),reusedPositionApplication:true}};
}

async function prepareLibraryTransition(database: D1Database, group: string, application: Record<string, unknown>, to: string, requestedArchiveId = "") {
  const from = String(application.current_stage);
  const restoring = to === "screening" && Object.hasOwn(APPLICATION_LIBRARY_SOURCES, from);
  const libraryEntrySource = restoring ? "application_restored" : APPLICATION_LIBRARY_SOURCES[to];
  if (!libraryEntrySource) return {};
  const candidate = await database.prepare("SELECT * FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at=''")
    .bind(group, application.candidate_id).first<Record<string, unknown>>();
  if (!candidate) throw expectedHttpError("resource_not_found");
  const profile = { ...object(parse(candidate.profile_payload)), libraryEntrySource };
  const candidateUpdate = { candidateProfilePayload: json(profile), expectedCandidateVersion: Number(candidate.version), candidateStatusBefore: candidate.status };
  if (!restoring) return candidateUpdate;

  const requisition = await database.prepare("SELECT id,version,status FROM recruitment_requisitions WHERE account_group_id=? AND id=? AND deleted_at=''")
    .bind(group, application.requisition_id).first<{ id: string; version: number; status: string }>();
  if (!requisition || ["filled", "closed", "cancelled", "archived"].includes(requisition.status)) throw expectedHttpError("state_conflict");
  const positions = await database.prepare(`SELECT l.id AS link_id,l.position_id,p.version,p.status,p.deleted_at
    FROM recruitment_position_requisitions l LEFT JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
    WHERE l.account_group_id=? AND l.requisition_id=? ORDER BY l.id`)
    .bind(group, requisition.id).all<{ link_id: string; position_id: string; version: number; status: string; deleted_at: string }>();
  if (positions.results.some(position => position.deleted_at !== "" || !["active", "paused"].includes(position.status))
    || requisition.status === "position_direct" && !positions.results.length) throw expectedHttpError("state_conflict");
  const archives = await database.prepare(`SELECT id,candidate_id,source_stage,archived_at,updated_at FROM recruitment_candidate_archives
    WHERE account_group_id=? AND application_id=? AND archive_type='resume_recycle' AND status='active' ORDER BY id`)
    .bind(group, application.id).all<{ id: string; candidate_id: string; source_stage: string; archived_at: string; updated_at: string }>();
  if (archives.results.some(archive => archive.candidate_id !== application.candidate_id)
    || requestedArchiveId && !archives.results.some(archive => archive.id === requestedArchiveId)) throw expectedHttpError("state_conflict");
  return {
    ...candidateUpdate,
    restorationGuard: { requisitionId: requisition.id, requisitionVersion: requisition.version, requisitionStatus: requisition.status, positions: positions.results, archives: archives.results },
  };
}

export async function runApplicationAction(
  context: RecruitmentActionContext,
  action: "create_application" | "transition_application" | "restore_recycled_application",
  input: Record<string, unknown>,
) {
  const { actor, createdAt, database, persist } = context;
  const tenant = await recruitmentTenant(database, actor);
  const group = tenant.accountGroupId;
  if (action === "create_application") {
    const positionId=text(input.positionId,100),candidateId=text(input.candidateId,100);
    if(!candidateId)throw expectedHttpError('invalid_request');
    const bridge=positionId?await prepareDirectPositionBridge(database,actor,positionId,input.expectedPositionVersion as number|undefined,createdAt):null;
    const requisitionId = bridge?.requisitionId||text(input.requisitionId, 100);
    if (!bridge&&!await canExecuteRequisition(database, actor, requisitionId)) throw expectedHttpError("access_denied");
    const candidate = await database.prepare("SELECT id,owner_username,version,status FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, candidateId).first<{id:string;owner_username:string;version:number;status:string}>();
    if (!candidate) throw expectedHttpError("resource_not_found");
    const reuseHistory = Boolean(bridge && input.reusePositionApplication === true);
    let candidateVisibilityApplicationId='',candidateVisibilityRequisitionVersion=0;
    if(bridge){
      if(candidate.status!=='active')throw expectedHttpError('state_conflict');
      const scope=await scopeFor(database,actor);
      if(!scope.elevated&&candidate.owner_username.toLowerCase()!==actor.username.toLowerCase()){
        const linked=await database.prepare(`SELECT a.id,r.version FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at='' WHERE a.account_group_id=? AND a.candidate_id=? AND a.deleted_at=''`).bind(group,candidateId).all<{id:string;version:number}>();
        for(const app of linked.results)if(await canAccessApplication(database,actor,app.id)){candidateVisibilityApplicationId=app.id;candidateVisibilityRequisitionVersion=app.version;break;}
        if(!candidateVisibilityApplicationId)throw expectedHttpError('access_denied');
      }
    }
    const original=reuseHistory ? await existingLibraryApplication(context,group,positionId,candidateId) : null;
    if (original && !["new","screening"].includes(String(original.item.stage))) return original;
    const identical=await existingIdenticalApplication(context,group,candidateId,positionId,requisitionId);
    if (identical) return identical;
    if (original) return original;
    const applicationId = id("APP");
    const eventId = id("ASE");
    const values = {
      entityId: applicationId, applicationId, candidateId, requisitionId, source: text(input.source, 240),
      ...(bridge?{positionId,expectedPositionVersion:bridge.position.version,expectedCandidateVersion:candidate.version,candidateVisibilityApplicationId,candidateVisibilityRequisitionVersion,
        includePositionHistory:reuseHistory || input.includePositionHistory===true}:{}),
      eventId, beforeSnapshot: {}, metadata: bridge?{positionId,sourceKind:'direct_position'}:{},
    };
    try {
      const persisted = await persist("create_application", values);
      return { item: persisted.item ? applicationPublic(object(persisted.item), createdAt) : null };
    } catch (error) {
      if (error instanceof DomainError && error.status===409) {
        const concurrent=await existingIdenticalApplication(context,group,candidateId,positionId,requisitionId);
        if (concurrent) return concurrent;
      }
      if (reuseHistory && error && typeof error==="object" && "status" in error && error.status===409) {
        await prepareDirectPositionBridge(database,actor,positionId,bridge!.position.version,createdAt);
        const original = await existingLibraryApplication(context,group,positionId,candidateId);
        if (original) return original;
      }
      throw error;
    }
  }

  if (action === "transition_application") {
    const applicationId = text(input.id, 100);
    const before = await applicationFor(database, applicationId, actor); if (!before) throw expectedHttpError("resource_not_found");
    const from = String(before.current_stage); const to = text(input.toStage, 40);
    const immediateRecycle = input.immediateRecycle === true && to === "rejected" && ["new", "screening"].includes(from);
    const offline = input.recordSource === "offline";
    const mayTransition = offline || to === "hired"
      ? await canManageRequisition(database, actor, String(before.requisition_id))
      : await canExecuteApplication(database, actor, applicationId);
    if (!mayTransition || immediateRecycle && !hasRecruitmentWorkbenchAccess(tenant.effectiveRole)) {
      throw expectedHttpError("access_denied");
    }
    if (to==='accepted' && !text(input.evidence,6000)) throw expectedHttpError('invalid_request');
    if (!Object.prototype.hasOwnProperty.call(APPLICATION_TRANSITIONS, to)) throw expectedHttpError("invalid_request");
    const occurredOn = offline ? actualArrivalDate(input.occurredOn, createdAt) : "";
    const evidence = text(input.evidence, 6000);
    const eventEvidence = offline ? json({recordSource:"offline",occurredOn,evidence}) : evidence;
    if (offline && (!Object.hasOwn(offlineResultLabels, to) || !occurredOn || occurredOn !== input.occurredOn || !evidence
      || !Number.isInteger(input.version) || Number(input.version) < 1 || !text(input.idempotencyKey,160))) throw expectedHttpError("invalid_request");
    const reason = offline ? `线下补录 · ${offlineResultLabels[to as OfflineResult]} · ${occurredOn}` : text(input.reason, 2000);
    const hireDate = to === "hired" ? (occurredOn || actualArrivalDate(input.hireDate ?? input.employmentStartDate, createdAt)) : "";
    if (to === "hired" && !hireDate) throw expectedHttpError("invalid_request");
    const idempotencyKey = text(input.idempotencyKey, 160);
    const hiredResult = async () => {
      const current = await applicationFor(database, applicationId, actor);
      if (!current || current.current_stage !== "hired" || !await canManageRequisition(database, actor, String(current.requisition_id)))
        throw expectedHttpError("access_denied");
      const handoff = await hiredEmployeeHandoff({ userId: tenant.actorUserId, username: tenant.actorUsername, role: tenant.effectiveRole, accountGroup: tenant }, applicationId);
      return { item: applicationPublic(current, String(current.updated_at)), handoff };
    };
    const findReceipt = () => database.prepare("SELECT * FROM recruitment_stage_events WHERE account_group_id=? AND idempotency_key=?")
      .bind(group,idempotencyKey).first<Record<string, unknown>>();
    const replayHire = async (eventId: unknown) => {
      const receipt = await database.prepare(`SELECT json_extract(metadata,'$.hireDate') hireDate,
        json_extract(after_snapshot,'$.organizationDepartmentId') departmentId,json_extract(after_snapshot,'$.organizationPositionId') positionId,
        json_extract(after_snapshot,'$.confirmedRosterEmployeeNo') rosterNumber,json_extract(after_snapshot,'$.distinctRosterPerson') distinctPerson
        FROM recruitment_audit_events WHERE account_group_id=? AND action='transition_application' AND entity_id=? AND json_extract(metadata,'$.eventId')=?`)
        .bind(group,applicationId,eventId).first<{hireDate:string|null;departmentId:string|null;positionId:string|null;rosterNumber:string|null;distinctPerson:number|null}>();
      if (receipt && (receipt.hireDate && receipt.hireDate !== hireDate
        || (receipt.departmentId || "") !== text(input.organizationDepartmentId,128)
        || (receipt.positionId || "") !== text(input.organizationPositionId,128)
        || (receipt.rosterNumber || "") !== text(input.confirmedRosterEmployeeNo,80)
        || Boolean(receipt.distinctPerson) !== (input.distinctRosterPerson === true))) throw expectedHttpError("state_conflict");
      return hiredResult();
    };
    const checkReceipt = (existing: Record<string, unknown>) => {
      if (existing.application_id !== applicationId || existing.to_stage !== to || offline && (existing.reason !== reason || existing.evidence !== eventEvidence))
        throw expectedHttpError("state_conflict");
    };
    if (idempotencyKey) {
      const existing = await findReceipt();
      if (existing) {
        checkReceipt(existing);
        return to === "hired" ? replayHire(existing.id) : { item: publicRow(existing) };
      }
    }
    // A committed transition may be retried after the application has moved on.
    // Authorize and validate its tenant-bound receipt before checking a new transition.
    if (offline ? !canRecordOfflineResult(from, to) : !APPLICATION_TRANSITIONS[from]?.includes(to)) throw expectedHttpError("state_conflict");
    const expectedVersion = integer(input.version, Number(before.version), 1);
    const eventId = id(offline ? "ASE-OFFLINE" : "ASE");
    const libraryTransition = await prepareLibraryTransition(database, group, before, to, text(input.archiveId, 100));
    let approvalId = text(input.approvalId, 200), expectedApprovalVersion = Number(input.expectedApprovalVersion);
    if (offline && to === "offer" && (await getOfferApprovalPolicy(database, tenant)).enforcementEnabledAt) {
      const approval = (await listOfferApprovals(database, tenant, applicationId)).find(item => item.canRecordSent);
      if (!approval) throw new DomainError({code:"OFFER_APPROVAL_REQUIRED",status:409,
        publicMessage:"本企业已启用录用审批。请先核对这份通知书对应的有效审批。",reasonCode:"offer_approval_required"});
      const approvalDay = await database.prepare("SELECT date(decided_at, '+8 hours') AS approval_day FROM forge_approvals WHERE account_group_id=? AND id=? AND status='approved'")
        .bind(group,approval.id).first<string>("approval_day");
      if (!approvalDay || occurredOn < approvalDay) throw new DomainError({code:"OFFER_DATE_BEFORE_APPROVAL",status:409,
        publicMessage:"发送日期早于当前审批通过日期，请核对实际发送记录和对应审批。",reasonCode:"offer_date_before_approval"});
      approvalId = approval.id;
      expectedApprovalVersion = approval.version;
    }
    const persistTransition = () => persist("transition_application", {
      entityId: applicationId, applicationId, candidateId: before.candidate_id, fromStage: from, toStage: to,
      approvalId, expectedApprovalVersion, sentAt: offline && to === "offer" ? occurredOn + "T00:00:00+08:00" : input.sentAt,
      legacyOfferEventId:text(input.legacyOfferEventId,100),
      reason, evidence:eventEvidence, ...(offline ? {recordSource:"offline", occurredOn} : {}), idempotencyKey, expectedVersion, eventId,
      applicationStatus: ["hired", "rejected", "withdrawn"].includes(to) ? "closed" : "active",
      ...(immediateRecycle ? { recycleArchiveId: id("ARC"), recycleReason: reason || "简历筛选不通过，直接进入淘汰库" } : {}),
      ...(to === "hired" ? { acknowledgeIncompleteBgCheck:input.acknowledgeIncompleteBgCheck === true, bgCheckOverrideReason:input.bgCheckOverrideReason ?? input.overrideReason, organizationDepartmentId: text(input.organizationDepartmentId, 128), organizationPositionId: text(input.organizationPositionId, 128),
        confirmedRosterEmployeeNo:text(input.confirmedRosterEmployeeNo,80), distinctRosterPerson:input.distinctRosterPerson === true } : {}),
      ...libraryTransition, beforeSnapshot: before, metadata: { eventId, ...(hireDate ? { hireDate } : {}) },
    });
    if (to === "hired") {
      try { await persistTransition(); }
      catch (cause) {
        const retry = idempotencyKey ? await findReceipt() : null;
        if (!retry) throw cause;
        checkReceipt(retry);
        return replayHire(retry.id);
      }
      return hiredResult();
    }
    const persisted = await persistTransition();
    return { item: persisted.item ? applicationPublic(object(persisted.item), createdAt) : null };
  }

  if (action === "restore_recycled_application") {
    const archiveId = text(input.id, 100);
    const before = await database.prepare("SELECT * FROM recruitment_candidate_archives WHERE recruitment_candidate_archives.account_group_id=?1 AND ( id=?2 AND archive_type='resume_recycle' AND status='active') ").bind(group, archiveId).first<Record<string, unknown>>();
    if (!before) throw expectedHttpError("resource_not_found");
    const applicationId = String(before.application_id);
    if (!await canExecuteApplication(database, actor, applicationId)) throw expectedHttpError("access_denied");
    const application = await applicationFor(database, applicationId, actor);
    if (!application || before.candidate_id !== application.candidate_id || !["rejected", "withdrawn"].includes(String(application.current_stage))) throw expectedHttpError("state_conflict");
    return runApplicationAction(context, "transition_application", {
      id: applicationId, archiveId, toStage: "screening", version: input.version ?? application.version,
      idempotencyKey: input.idempotencyKey, reason: "从简历回收站人工复位，重新进入简历筛选",
    });
  }

  throw expectedHttpError("invalid_request");
}
