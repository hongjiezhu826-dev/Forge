import { getTableColumns, getTableName } from "drizzle-orm";
import { prepareTenantUserSummaryInvalidation } from "../../userSummaryInvalidation";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import type { TenantScope } from "../../accountGroupTypes";
import { revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import { runTenantTransaction, tenantTransactionCheck } from "../../tenantTransactions";
import { recruitmentMutationChecks } from "./mutationChecks";
import { prepareHireReview } from '../hireBackgroundCheck';
import { prepareHiredEmployeeProjection } from "../../employee/hiredProjection";
import { prepareRecruitmentCandidatePurge } from "./purgeGuards";
import { publicRecruitmentRow } from "../mappers";
import { offerTransitionGuard } from '../offerApprovals';
import { prepareDirectPositionBridge, noActivePositionApplication } from '../directPosition';
import { refreshCandidateIdentityKeys } from "../candidateIdentityKeys";
import { buildCandidateWorkExperienceStatements } from "../candidateWorkExperiences";
import { talentContactAllowedCheck } from "../../talentContactPolicies";
import { recruitmentBackgroundChecks, recruitmentOfferDeliveries } from "../../schema/recruitment";
import type { OfferRecycleSnapshot } from "./recycle";
import type {
  RecruitmentDecisionMutation,
  RecruitmentDecisionMutationResult,
  RecruitmentPersistenceCommand,
} from "../repository";

function string(input: Record<string, unknown>, key: string, fallback = "") {
  const value = input[key];
  return value === undefined || value === null ? fallback : String(value);
}

function number(input: Record<string, unknown>, key: string, fallback = 0) {
  const value = Number(input[key]);
  return Number.isFinite(value) ? value : fallback;
}

function serialized(value: unknown, fallback = "{}") {
  return typeof value === "string" ? value : value === undefined ? fallback : JSON.stringify(value);
}

const AUDIT_SQL = "INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)";

function insertOfferSnapshot(database: D1Database, table: typeof recruitmentOfferDeliveries | typeof recruitmentBackgroundChecks, row: Record<string, unknown>) {
  const columns = Object.values(getTableColumns(table)).map((column) => column.name);
  return database.prepare(`INSERT INTO ${getTableName(table)} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`)
    .bind(...columns.map((column) => row[column]));
}

export function createRecruitmentActionExecutor(
  database: D1Database,
  executeDecisionMutation: (input: RecruitmentDecisionMutation) => Promise<RecruitmentDecisionMutationResult>,
  scope: TenantScope,
) {
  const group = scope.accountGroupId;
  function auditStatement(command: RecruitmentPersistenceCommand, entityType: string, entityId: string, action: string = command.action, auditId = command.auditId) {
    return database.prepare(AUDIT_SQL).bind(group,
      auditId, command.actorUsername, action, entityType, entityId,
      serialized(command.input.beforeSnapshot), serialized(command.input.afterSnapshot), serialized(command.input.metadata), command.occurredAt,
    );
  }

  function changeRecycledOfferStage(command: RecruitmentPersistenceCommand, snapshot: OfferRecycleSnapshot, to: "offer" | "accepted", reason: string) {
    const from = to === "offer" ? "accepted" : "offer";
    const expectedVersion = to === "offer" ? snapshot.applicationVersionBeforeDelete : snapshot.applicationVersionAfterDelete;
    const evidence = JSON.stringify({ offerDeliveryId: snapshot.entity.id, recycleId: command.input.recycleId });
    return [
      database.prepare(`UPDATE recruitment_applications SET current_stage=?,version=version+1,updated_at=?
        WHERE account_group_id=? AND id=? AND version=? AND current_stage=? AND status='active' AND deleted_at=''`)
        .bind(to, command.occurredAt, group, snapshot.applicationId, expectedVersion, from),
      database.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(group, command.auditId, snapshot.applicationId, from, to, reason, evidence,
        command.actorUsername, `native-offer:${snapshot.entity.id}:${command.auditId}`, command.occurredAt),
    ];
  }

  type PersistenceBoundary = {
    statements: D1PreparedStatement[];
    kind: "run" | "batch";
    changedIndex?: number;
  };

  function rawRequisition(id: string) {
    return database.prepare(`SELECT r.*,
      COALESCE((SELECT l.position_id FROM recruitment_position_requisitions l WHERE l.account_group_id=?1 AND ( l.requisition_id=r.id ) LIMIT 1),'') AS position_id
      FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND ( r.id=?2 AND r.deleted_at='') `).bind(group, id).first<Record<string, unknown>>();
  }

  function rawPosition(id: string) {
    return database.prepare(`SELECT p.*,
      COALESCE((SELECT SUM(r.headcount) FROM recruitment_position_requisitions l
        INNER JOIN recruitment_requisitions r ON r.id=l.requisition_id AND r.deleted_at=''
        WHERE l.account_group_id=?1 AND r.account_group_id=?1 AND ( l.position_id=p.id AND r.status NOT IN ('filled','staffed','closed','cancelled','rejected')) ),0) AS reserved_headcount
      FROM recruitment_positions p WHERE p.account_group_id=?1 AND ( p.id=?2 AND p.deleted_at='') `).bind(group, id).first<Record<string, unknown>>();
  }

  async function executeAction(command: RecruitmentPersistenceCommand) {
    await revalidateTenantScope(database, scope);
    if (command.actorUsername.toLowerCase() !== scope.actorUsername.toLowerCase()) throw new Error("recruitment_actor_mismatch");
    const input = command.input;
    const entityId = string(input, "entityId", string(input, "id"));
    if (command.action === "delete_document") {
      const { createBoundRecruitmentDocumentPersistence } = await import("./legacy");
      return createBoundRecruitmentDocumentPersistence(database, command.occurredAt, () => crypto.randomUUID())
        .deleteRecruitmentDocument({ username: scope.actorUsername, userId: scope.actorUserId,
          role: scope.effectiveRole, accountGroup: scope }, string(input, "documentId", entityId));
    }
    if (command.action === "create_decision") {
      const result = await executeDecisionMutation({
        auditId: command.auditId, authorizationSnapshot: command.authorizationSnapshot,
        approvalId: string(input,'approvalId'), expectedApprovalVersion: number(input,'expectedApprovalVersion'), sentAt: string(input,'sentAt'),
        decisionId: string(input, "decisionId", entityId), applicationId: string(input, "applicationId"),
        decision: string(input, "decision"), rationale: string(input, "rationale"), evidencePayload: input.evidencePayload,
        aiRunIds: input.aiRunIds ?? [], actorUsername: command.actorUsername, version: number(input, "version", 1),
        expectedVersion: number(input, "expectedVersion", 1), applicationFrom: string(input, "applicationFrom"),
        acknowledgeIncompleteBgCheck: input.acknowledgeIncompleteBgCheck === true, bgCheckOverrideReason:input.bgCheckOverrideReason,
        applicationTo: string(input, "applicationTo"), applicationStatus: string(input, "applicationStatus", "active"),
        eventId: string(input, "eventId"), eventReason: string(input, "eventReason"), occurredAt: command.occurredAt,
      });
      return {
        item: result.decision ? publicRecruitmentRow(result.decision) : null,
        application: result.application ? publicRecruitmentRow(result.application) : null,
      };
    }
    const boundaries: PersistenceBoundary[] = [];
    const afterAudit: Array<() => PersistenceBoundary> = [];
    const extraChecks:D1PreparedStatement[]=[];
    const run = (statement: D1PreparedStatement, changed = false) => boundaries.push({ statements: [statement], kind: "run", ...(changed ? { changedIndex: 0 } : {}) });
    const batch = (statements: D1PreparedStatement[], changedIndex?: number) => boundaries.push({ statements, kind: "batch", ...(changedIndex === undefined ? {} : { changedIndex }) });
    let entityType = "recruitment";
    let auditAction: string = command.action;
    const customAudit = false;
    let loadAfter: (() => Promise<Record<string, unknown> | null>) | undefined;
    switch (command.action) {
      case "grant_role":
      case "revoke_role":
        throw expectedHttpError("access_denied");
      case "create_position":
      case "update_position": {
        entityType = "position";
        const target = string(input, "positionId", entityId);
        const title = string(input, "title"), business = string(input, "businessUnit"), department = string(input, "department");
        const summary = string(input, "summary"), profile = serialized(input.profilePayload);
        const org = [string(input, "centerId"), string(input, "departmentId"), string(input, "orgPositionId")];
        const values = [title, business, department, number(input, "authorizedHeadcount", 1), number(input, "filledHeadcount"),
          summary, profile, string(input, "status", "active"), command.actorUsername, command.occurredAt, ...org, number(input, "orgStandardUnbound")];
        const binding = input.binding as { roleStandardId?: string; roleStandardVersion?: string } | undefined;
        if (binding?.roleStandardId) extraChecks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM role_standards
          WHERE account_group_id=? AND id=? AND version=? AND status='published' AND org_position_id=?)`,
          group, binding.roleStandardId, binding.roleStandardVersion, org[2]));
        if (command.action === "create_position") {
          run(database.prepare(`INSERT INTO recruitment_positions(account_group_id,id,title,business_unit,department,
            authorized_headcount,filled_headcount,summary,profile_payload,status,maintained_by,updated_at,
            center_id,department_id,org_position_id,org_standard_unbound,version,deleted_at,created_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'',?)`).bind(group, target, ...values, command.occurredAt));
        } else {
          run(database.prepare(`UPDATE recruitment_positions SET title=?,business_unit=?,department=?,authorized_headcount=?,filled_headcount=?,
            summary=?,profile_payload=?,status=?,maintained_by=?,updated_at=?,center_id=?,department_id=?,org_position_id=?,org_standard_unbound=?,version=version+1
            WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''`)
            .bind(...values, group, target, number(input, "expectedVersion", 1)), true);
          const direct = [title, business, department, summary, profile, command.actorUsername, ...org];
          run(database.prepare(`UPDATE recruitment_requisitions SET title=?1,business_unit=?2,department=?3,business_reason=?4,
            job_profile_payload=?5,hrbp_username=?6,center_id=?7,department_id=?8,org_position_id=?9,version=version+1,updated_at=?10
            WHERE account_group_id=?11 AND status='position_direct' AND deleted_at='' AND id IN(
              SELECT requisition_id FROM recruitment_position_requisitions WHERE account_group_id=?11 AND position_id=?12)
            AND (title,business_unit,department,business_reason,job_profile_payload,hrbp_username,center_id,department_id,org_position_id)
              IS NOT (?1,?2,?3,?4,?5,?6,?7,?8,?9)`).bind(...direct, command.occurredAt, group, target));
        }
        loadAfter = () => rawPosition(target);
        break;
      }
      case "delete_position":
        entityType = "position";
        batch([
          database.prepare("INSERT INTO recruitment_recycle_items(account_group_id,id,entity_type,entity_id,title,snapshot_payload,status,deleted_by,deleted_at,restored_by,restored_at,created_at,updated_at) VALUES(?1,?2,'position',?3,?4,?5,'active',?6,?7,'','',?8,?9)")
            .bind(group, string(input, "recycleId"), string(input, "positionId", entityId), string(input, "title"), serialized(input.snapshotPayload), command.actorUsername, command.occurredAt, command.occurredAt, command.occurredAt),
          database.prepare("UPDATE recruitment_positions SET deleted_at=?2,updated_at=?3,version=version+1 WHERE recruitment_positions.account_group_id=?1 AND ( id=?4 AND deleted_at='' ) ")
            .bind(group, command.occurredAt, command.occurredAt, string(input, "positionId", entityId)),
        ]);
        break;
      case "create_requisition":
        entityType = "requisition";
        if (input.orgPositionId) extraChecks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_organization_options
          WHERE account_group_id=? AND id=? AND kind='position' AND status='active')`, group, input.orgPositionId));
        if (input.positionId) extraChecks.push(tenantTransactionCheck(database, `EXISTS(
          SELECT 1 FROM recruitment_positions p WHERE p.account_group_id=? AND p.id=? AND p.version=? AND p.deleted_at='' AND p.status='active'
            AND p.authorized_headcount-p.filled_headcount-coalesce((SELECT sum(r.headcount) FROM recruitment_position_requisitions l
              JOIN recruitment_requisitions r ON r.account_group_id=l.account_group_id AND r.id=l.requisition_id
              WHERE l.account_group_id=p.account_group_id AND l.position_id=p.id AND r.deleted_at=''
                AND r.status NOT IN ('filled','staffed','closed','cancelled','rejected')),0)>=?
        )`, group, input.positionId, input.positionVersion, input.headcount));
        run(database.prepare("INSERT INTO recruitment_requisitions(account_group_id,id,legacy_id,title,business_unit,department,status,headcount,reason,business_reason,job_profile_payload,hrbp_username,approved_by,approved_at,version,created_by,deleted_at,created_at,updated_at,org_position_id,center_id,department_id) VALUES(?1,?2,'',?3,?4,?5,'draft',?6,?7,?8,?9,?10,'','',1,?11,'',?12,?13,?14,?15,?16)")
          .bind(group, string(input, "requisitionId", entityId), string(input, "title"), string(input, "businessUnit"), string(input, "department"), number(input, "headcount", 1), string(input, "reason"), string(input, "businessReason"), serialized(input.jobProfilePayload), string(input, "hrbpUsername", command.actorUsername), command.actorUsername, command.occurredAt, command.occurredAt, string(input,"orgPositionId"), string(input,"centerId"), string(input,"departmentId")));
        run(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
          .bind(group, string(input, "profileVersionId"), string(input, "requisitionId", entityId), number(input, "profileVersion", 1), serialized(input.jobProfilePayload), "draft", "", "", command.actorUsername, command.occurredAt));
        run(database.prepare("INSERT INTO recruitment_openings(account_group_id,id,requisition_id,profile_version_id,title,status,channels,opened_at,closed_at,created_by,version,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,'[]',?7,'',?8,1,?9,?10)")
          .bind(group, string(input, "openingId"), string(input, "requisitionId", entityId), string(input, "profileVersionId"), string(input, "title"), "draft", "", command.actorUsername, command.occurredAt, command.occurredAt));
        run(database.prepare("INSERT OR IGNORE INTO recruitment_assignments(account_group_id,id,requisition_id,username,assignment_role,is_primary,assigned_by,created_at,updated_at) VALUES(?1,?2,?3,?4,'hrbp',1,?5,?6,?7)")
          .bind(group, string(input, "assignmentId"), string(input, "requisitionId", entityId), string(input, "hrbpUsername", command.actorUsername), command.actorUsername, command.occurredAt, command.occurredAt));
        if (input.positionId) run(database.prepare(`INSERT INTO recruitment_position_requisitions
          (account_group_id,id,position_id,requisition_id,created_at) VALUES(?,?,?,?,?)`)
          .bind(group, string(input, "positionLinkId"), string(input, "positionId"), entityId, command.occurredAt));
        loadAfter = () => rawRequisition(string(input, "requisitionId", entityId));
        break;
      case "update_requisition":
        entityType = "requisition";
        run(database.prepare("UPDATE recruitment_requisitions SET title=?2,business_unit=?3,department=?4,headcount=?5,reason=?6,business_reason=?7,job_profile_payload=?8,hrbp_username=?9,version=version+1,updated_at=?10 WHERE recruitment_requisitions.account_group_id=?1 AND ( id=?11 AND version=?12 AND deleted_at='' ) ")
          .bind(group, string(input, "title"), string(input, "businessUnit"), string(input, "department"), number(input, "headcount", 1), string(input, "reason"), string(input, "businessReason"), serialized(input.jobProfilePayload), string(input, "hrbpUsername"), command.occurredAt, string(input, "requisitionId", entityId), number(input, "expectedVersion", 1)), true);
        if (input.profileVersionId) run(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
          .bind(group, string(input, "profileVersionId"), string(input, "requisitionId", entityId), number(input, "profileVersion", 1), serialized(input.jobProfilePayload), "draft", "", "", command.actorUsername, command.occurredAt));
        if (input.openingFallbackProfileVersionId) run(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
          .bind(group, string(input, "openingFallbackProfileVersionId"), string(input, "requisitionId", entityId), number(input, "openingFallbackProfileVersion", 1), serialized(input.jobProfilePayload), "published", command.actorUsername, command.occurredAt, command.actorUsername, command.occurredAt));
        if (input.openingId) run(string(input, "openingMode", "update") === "insert"
          ? database.prepare("INSERT INTO recruitment_openings(account_group_id,id,requisition_id,profile_version_id,title,status,channels,opened_at,closed_at,created_by,version,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,'[]',?7,'',?8,1,?9,?10)")
            .bind(group, string(input, "openingId"), string(input, "requisitionId", entityId), string(input, "openingProfileVersionId", string(input, "profileVersionId")), string(input, "openingTitle", string(input, "title")), string(input, "openingStatus", "draft"), string(input, "openingStatus") === "open" ? command.occurredAt : "", command.actorUsername, command.occurredAt, command.occurredAt)
          : database.prepare("UPDATE recruitment_openings SET profile_version_id=?2,title=?3,status=?4,opened_at=CASE WHEN ?5='open' AND opened_at='' THEN ?6 ELSE opened_at END,closed_at='',updated_at=?7,version=version+1 WHERE recruitment_openings.account_group_id=?1 AND ( id=?8) ")
            .bind(group, string(input, "openingProfileVersionId", string(input, "profileVersionId")), string(input, "openingTitle", string(input, "title")), string(input, "openingStatus", "draft"), string(input, "openingStatus", "draft"), command.occurredAt, command.occurredAt, string(input, "openingId")));
        loadAfter = () => rawRequisition(string(input, "requisitionId", entityId));
        break;
      case "transition_requisition":
        entityType = "requisition";
        run(database.prepare("UPDATE recruitment_requisitions SET status=?2,approved_by=CASE WHEN ?3=1 THEN ?4 ELSE approved_by END,approved_at=CASE WHEN ?5=1 THEN ?6 ELSE approved_at END,version=version+1,updated_at=?7 WHERE recruitment_requisitions.account_group_id=?1 AND ( id=?8 AND version=?9) ")
          .bind(group, string(input, "status", string(input, "toStatus")), number(input, "approved"), command.actorUsername, number(input, "approved"), number(input, "approved") ? command.occurredAt : "", command.occurredAt, string(input, "requisitionId", entityId), number(input, "expectedVersion", 1)), true);
        if (input.profileVersionId) run(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
          .bind(group, string(input, "profileVersionId"), string(input, "requisitionId", entityId), number(input, "profileVersion", 1), serialized(input.jobProfilePayload), string(input, "profileStatus", "published"), command.actorUsername, command.occurredAt, command.actorUsername, command.occurredAt));
        if (input.openingId) run(string(input, "openingMode", "update") === "insert"
          ? database.prepare("INSERT INTO recruitment_openings(account_group_id,id,requisition_id,profile_version_id,title,status,channels,opened_at,closed_at,created_by,version,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,'[]',?7,'',?8,1,?9,?10)")
            .bind(group, string(input, "openingId"), string(input, "requisitionId", entityId), string(input, "openingProfileVersionId", string(input, "profileVersionId")), string(input, "openingTitle", string(input, "title")), string(input, "openingStatus", "draft"), string(input, "openingStatus") === "open" ? command.occurredAt : "", command.actorUsername, command.occurredAt, command.occurredAt)
          : database.prepare("UPDATE recruitment_openings SET profile_version_id=?2,title=?3,status=?4,opened_at=CASE WHEN ?5='open' AND opened_at='' THEN ?6 ELSE opened_at END,closed_at='',updated_at=?7,version=version+1 WHERE recruitment_openings.account_group_id=?1 AND ( id=?8) ")
            .bind(group, string(input, "openingProfileVersionId", string(input, "profileVersionId")), string(input, "openingTitle", string(input, "title")), string(input, "openingStatus", "draft"), string(input, "openingStatus", "draft"), command.occurredAt, command.occurredAt, string(input, "openingId")));
        if (input.incrementPositionFilled) run(database.prepare(`UPDATE recruitment_positions SET filled_headcount=MIN(authorized_headcount,filled_headcount+?2),
          status=CASE WHEN MIN(authorized_headcount,filled_headcount+?2)>=authorized_headcount AND status='active' THEN 'paused' ELSE status END,
          maintained_by=?3,version=version+1,updated_at=?4
          WHERE recruitment_positions.account_group_id=?1 AND ( id=(SELECT position_id FROM recruitment_position_requisitions WHERE recruitment_position_requisitions.account_group_id=?1 AND ( requisition_id=?5) ) AND deleted_at='') `)
          .bind(group, number(input, "headcount"), command.actorUsername, command.occurredAt, string(input, "requisitionId", entityId)));
        if (input.closeOpenings) run(database.prepare("UPDATE recruitment_openings SET status='closed',closed_at=?2,updated_at=?3,version=version+1 WHERE recruitment_openings.account_group_id=?1 AND ( requisition_id=?4 AND status<>'closed') ")
          .bind(group, command.occurredAt, command.occurredAt, string(input, "requisitionId", entityId)));
        loadAfter = () => rawRequisition(string(input, "requisitionId", entityId));
        break;
      case "assign":
        entityType = "assignment";
        if (input.clearPrimary) run(database.prepare("UPDATE recruitment_assignments SET is_primary=0,updated_at=?2 WHERE recruitment_assignments.account_group_id=?1 AND ( requisition_id=?3 AND assignment_role=?4) ")
          .bind(group, command.occurredAt, string(input, "requisitionId"), string(input, "assignmentRole")));
        run(database.prepare(`INSERT INTO recruitment_assignments(account_group_id,id,requisition_id,username,assignment_role,is_primary,assigned_by,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)
          ON CONFLICT(account_group_id,requisition_id,username,assignment_role) DO UPDATE SET is_primary=excluded.is_primary,assigned_by=excluded.assigned_by,updated_at=excluded.updated_at`)
          .bind(group, entityId, string(input, "requisitionId"), string(input, "username"), string(input, "assignmentRole"), number(input, "isPrimary"), command.actorUsername, command.occurredAt, command.occurredAt));
        loadAfter = () => database.prepare("SELECT * FROM recruitment_assignments WHERE recruitment_assignments.account_group_id=?1 AND ( requisition_id=?2 AND lower(username)=lower(?3) AND assignment_role=?4) ")
          .bind(group, string(input, "requisitionId"), string(input, "username"), string(input, "assignmentRole")).first<Record<string, unknown>>();
        break;
      case "unassign":
        entityType = "assignment";
        run(database.prepare("DELETE FROM recruitment_assignments WHERE recruitment_assignments.account_group_id=?1 AND ( id=?2) ").bind(group, entityId));
        break;
      case "add_participant":
        entityType = "participant";
        run(database.prepare(`INSERT INTO recruitment_participants(account_group_id,id,requisition_id,username,participant_role,status,added_by,created_at,updated_at) VALUES(?1,?2,?3,?4,?5, 'active',?6,?7,?8)
          ON CONFLICT(account_group_id,requisition_id,username,participant_role) DO UPDATE SET status='active',added_by=excluded.added_by,updated_at=excluded.updated_at`)
          .bind(group, entityId, string(input, "requisitionId"), string(input, "username"), string(input, "participantRole"), command.actorUsername, command.occurredAt, command.occurredAt));
        loadAfter = () => database.prepare("SELECT * FROM recruitment_participants WHERE recruitment_participants.account_group_id=?1 AND ( requisition_id=?2 AND lower(username)=lower(?3) AND participant_role=?4) ")
          .bind(group, string(input, "requisitionId"), string(input, "username"), string(input, "participantRole")).first<Record<string, unknown>>();
        break;
      case "remove_participant":
        entityType = "participant";
        run(database.prepare("UPDATE recruitment_participants SET status='removed',updated_at=?2 WHERE recruitment_participants.account_group_id=?1 AND ( id=?3) ").bind(group, command.occurredAt, entityId));
        break;
      case "delete_requisition":
        entityType = "requisition";
        run(database.prepare("UPDATE recruitment_requisitions SET deleted_at=?2,updated_at=?3,version=version+1 WHERE recruitment_requisitions.account_group_id=?1 AND ( id=?4) ").bind(group, command.occurredAt, command.occurredAt, string(input, "requisitionId", entityId)));
        run(database.prepare("UPDATE recruitment_applications SET deleted_at=?2,status='deleted',updated_at=?3,version=version+1 WHERE recruitment_applications.account_group_id=?1 AND ( requisition_id=?4 AND deleted_at='') ").bind(group, command.occurredAt, command.occurredAt, string(input, "requisitionId", entityId)));
        break;
      case "create_candidate":
        entityType = "candidate";
        run(database.prepare("INSERT INTO recruitment_candidates(account_group_id,id,legacy_id,owner_username,name,email,phone,current_title,experience_years,education,location,summary,profile_payload,status,version,deleted_at,created_at,updated_at) VALUES(?1,?2,'',?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,1,'',?14,?15)")
          .bind(group, string(input, "candidateId", entityId), command.actorUsername, string(input, "name"), string(input, "email"), string(input, "phone"), string(input, "currentTitle"), input.experienceYears ?? null, string(input, "education"), string(input, "location"), string(input, "summary"), serialized(input.profilePayload), string(input, "candidateStatus", "active"), command.occurredAt, command.occurredAt));
        loadAfter = () => database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "candidateId", entityId)).first<Record<string, unknown>>();
        break;
      case "update_candidate":
        entityType = "candidate";
        run(database.prepare("UPDATE recruitment_candidates SET name=?2,email=?3,phone=?4,current_title=?5,experience_years=?6,education=?7,location=?8,summary=?9,profile_payload=?10,version=version+1,updated_at=?11 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?12 AND version=?13) ")
          .bind(group, string(input, "name"), string(input, "email"), string(input, "phone"), string(input, "currentTitle"), input.experienceYears ?? null, string(input, "education"), string(input, "location"), string(input, "summary"), serialized(input.profilePayload), command.occurredAt, string(input, "candidateId", entityId), number(input, "expectedVersion", 1)), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "candidateId", entityId)).first<Record<string, unknown>>();
        break;
      case "set_candidate_position_link":
        entityType = "candidate";
        if (input.linked) extraChecks.push(noActivePositionApplication(database, group, string(input, "positionId"), entityId, true));
        run(database.prepare(`UPDATE recruitment_candidates
          SET profile_payload=json_set(profile_payload,'$.positionCategoryIds',json(?)),version=version+1,updated_at=?
          WHERE account_group_id=? AND id=? AND version=? AND deleted_at='' AND status='active'
          AND EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')`)
          .bind(serialized(input.positionCategoryIds), command.occurredAt, group, entityId, input.expectedVersion,
            group, input.positionId, input.expectedPositionVersion), true);
        break;
      case "promote_candidate":
      case "archive_candidate":
        entityType = "candidate";
        run(database.prepare("UPDATE recruitment_candidates SET status=?2,profile_payload=?3,version=version+1,updated_at=?4 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?5 AND version=?6 AND deleted_at='') ")
          .bind(group, command.action === "promote_candidate" ? "active" : "archived", serialized(input.profilePayload), command.occurredAt, string(input, "candidateId", entityId), number(input, "expectedVersion", 1)), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "candidateId", entityId)).first<Record<string, unknown>>();
        break;
      case "delete_candidate":
        entityType = "candidate";
        batch([
          database.prepare("INSERT INTO recruitment_recycle_items(account_group_id,id,entity_type,entity_id,title,snapshot_payload,status,deleted_by,deleted_at,restored_by,restored_at,created_at,updated_at) VALUES(?1,?2,'candidate',?3,?4,?5,'active',?6,?7,'','',?8,?9)")
            .bind(group, string(input, "recycleId"), string(input, "candidateId", entityId), string(input, "title"), serialized(input.snapshotPayload), command.actorUsername, command.occurredAt, command.occurredAt, command.occurredAt),
          database.prepare("UPDATE recruitment_candidates SET deleted_at=?2,status='deleted',updated_at=?3,version=version+1 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?4 AND deleted_at='' ) ").bind(group, command.occurredAt, command.occurredAt, string(input, "candidateId", entityId)),
          database.prepare("UPDATE recruitment_applications SET deleted_at=?2,status='deleted',updated_at=?3,version=version+1 WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?4 AND deleted_at='' ) ").bind(group, command.occurredAt, command.occurredAt, string(input, "candidateId", entityId)),
        ]);
        break;
      case "create_application":
        entityType = "application";
        if(input.positionId){
          const bridge=await prepareDirectPositionBridge(database,{userId:scope.actorUserId,username:scope.actorUsername,role:scope.effectiveRole,accountGroup:scope},string(input,'positionId'),number(input,'expectedPositionVersion'),command.occurredAt);
          if(bridge.requisitionId!==input.requisitionId)throw new Error('direct_position_bridge_mismatch');
          batch(bridge.statements);
          extraChecks.push(...bridge.checks,noActivePositionApplication(database,group,bridge.position.id,string(input,'candidateId'),input.includePositionHistory===true));
        }
        run(database.prepare("INSERT OR IGNORE INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,status,source,recruiter_username,version,deleted_at,created_by,created_at,updated_at) VALUES(?1,?2,'',?3,?4,'screening','active',?5,?6,1,'',?7,?8,?9)")
          .bind(group, string(input, "applicationId", entityId), string(input, "candidateId"), string(input, "requisitionId"), string(input, "source"), scope.actorUsername, command.actorUsername, command.occurredAt, command.occurredAt), true);
        run(database.prepare("INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at) VALUES(?1,?2,?3,'','screening','收到简历并进入筛选','',?4,'',?5)")
          .bind(group, string(input, "eventId"), string(input, "applicationId", entityId), command.actorUsername, command.occurredAt), true);
        loadAfter = () => database.prepare("SELECT a.*,COALESCE(l.position_id,'') AS position_id FROM recruitment_applications a LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id WHERE a.account_group_id=?1 AND a.id=?2 AND a.deleted_at=''").bind(group, string(input, "applicationId", entityId)).first<Record<string, unknown>>();
        break;
      case "transition_application": {
        entityType = "application";
        const applicationId = string(input, "applicationId", entityId);
        const toStage = string(input, "toStage");
        run(database.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
            SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10 FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( id=?11 AND version=?12 AND current_stage=?13 AND deleted_at='') `)
          .bind(group, string(input, "eventId"), applicationId, string(input, "fromStage"), toStage, string(input, "reason"), string(input, "evidence"), command.actorUsername, string(input, "idempotencyKey"), command.occurredAt, applicationId, number(input, "expectedVersion", 1), string(input, "fromStage")), true);
        run(database.prepare("UPDATE recruitment_applications SET current_stage=?2,status=?3,recruiter_username=?4,version=version+1,updated_at=?5 WHERE recruitment_applications.account_group_id=?1 AND ( id=?6 AND version=?7 AND EXISTS (SELECT 1 FROM recruitment_stage_events WHERE recruitment_stage_events.account_group_id=?1 AND ( id=?8) )) ")
          .bind(group, toStage, string(input, "applicationStatus", "active"), scope.actorUsername, command.occurredAt, applicationId, number(input, "expectedVersion", 1), string(input, "eventId")), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, applicationId).first<Record<string, unknown>>();
        if (string(input, "candidateProfilePayload")) run(database.prepare("UPDATE recruitment_candidates SET status='active',profile_payload=?2,version=version+1,updated_at=?3 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?4 AND version=?5 AND deleted_at='') ")
          .bind(group, serialized(input.candidateProfilePayload), command.occurredAt, string(input, "candidateId"), number(input, "expectedCandidateVersion")), true);
        if (input.recycleArchiveId) run(database.prepare(`INSERT INTO recruitment_candidate_archives(
          account_group_id,id,application_id,candidate_id,archive_type,source_stage,status,reason,archived_at,created_at,updated_at
        )
        SELECT ?1,?2,?3,?4,'resume_recycle','rejected','active',?5,?6,?7,?8
        WHERE NOT EXISTS(
          SELECT 1 FROM recruitment_candidate_archives
          WHERE account_group_id=?1 AND application_id=?3 AND archive_type='resume_recycle' AND status='active'
        )`).bind(group, input.recycleArchiveId, applicationId, string(input, "candidateId"),
          input.recycleReason, command.occurredAt, command.occurredAt, command.occurredAt), false);
        if (input.restorationGuard) {
          const guard = input.restorationGuard as Record<string, unknown>;
          for (const value of Array.isArray(guard.archives) ? guard.archives : []) {
            const archive = value as Record<string, unknown>;
            run(database.prepare(`UPDATE recruitment_candidate_archives SET status='restored',restored_at=?,restored_by=?,updated_at=?
              WHERE account_group_id=? AND id=? AND application_id=? AND candidate_id=? AND archive_type='resume_recycle' AND status='active' AND updated_at=?`)
              .bind(command.occurredAt, command.actorUsername, command.occurredAt, group, archive.id, applicationId, string(input, "candidateId"), archive.updated_at), true);
          }
        }
        if (toStage === "offer") {
          const guard = await offerTransitionGuard(database, scope, {
            applicationId, approvalId: string(input, "approvalId"), expectedApprovalVersion: number(input, "expectedApprovalVersion"),
            expectedApplicationVersion: number(input, "expectedVersion"), sentAt: string(input, "sentAt"), evidence: string(input, "evidence"),
          }, command.occurredAt);
          extraChecks.push(...guard.checks);
          if (guard.consume) run(guard.consume, true);
        }
        if (toStage === "hired") {
          const metadata = input.metadata && typeof input.metadata === "object" ? input.metadata as Record<string, unknown> : {};
          const review = await prepareHireReview(database, scope, applicationId, command.occurredAt, {
            acknowledgeIncompleteBgCheck: input.acknowledgeIncompleteBgCheck, bgCheckOverrideReason: input.bgCheckOverrideReason,
          });
          extraChecks.push(...review.checks);
          for (const statement of review.statements) run(statement, true);
          run(review.handoff);
          const projection = await prepareHiredEmployeeProjection(database, scope, applicationId, command.occurredAt,
            string(metadata, "hireDate"), true, {
              offline: input.recordSource === "offline", departmentId: string(input, "organizationDepartmentId"),
              positionId: string(input, "organizationPositionId"), confirmedRosterEmployeeNo: string(input, "confirmedRosterEmployeeNo"),
              distinctRosterPerson: input.distinctRosterPerson === true,
            });
          extraChecks.push(...projection.checks);
          const required = new Set(projection.requiredChanges);
          for (const [index, statement] of projection.statements.entries()) run(statement, required.has(index));
        }
        break;
      }
      case "restore_recycled_application":
        entityType = "application";
        run(database.prepare("UPDATE recruitment_candidate_archives SET status='restored',restored_at=?2,restored_by=?3,updated_at=?4 WHERE recruitment_candidate_archives.account_group_id=?1 AND ( id=?5 AND status='active') ").bind(group, command.occurredAt, command.actorUsername, command.occurredAt, string(input, "archiveId", entityId)), true);
        run(database.prepare("UPDATE recruitment_applications SET current_stage='screening',status='active',version=version+1,updated_at=?2 WHERE recruitment_applications.account_group_id=?1 AND ( id=?3 AND current_stage=?4 AND deleted_at='' ) ").bind(group, command.occurredAt, string(input, "applicationId"), string(input, "fromStage")), true);
        run(database.prepare("INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at) VALUES(?1,?2,?3,?4,?5,?6,'',?7,'',?8)").bind(group, string(input, "eventId"), string(input, "applicationId"), string(input, "fromStage"), "screening", string(input, "reason", "从简历回收站人工复位，重新进入简历筛选"), command.actorUsername, command.occurredAt), true);
        run(database.prepare("UPDATE recruitment_candidates SET status='active',version=version+1,updated_at=?2 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?3 AND deleted_at='' ) ").bind(group, command.occurredAt, string(input, "candidateId")), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, string(input, "applicationId")).first<Record<string, unknown>>();
        break;
      case "delete_application":
        entityType = "application";
        run(database.prepare("UPDATE recruitment_applications SET deleted_at=?2,status='deleted',updated_at=?3,version=version+1 WHERE recruitment_applications.account_group_id=?1 AND ( id=?4) ").bind(group, command.occurredAt, command.occurredAt, string(input, "applicationId", entityId)), true);
        break;
      case "schedule_interview":
        entityType = "interview";
        extraChecks.push(talentContactAllowedCheck(database, scope, { candidateId: string(input, "candidateId") }));
        if (input.eventId) {
          run(database.prepare(`UPDATE recruitment_applications SET current_stage='interview',version=version+1,updated_at=?
            WHERE account_group_id=? AND id=? AND version=? AND current_stage='screening' AND status='active' AND deleted_at=''`)
            .bind(command.occurredAt, group, input.applicationId, input.applicationVersion), true);
          run(database.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
            VALUES(?,?,?,'screening','interview',?,'',?,?,?)`)
            .bind(group, input.eventId, input.applicationId, `已安排${string(input, "title", "第 1 轮面试")}`, command.actorUsername, `schedule-interview:${entityId}`, command.occurredAt), true);
        }
        run(database.prepare("INSERT INTO recruitment_interviews(account_group_id,id,application_id,round_number,interview_type,title,interviewer_usernames,duration_minutes,scheduled_at,completed_at,status,rubric_snapshot,transcript_document_id,created_by,version,created_at,updated_at,meeting_url,scheduler_user_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'','scheduled',?10,'',?11,1,?12,?13,?14,?15)")
          .bind(group, string(input, "interviewId", entityId), string(input, "applicationId"), number(input, "roundNumber", 1), string(input, "interviewType", "structured"), string(input, "title"), serialized(input.interviewerUsernames, "[]"), number(input, "durationMinutes", 60), string(input, "scheduledAt"), serialized(input.rubricSnapshot), command.actorUsername, command.occurredAt, command.occurredAt, string(input, 'meetingUrl'), scope.actorUserId), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "interviewId", entityId)).first<Record<string, unknown>>();
        break;
      case 'update_interview_meeting_link':
        entityType = 'interview';
        run(database.prepare("UPDATE recruitment_interviews SET meeting_url=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status='scheduled'")
          .bind(string(input, 'meetingUrl'), command.occurredAt, group, entityId, number(input, 'expectedVersion')), true);
        run(database.prepare("UPDATE recruitment_interview_calendar SET state='pending',updated_at=? WHERE account_group_id=? AND interview_id=? AND state='synced'")
          .bind(command.occurredAt, group, entityId), false);
        loadAfter = () => database.prepare('SELECT * FROM recruitment_interviews WHERE account_group_id=? AND id=?').bind(group, entityId).first<Record<string, unknown>>();
        break;
      case "complete_interview":
        entityType = "interview";
        run(database.prepare("UPDATE recruitment_interviews SET status='completed',completed_at=?2,transcript_document_id=?3,version=version+1,updated_at=?4 WHERE recruitment_interviews.account_group_id=?1 AND ( id=?5 AND version=?6) ")
          .bind(group, string(input, "completedAt", command.occurredAt), string(input, "transcriptDocumentId"), command.occurredAt, string(input, "interviewId", entityId), number(input, "expectedVersion", 1)), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "interviewId", entityId)).first<Record<string, unknown>>();
        break;
      case "submit_feedback":
        entityType = "feedback";
        run(database.prepare("INSERT INTO recruitment_interview_feedback(account_group_id,id,interview_id,reviewer_username,recommendation,evidence_payload,status,version,submitted_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,'submitted',?7,?8,?9)")
          .bind(group, string(input, "feedbackId", entityId), string(input, "interviewId"), string(input,"reviewer",command.actorUsername), string(input, "recommendation", "hold"), serialized(input.evidencePayload), number(input, "version", 1), command.occurredAt, command.occurredAt), true);
        loadAfter = () => database.prepare("SELECT * FROM recruitment_interview_feedback WHERE recruitment_interview_feedback.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "feedbackId", entityId)).first<Record<string, unknown>>();
        break;
      case "delete_interview":
        entityType = "interview";
        run(database.prepare("UPDATE recruitment_interviews SET status='cancelled',updated_at=?2,version=version+1 WHERE recruitment_interviews.account_group_id=?1 AND ( id=?3) ").bind(group, command.occurredAt, string(input, "interviewId", entityId)), true);
        break;
      case "delete_offer_delivery": {
        entityType = "offer";
        const snapshot = input.snapshotPayload as OfferRecycleSnapshot;
        batch([
          database.prepare(`INSERT INTO recruitment_recycle_items(account_group_id,id,entity_type,entity_id,title,snapshot_payload,status,deleted_by,deleted_at,created_at,updated_at)
            VALUES(?,?,'offer',?,?,?,'active',?,?,?,?)`).bind(group, input.recycleId, entityId, input.title, JSON.stringify(snapshot),
            command.actorUsername, command.occurredAt, command.occurredAt, command.occurredAt),
          database.prepare("DELETE FROM recruitment_offer_deliveries WHERE account_group_id=? AND id=? AND version=? AND status<>'sending'")
            .bind(group, entityId, snapshot.entity.version),
          ...(snapshot.revertedApplicationStage
            ? changeRecycledOfferStage(command, snapshot, "offer", "录用通知书移入回收站，申请状态复位支持重新提交") : []),
        ]);
        break;
      }
      case "restore_recycle_item":
        entityType = string(input, "entityType", "candidate");
        if (entityType === "offer") {
          const snapshot = input.snapshotPayload as OfferRecycleSnapshot;
          const { entity, backgroundChecks } = snapshot;
          const restoreApplicationStage = input.restoreApplicationStage === true;
          batch([
            insertOfferSnapshot(database, recruitmentOfferDeliveries, {
              ...entity,
              account_group_id: group,
              application_version: restoreApplicationStage ? Number(entity.application_version) + 2 : entity.application_version,
            }),
            ...backgroundChecks.map((row) => insertOfferSnapshot(database, recruitmentBackgroundChecks, { ...row, account_group_id: group })),
            ...(restoreApplicationStage ? changeRecycledOfferStage(command, snapshot, "accepted", "恢复录用通知书，申请状态恢复为已接受") : []),
            database.prepare("UPDATE recruitment_recycle_items SET status='restored',snapshot_payload='{}',restored_by=?,restored_at=?,updated_at=? WHERE account_group_id=? AND id=? AND status='active'")
              .bind(command.actorUsername, command.occurredAt, command.occurredAt, group, input.recycleId),
          ]);
          break;
        }
        if (entityType === "position") batch([
          database.prepare("UPDATE recruitment_positions SET deleted_at='',status=?2,maintained_by=?3,updated_at=?4,version=version+1 WHERE recruitment_positions.account_group_id=?1 AND ( id=?5 AND deleted_at<>'') ").bind(group, string(input, "restoredStatus", "active"), command.actorUsername, command.occurredAt, entityId),
          database.prepare("UPDATE recruitment_recycle_items SET status='restored',restored_by=?2,restored_at=?3,updated_at=?4 WHERE recruitment_recycle_items.account_group_id=?1 AND ( id=?5 AND status='active') ").bind(group, command.actorUsername, command.occurredAt, command.occurredAt, string(input, "recycleId", entityId)),
        ], 1);
        else batch([
          database.prepare("UPDATE recruitment_candidates SET deleted_at='',status=?2,updated_at=?3,version=version+1 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?4 AND deleted_at<>'') ").bind(group, string(input, "restoredStatus", "active"), command.occurredAt, entityId),
          ...(Array.isArray(input.applications) ? input.applications : []).map((value) => {
            const application = value as Record<string, unknown>;
            return database.prepare("UPDATE recruitment_applications SET deleted_at='',status=?2,updated_at=?3,version=version+1 WHERE recruitment_applications.account_group_id=?1 AND ( id=?4 AND candidate_id=?5 AND deleted_at<>'') ")
              .bind(group, string(application, "status", "active"), command.occurredAt, string(application, "id"), entityId);
          }),
          database.prepare("UPDATE recruitment_recycle_items SET status='restored',restored_by=?2,restored_at=?3,updated_at=?4 WHERE recruitment_recycle_items.account_group_id=?1 AND ( id=?5 AND status='active') ").bind(group, command.actorUsername, command.occurredAt, command.occurredAt, string(input, "recycleId", entityId)),
        ], (Array.isArray(input.applications) ? input.applications.length : 0) + 1);
        loadAfter = entityType === "position"
          ? () => rawPosition(entityId)
          : () => database.prepare("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at='') ").bind(group, entityId).first<Record<string, unknown>>();
        break;
      case "purge_recycle_item":
        entityType = string(input, "entityType", "candidate");
        if (entityType === "offer") run(database.prepare("DELETE FROM recruitment_recycle_items WHERE account_group_id=? AND id=? AND status='active'").bind(group, input.recycleId));
        else if (entityType === "position") batch([
          database.prepare("DELETE FROM recruitment_position_requisitions WHERE recruitment_position_requisitions.account_group_id=?1 AND ( position_id=?2) ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_positions WHERE recruitment_positions.account_group_id=?1 AND ( id=?2 AND deleted_at<>'') ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_recycle_items WHERE recruitment_recycle_items.account_group_id=?1 AND ( id=?2 AND status='active') ").bind(group, string(input, "recycleId", entityId)),
        ], 2);
        else batch([
          database.prepare("DELETE FROM recruitment_interview_feedback WHERE recruitment_interview_feedback.account_group_id=?1 AND ( interview_id IN (SELECT id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2) )) )) ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_decisions WHERE recruitment_decisions.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2) )) ").bind(group, entityId),
          database.prepare(`DELETE FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( (subject_type='candidate' AND subject_id=?2)
            OR (subject_type='application' AND subject_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?3) ))
            OR (subject_type='interview' AND subject_id IN (SELECT id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?4) )) ))
            OR application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?5) )) `).bind(group, entityId, entityId, entityId, entityId),
          database.prepare(`DELETE FROM recruitment_extraction_runs WHERE recruitment_extraction_runs.account_group_id=?1 AND ( document_id IN (SELECT id FROM recruitment_documents
            WHERE recruitment_documents.account_group_id=?1 AND ( (entity_type='candidate' AND entity_id=?2)
               OR (entity_type='application' AND entity_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?3) ))
               OR (entity_type='interview' AND entity_id IN (SELECT id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?4) )) ))) )) `).bind(group, entityId, entityId, entityId),
          database.prepare(`DELETE FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( (entity_type='candidate' AND entity_id=?2)
            OR (entity_type='application' AND entity_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?3) ))
            OR (entity_type='interview' AND entity_id IN (SELECT id FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?4) )) ))) `).bind(group, entityId, entityId, entityId),
          database.prepare("DELETE FROM recruitment_candidate_archives WHERE recruitment_candidate_archives.account_group_id=?1 AND ( candidate_id=?2 OR application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?3) )) ").bind(group, entityId, entityId),
          database.prepare("DELETE FROM recruitment_stage_events WHERE recruitment_stage_events.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2) )) ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_interviews WHERE recruitment_interviews.account_group_id=?1 AND ( application_id IN (SELECT id FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2) )) ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( candidate_id=?2) ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( id=?2 AND deleted_at<>'') ").bind(group, entityId),
          database.prepare("DELETE FROM recruitment_recycle_items WHERE recruitment_recycle_items.account_group_id=?1 AND ( id=?2 AND status='active') ").bind(group, string(input, "recycleId", entityId)),
        ], 10);
        break;
      case "confirm_extraction":
        entityType = "document";
        if (string(input, "confirmationEntityType") === "requisition") {
          run(database.prepare("UPDATE recruitment_requisitions SET title=?2,business_unit=?3,department=?4,reason=?5,business_reason=?6,job_profile_payload=?7,version=version+1,updated_at=?8 WHERE recruitment_requisitions.account_group_id=?1 AND ( id=?9) ")
            .bind(group, string(input, "confirmedTitle"), string(input, "confirmedBusinessUnit"), string(input, "confirmedDepartment"), string(input, "confirmedBusinessReason"), string(input, "confirmedBusinessReason"), serialized(input.mergedProfilePayload), command.occurredAt, string(input, "confirmationEntityId")));
          if (string(input, "confirmedTitle")) run(database.prepare("UPDATE recruitment_openings SET title=?2,version=version+1,updated_at=?3 WHERE recruitment_openings.account_group_id=?1 AND ( requisition_id=?4) ")
            .bind(group, string(input, "confirmedTitle"), command.occurredAt, string(input, "confirmationEntityId")));
          run(database.prepare("INSERT INTO recruitment_job_profile_versions(account_group_id,id,requisition_id,version,payload,status,published_by,published_at,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
            .bind(group, string(input, "profileVersionId"), string(input, "confirmationEntityId"), number(input, "profileVersion", 1), serialized(input.mergedProfilePayload), "draft", "", "", command.actorUsername, command.occurredAt));
        } else if (string(input, "confirmationEntityType") === "candidate") {
          run(database.prepare("UPDATE recruitment_candidates SET name=?2,email=?3,phone=?4,current_title=?5,experience_years=?6,education=?7,location=?8,summary=?9,profile_payload=?10,version=version+1,updated_at=?11 WHERE recruitment_candidates.account_group_id=?1 AND ( id=?12) ")
            .bind(group, string(input, "name"), string(input, "email"), string(input, "phone"), string(input, "currentTitle"), input.experienceYears ?? null, string(input, "education"), string(input, "location"), string(input, "summary"), serialized(input.mergedProfilePayload), command.occurredAt, string(input, "confirmationEntityId")));
        }
        run(database.prepare("UPDATE recruitment_documents SET confirmed_fields=?2,extraction_status='confirmed',version=version+1,updated_at=?3 WHERE recruitment_documents.account_group_id=?1 AND ( id=?4) ")
          .bind(group, serialized(input.confirmedFields), command.occurredAt, string(input, "documentId", entityId)));
        loadAfter = () => database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "documentId", entityId)).first<Record<string, unknown>>();
        break;
      case "update_document_text":
        entityType = "document";
        auditAction = "update_document_extraction";
        run(database.prepare("UPDATE recruitment_documents SET extracted_text=?2,proposed_fields=?3,extraction_status=?4,extraction_error=?5,version=version+1,updated_at=?6 WHERE recruitment_documents.account_group_id=?1 AND ( id=?7) ")
          .bind(group, string(input, "extractedText"), serialized(input.proposedFields), string(input, "extractionStatus", "needs_review"), string(input, "extractionError"), command.occurredAt, string(input, "documentId", entityId)));
        run(database.prepare("INSERT INTO recruitment_extraction_runs(account_group_id,id,document_id,status,extractor,extractor_version,input_hash,output_text,proposed_fields,error_message,created_by,started_at,completed_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)")
          .bind(group, string(input, "extractionRunId"), string(input, "documentId", entityId), string(input, "extractionRunStatus", "succeeded"), "manual", "v1", string(input, "inputHash"), string(input, "extractedText"), serialized(input.proposedFields), string(input, "extractionError"), command.actorUsername, command.occurredAt, command.occurredAt));
        loadAfter = () => database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "documentId", entityId)).first<Record<string, unknown>>();
        break;
      case "review_analysis":
        entityType = "analysis";
        run(database.prepare("UPDATE recruitment_ai_analysis_runs SET review_status=?2,reviewed_by=?3,review_note=?4,output_snapshot=?5,updated_at=?6 WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?7 AND status='succeeded') ")
          .bind(group, string(input, "reviewStatus"), command.actorUsername, string(input, "reviewNote"), serialized(input.outputSnapshot), command.occurredAt, string(input, "analysisId", entityId)));
        loadAfter = () => database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group, string(input, "analysisId", entityId)).first<Record<string, unknown>>();
        break;
    }
    let lastAfter: Record<string, unknown> | null = null;
    const statements: D1PreparedStatement[] = [];
    const requiredChanges = new Set<number>();
    for (const boundary of [...boundaries, ...afterAudit.map((create) => create())]) {
      if (boundary.changedIndex !== undefined) requiredChanges.add(statements.length + boundary.changedIndex);
      statements.push(...boundary.statements);
    }
    const requiredOfferChanges = entityType === "offer" ? statements.map((_, index) => index) : [];
    const requiredByAction: Partial<Record<RecruitmentPersistenceCommand["action"], number[]>> = {
      // Clearing prior primaries legitimately updates zero or multiple rows; require the upsert instead.
      assign: [input.clearPrimary ? 1 : 0],
      create_requisition: [0,1,2,3],
      delete_position: [0,1], delete_candidate: [0,1],
      delete_offer_delivery: requiredOfferChanges,
      restore_recycle_item: entityType === "offer" ? requiredOfferChanges : [0],
      purge_recycle_item: entityType === "offer" ? [0] : entityType === "position" ? [1,2] : [9,10],
    };
    // Applications, interviews and feedback declare required writes beside each statement.
    const defaultRequired = ["application", "interview", "feedback"].includes(entityType) ? [] : [0];
    for (const index of requiredByAction[command.action] ?? defaultRequired) requiredChanges.add(index);
    const checks = [...recruitmentMutationChecks(database, scope, command, entityType, entityId),...extraChecks];
    if (command.action === "purge_recycle_item" && entityType === "candidate") {
      const purge = await prepareRecruitmentCandidatePurge(database, scope, entityId, string(input, "recycleId"));
      const originalRequired = [...requiredChanges];
      requiredChanges.clear();
      for (const index of originalRequired) requiredChanges.add(index + purge.statements.length);
      for (const index of purge.requiredChanges) requiredChanges.add(index);
      statements.unshift(...purge.statements);
      statements.push(...purge.after);
      checks.push(...purge.checks);
    }
    if (!customAudit) {
      requiredChanges.add(statements.length);
      const afterSnapshot = input.afterSnapshot ?? { ...input, beforeSnapshot: undefined, metadata: undefined };
      statements.push(auditStatement({ ...command, input: { ...input, afterSnapshot } }, entityType, entityId, auditAction));
    } else requiredChanges.add(statements.length - 1);
    if (command.relatedWrites) statements.push(...command.relatedWrites(entityId));
    const confirmsCandidate = command.action === "confirm_extraction" && string(input, "confirmationEntityType") === "candidate";
    if (command.action === "restore_recycle_item" && entityType === "candidate") {
      const before = input.beforeSnapshot as { name: string; email: string; phone: string; profile_payload: string };
      statements.push(...await refreshCandidateIdentityKeys(database, group, { id: entityId, ...before }, command.occurredAt));
    }
    if (command.action === "create_candidate" || command.action === "update_candidate" || confirmsCandidate) {
      const candidateId = confirmsCandidate ? string(input, "confirmationEntityId") : string(input, "candidateId", entityId);
      const profile = serialized(confirmsCandidate ? input.mergedProfilePayload : input.profilePayload);
      statements.push(...await refreshCandidateIdentityKeys(database, group, {
        id: candidateId,
        name: string(input, "name"), email: string(input, "email"), phone: string(input, "phone"),
        profile_payload: profile,
      }, command.occurredAt));
      statements.push(...buildCandidateWorkExperienceStatements(database, group, {
        candidateId, sourceKind: confirmsCandidate ? "resume_confirmed" : "manual",
        sourceDocId: confirmsCandidate ? string(input, "documentId", entityId) : undefined,
        profile: { currentTitle: string(input, "currentTitle"), ...JSON.parse(confirmsCandidate ? serialized(input.confirmedFields) : profile) },
        updatedAt: command.occurredAt,
      }));
    }
    if (["assign","unassign","update_requisition","delete_requisition","transition_requisition","update_position","delete_position",
      "delete_candidate","transition_application","restore_recycled_application","delete_application","schedule_interview","delete_interview",
      "submit_feedback","delete_offer_delivery","restore_recycle_item","purge_recycle_item","publish_profile"].includes(command.action)) {
      statements.push(prepareTenantUserSummaryInvalidation(database,scope,{allSubjects:true}));
    }
    try {
      await runTenantTransaction(database, scope, statements, { requiredChanges: [...requiredChanges], checks });
    } catch (error) {
      if (command.action === "restore_recycle_item" && entityType === "offer" && error instanceof Error
        && /UNIQUE constraint failed: recruitment_(offer_deliveries|background_checks)\./.test(error.message)) {
        throw expectedHttpError("state_conflict");
      }
      throw error;
    }
    if (loadAfter) lastAfter = await loadAfter();
    return lastAfter ? { item: publicRecruitmentRow(lastAfter) } : publicRecruitmentRow({ ...input, action: command.action });
  }

  return { executeAction };
}
