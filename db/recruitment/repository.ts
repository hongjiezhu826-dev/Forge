import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { publicRecruitmentRow } from "./mappers";
import { departmentWorkspaceRead } from "./departmentWorkspace";
import { createRecruitmentActionExecutor } from "./repository/actionExecution";
import { requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { recruitmentMutationChecks } from "./repository/mutationChecks";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { prepareHireReview } from './hireBackgroundCheck';
import { prepareHiredEmployeeProjection } from "../employee/hiredProjection";
import { prepareRecruitmentDocumentGuard } from "./repository/documentGuards";
import { storedObjectBelongsToGroup } from "../fileCompensations";
import { recruitmentAiWriteCheck } from "../../features/ai/recruitmentRunAccess";
import { createRecruitmentRetentionRepository } from "./repository/retention";
import { APPLICATION_LIBRARY_SOURCES, interviewActorRefs, resolveRecruitmentScope } from "./policy";
import type { RecruitmentActor } from "./types";
import { interviewFeedbackCompleteSql } from "./interviewFeedbackRoles";
import { offerTransitionGuard } from './offerApprovals';
import { canRecordEmployerHire } from '../../lib/recruitment/offlineResult';
import { hasOwnerPermissions } from '../../app/auth/roles';
import { readRoleStandard } from "../../lib/qualificationRoleStandard";
import { addRoleStandardDetails, roleStandardDetailsByVersion } from "../talentMap/roleStandards";

export type RecruitmentPersistenceAction =
  | "grant_role" | "revoke_role"
  | "create_position" | "update_position" | "delete_position"
  | "create_requisition" | "update_requisition" | "transition_requisition"
  | "assign" | "unassign" | "add_participant" | "remove_participant" | "delete_requisition"
  | "create_candidate" | "update_candidate" | "set_candidate_position_link" | "promote_candidate" | "archive_candidate" | "delete_candidate"
  | "create_application" | "transition_application" | "restore_recycled_application" | "delete_application"
  | "schedule_interview" | "update_interview_meeting_link" | "complete_interview" | "submit_feedback" | "create_decision" | "delete_interview"
  | "delete_offer_delivery" | "restore_recycle_item" | "purge_recycle_item"
  | "confirm_extraction" | "update_document_text" | "delete_document" | "review_analysis";

export type RecruitmentPersistenceCommand = {
  /** Server-composed records committed with this action, for callers handing work into recruitment. */
  relatedWrites?: (entityId: string) => readonly D1PreparedStatement[];
  action: RecruitmentPersistenceAction;
  actorUsername: string;
  occurredAt: string;
  auditId: string;
  authorizationSnapshot?: string;
  input: Record<string, unknown>;
};

export type RecruitmentDecisionMutation = {
  acknowledgeIncompleteBgCheck?:boolean;
  bgCheckOverrideReason?:unknown;
  legacyOfferEventId?: string;
  approvalId?: string;
  expectedApprovalVersion?: number;
  sentAt?: string;
  auditId?: string;
  authorizationSnapshot?: string;
  decisionId: string;
  applicationId: string;
  decision: string;
  rationale: string;
  evidencePayload: unknown;
  aiRunIds: unknown;
  actorUsername: string;
  version: number;
  expectedVersion: number;
  applicationFrom: string;
  applicationTo: string;
  applicationStatus: string;
  eventId: string;
  eventReason: string;
  occurredAt: string;
};

export type RecruitmentDecisionMutationResult = {
  decision: Record<string, unknown> | null;
  application: Record<string, unknown> | null;
};

export type RecruitmentAuditEvent = {
  id: string;
  actorUsername: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeSnapshot: unknown;
  afterSnapshot: unknown;
  metadata: unknown;
  createdAt: string;
};

export type RecruitmentRequisitionRecord = {
  id: string;
  legacyId: string;
  title: string;
  businessUnit: string;
  department: string;
  status: string;
  headcount: number;
  reason: string;
  businessReason: string;
  jobProfilePayload: string;
  hrbpUsername: string;
  approvedBy: string;
  approvedAt: string;
  version: number;
  createdBy: string;
  deletedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type RecruitmentRequisitionPatch = Partial<Omit<
  RecruitmentRequisitionRecord,
  "id" | "createdBy" | "createdAt" | "version"
>>;

export type RecruitmentWorkspaceOptions = { talentMapHandoffOnly?: boolean; candidateId?: string };

export type RecruitmentWorkspaceQuery = RecruitmentWorkspaceOptions & {
  actorUsername: string;
  elevated: boolean;
  hasLeadMembership: boolean;
};

export type RecruitmentWorkspaceRows = {
  talentMapHandoffOnly?: boolean;
  memberships: Record<string, unknown>[];
  requisitions: Record<string, unknown>[];
  positions: Record<string, unknown>[];
  assignments: Record<string, unknown>[];
  jobProfiles: Record<string, unknown>[];
  openings: Record<string, unknown>[];
  participants: Record<string, unknown>[];
  candidates: Record<string, unknown>[];
  applications: Record<string, unknown>[];
  stageEvents: Record<string, unknown>[];
  interviews: Record<string, unknown>[];
  feedback: Record<string, unknown>[];
  decisions: Record<string, unknown>[];
  documents: Record<string, unknown>[];
  analyses: Record<string, unknown>[];
  candidateArchives: Record<string, unknown>[];
  recycleItems: Record<string, unknown>[];
  legacyRecords: Record<string, unknown>[];
  people: Record<string, unknown>[];
};

export type RecruitmentRepository = {
  listWorkspaceRows(query: RecruitmentWorkspaceQuery): Promise<RecruitmentWorkspaceRows>;
  listRequisitions(): Promise<Record<string, unknown>[]>;
  findRequisition(id: string): Promise<Record<string, unknown> | null>;
  insertRequisition(input: RecruitmentRequisitionRecord): Promise<RecruitmentRequisitionRecord>;
  updateRequisition(id: string, expectedVersion: number, patch: RecruitmentRequisitionPatch): Promise<RecruitmentRequisitionRecord>;
  listApplications(): Promise<Record<string, unknown>[]>;
  findApplication(id: string): Promise<Record<string, unknown> | null>;
  insertApplication(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  updateApplication(id: string, expectedVersion: number, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  listStageEvents(applicationId: string): Promise<Record<string, unknown>[]>;
  appendStageEvent(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  listDocuments(): Promise<Record<string, unknown>[]>;
  findDocument(id: string): Promise<Record<string, unknown> | null>;
  insertDocument(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  updateDocument(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  deleteDocument(id: string): Promise<void>;
  findAnalysis(id: string): Promise<Record<string, unknown> | null>;
  insertAnalysis(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  updateAnalysis(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  executeDecisionMutation(input: RecruitmentDecisionMutation): Promise<RecruitmentDecisionMutationResult>;
  markCandidateHired(candidateId: string, updatedAt: string): Promise<void>;
  appendAuditEvent(input: RecruitmentAuditEvent): Promise<void>;
  executeAction(command: RecruitmentPersistenceCommand): Promise<Record<string, unknown>>;
};

function rows(result: D1Result<Record<string, unknown>>): Record<string, unknown>[] {
  return result.results ?? [];
}

function mapped(row: Record<string, unknown> | null): Record<string, unknown> | null {
  return row ? publicRecruitmentRow(row) : null;
}

function serialized(value: unknown, fallback = "{}") {
  return typeof value === "string" ? value : value === undefined ? fallback : JSON.stringify(value);
}

function parsedObject(value: unknown): Record<string, unknown> {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) as unknown : value;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? { ...parsed as Record<string, unknown> } : {};
  } catch {
    return {};
  }
}

function requireChanged(result: D1Result<unknown>) {
  if (!result.meta.changes) throw new Error("数据版本冲突，请刷新后重试");
}

export type ActiveRecruitmentPositionSnapshot = {
  id: string;
  title: string;
  centerId: string;
  departmentId: string;
  version: number;
};

function positionSnapshot(row: Record<string, unknown>): ActiveRecruitmentPositionSnapshot {
  return {
    id: String(row.id ?? ""),
    title: String(row.title ?? ""),
    centerId: String(row.business_unit ?? ""),
    departmentId: String(row.department ?? ""),
    version: Math.max(1, Number(row.version) || 1),
  };
}

export async function listActiveRecruitmentPositionSnapshots(
  database: D1Database,
  scope: TenantScope,
  positionIds?: readonly string[],
) {
  await revalidateTenantScope(database, scope);
  if (positionIds === undefined) {
    const positions: ActiveRecruitmentPositionSnapshot[] = [];
    for (let offset = 0; ; offset += 500) {
      const rows = await database.prepare(`SELECT id,title,business_unit,department,version
        FROM recruitment_positions WHERE account_group_id=? AND status='active' AND deleted_at=''
        ORDER BY business_unit,department,title,id LIMIT 500 OFFSET ?`)
        .bind(scope.accountGroupId, offset).all<Record<string, unknown>>();
      const page = (rows.results ?? []).map(positionSnapshot);
      positions.push(...page);
      if (page.length < 500) break;
    }
    return positions;
  }
  const ids = [...new Set(positionIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) return [];
  const found: ActiveRecruitmentPositionSnapshot[] = [];
  for (let offset = 0; offset < ids.length; offset += 200) {
    const page = ids.slice(offset, offset + 200);
    const rows = await database.prepare(`SELECT id,title,business_unit,department,version
      FROM recruitment_positions WHERE account_group_id=? AND status='active' AND deleted_at=''
        AND id IN (${page.map(() => "?").join(",")})`).bind(scope.accountGroupId, ...page).all<Record<string, unknown>>();
    found.push(...(rows.results ?? []).map(positionSnapshot));
  }
  const byId = new Map(found.map((position) => [position.id, position]));
  return ids.flatMap((id) => {
    const position = byId.get(id);
    return position ? [position] : [];
  });
}

const AUDIT_SQL = "INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)";

export async function readRecruitmentWorkspace(database: D1Database, actor: RecruitmentActor, query: RecruitmentWorkspaceOptions = {}) {
  const scope = requireTenantScope(actor);
  const group = scope.accountGroupId;
  const permissions = await resolveRecruitmentScope(database, actor);

  async function listWorkspaceRows(): Promise<RecruitmentWorkspaceRows> {
    const {read,scoped}=await departmentWorkspaceRead(database,group,permissions);
    const candidateParam = scoped ? "?3" : "?2";
    const openHandoff = `EXISTS(SELECT 1 FROM tm_handoffs h WHERE h.account_group_id=r.account_group_id
      AND h.recruitment_requisition_id<>'' AND h.recruitment_requisition_id=r.id AND h.status='open')`;
    const handoffFilter = query.talentMapHandoffOnly ? `AND ${openHandoff}` : "";
    const applicationScope = "a.id IN (SELECT id FROM visible_apps)";
    const applicationParents = `INNER JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
        INNER JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
        WHERE a.account_group_id=?1 AND a.deleted_at='' ${handoffFilter}`;
    // Resolve live links once, only if a directory or history page can have omitted them.
    let pipeline: ReturnType<typeof read> | undefined;
    async function readCandidatePage(base: string, condition: string, order: string, limit: number, match: string,
      bindings: unknown[] = [], link?: [column: string, field: "id" | "requisition_id" | "candidate_id"]) {
      const page = await read(base, condition, `ORDER BY ${order} LIMIT ${limit}`, bindings);
      if (page.results.length < limit) return page;
      if (query.candidateId) {
        const target = await read(base + " AND (" + match + ")", condition, `ORDER BY ${order} LIMIT ${limit}`, [...bindings,query.candidateId]);
        const listed = new Set(page.results.map(row => row.id));
        page.results.push(...target.results.filter(row => !listed.has(row.id)));
      }
      if (link) {
        pipeline ??= read(`SELECT a.id,a.requisition_id,a.candidate_id FROM recruitment_applications a ${applicationParents}
          AND a.status='active' AND a.current_stage NOT IN ('rejected','withdrawn','talent_pool','hired')
          AND NOT EXISTS(SELECT 1 FROM recruitment_candidate_archives z WHERE z.account_group_id=a.account_group_id
            AND z.application_id=a.id AND z.status='active')`, applicationScope, "");
        const [column, field] = link;
        const missing = new Set((await pipeline).results.map(app => app[field]));
        for (const row of page.results) missing.delete(row.id);
        if (missing.size) {
          const extra = await read(`${base} AND ${column} IN (SELECT value FROM json_each(${candidateParam}))`,
            condition, `ORDER BY ${order}`, [JSON.stringify([...missing])]);
          page.results.push(...extra.results);
        }
      }
      return page;
    }
    const candidateApps = scoped
      ? `SELECT id,req AS requisition_id FROM visible_apps WHERE candidate=${candidateParam}`
      : `SELECT id,requisition_id FROM recruitment_applications WHERE account_group_id=?1 AND candidate_id=${candidateParam} AND deleted_at=''`;
    const candidateReqs = `SELECT requisition_id FROM (${candidateApps})`;
    const candidateAppIds = `SELECT id FROM (${candidateApps})`;
    const candidateRoundIds = `SELECT id FROM recruitment_interviews WHERE account_group_id=?1 AND application_id IN (${candidateAppIds})`;
    function candidateMaterial(kind: string, id: string) {
      return `(${kind}='candidate' AND ${id}=${candidateParam}) OR (${kind}='application' AND ${id} IN (${candidateAppIds}))
        OR (${kind}='interview' AND ${id} IN (${candidateRoundIds}))`;
    }
    const archiveBase = "SELECT * FROM recruitment_candidate_archives WHERE account_group_id=?1";
    const archiveScope = "application_id IN (SELECT id FROM visible_apps)";
    const [requisitions, positions, assignments, jobProfiles, openings, participants, candidates, applications, stageEvents, interviews, feedback, decisions, documents, analyses, candidateArchives, recycleItems, legacyRecords, people] = await Promise.all([
      readCandidatePage(`SELECT r.*,${openHandoff} AS talent_map_handoff,
        COALESCE((SELECT l.position_id FROM recruitment_position_requisitions l WHERE l.account_group_id=?1 AND ( l.requisition_id=r.id ) LIMIT 1),'') AS position_id
        FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND r.deleted_at='' ${handoffFilter}`,
        "r.id IN (SELECT id FROM visible_reqs)", "r.updated_at DESC", 500, `r.id IN (${candidateReqs})`, [], ["r.id", "requisition_id"]),
      readCandidatePage(`SELECT p.*,
        (SELECT s.snapshot FROM recruitment_position_qualification_standards s WHERE s.account_group_id=p.account_group_id AND s.position_id=p.id) AS qualification_standard_snapshot,
        COALESCE((SELECT SUM(r.headcount) FROM recruitment_position_requisitions l
          INNER JOIN recruitment_requisitions r ON r.id=l.requisition_id AND r.deleted_at=''
          WHERE l.account_group_id=?1 AND r.account_group_id=?1 ${scoped ? " AND r.id IN (SELECT id FROM own_reqs)" : ""} AND ( l.position_id=p.id AND r.status NOT IN ('filled','staffed','closed','cancelled','rejected')) ),0) AS reserved_headcount
        FROM recruitment_positions p WHERE p.account_group_id=?1 AND ( p.deleted_at='' )`,
        "EXISTS(SELECT 1 FROM units WHERE center=p.business_unit AND department=p.department) OR EXISTS(SELECT 1 FROM recruitment_position_requisitions link WHERE link.account_group_id=?1 AND link.position_id=p.id AND link.requisition_id IN (SELECT value FROM json_each(?2,'$.assigned')))", "p.business_unit,p.department,p.title", 1000, `p.id IN (SELECT position_id FROM recruitment_position_requisitions WHERE account_group_id=?1 AND requisition_id IN (${candidateReqs}))`),
      read(`SELECT a.* FROM recruitment_assignments a
        INNER JOIN recruitment_requisitions r ON r.id=a.requisition_id AND r.deleted_at=''
         WHERE a.account_group_id=?1 AND r.account_group_id=?1`,
        "a.requisition_id IN (SELECT id FROM own_reqs)", "ORDER BY a.updated_at DESC LIMIT 1000"),
      read("SELECT * FROM recruitment_job_profile_versions  WHERE recruitment_job_profile_versions.account_group_id=?1",
        "requisition_id IN (SELECT id FROM visible_reqs)", "ORDER BY created_at DESC LIMIT 1000"),
      read("SELECT * FROM recruitment_openings  WHERE recruitment_openings.account_group_id=?1",
        "requisition_id IN (SELECT id FROM visible_reqs)", "ORDER BY updated_at DESC LIMIT 500"),
      read("SELECT * FROM recruitment_participants WHERE recruitment_participants.account_group_id=?1 AND ( status='active' )",
        "requisition_id IN (SELECT id FROM own_reqs)", "ORDER BY updated_at DESC LIMIT 1000"),
      readCandidatePage("SELECT * FROM recruitment_candidates WHERE recruitment_candidates.account_group_id=?1 AND ( deleted_at='' )",
        "id IN (SELECT candidate FROM visible_apps)", "updated_at DESC", 1000, `id=${candidateParam}`, [], ["id", "candidate_id"]),
      readCandidatePage(`SELECT a.*,COALESCE(l.position_id,'') AS position_id FROM recruitment_applications a
        LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
        ${applicationParents}`,
        applicationScope, "a.updated_at DESC", 2000, `a.candidate_id=${candidateParam}`, [], ["a.id", "id"]),
      read("SELECT * FROM recruitment_stage_events  WHERE recruitment_stage_events.account_group_id=?1",
        "application_id IN (SELECT id FROM visible_apps)", "ORDER BY created_at DESC LIMIT 5000"),
      readCandidatePage(`SELECT i.*,${interviewFeedbackCompleteSql} AS feedback_complete,
        EXISTS(SELECT 1 FROM recruitment_interview_feedback f WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id AND f.status='submitted'
          AND lower(f.reviewer_username) IN (SELECT value FROM json_each(${candidateParam}))) AS feedback_submitted
        FROM recruitment_interviews i WHERE i.account_group_id=?1`,
        "id IN (SELECT id FROM visible_rounds)", "updated_at DESC", 2000,
        "application_id IN (SELECT id FROM recruitment_applications WHERE account_group_id=?1 AND deleted_at='' AND candidate_id=?)",
        [JSON.stringify(interviewActorRefs(actor.username,permissions.interviewerAliases))]),
      read("SELECT * FROM recruitment_interview_feedback  WHERE recruitment_interview_feedback.account_group_id=?1",
        "interview_id IN (SELECT id FROM visible_rounds)", "ORDER BY submitted_at DESC LIMIT 5000"),
      read("SELECT * FROM recruitment_decisions  WHERE recruitment_decisions.account_group_id=?1",
        "application_id IN (SELECT id FROM visible_apps)", "ORDER BY created_at DESC LIMIT 2000"),
      readCandidatePage("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( deleted_at='' )",
        "(entity_type,entity_id) IN (SELECT kind,id FROM visible_subjects)", "updated_at DESC", 2000, candidateMaterial("entity_type","entity_id")),
      readCandidatePage("SELECT * FROM recruitment_ai_analysis_runs  WHERE recruitment_ai_analysis_runs.account_group_id=?1",
        "(subject_type,subject_id) IN (SELECT kind,id FROM visible_subjects)", "COALESCE(NULLIF(queued_at,''),started_at) DESC", 3000, candidateMaterial("subject_type","subject_id")),
      read(archiveBase, archiveScope, "ORDER BY archived_at DESC LIMIT 3000"),
      read(`SELECT ri.id,ri.account_group_id,ri.entity_type,ri.entity_id,ri.title,ri.status,ri.deleted_by,ri.deleted_at,
        ri.restored_by,ri.restored_at,ri.created_at,ri.updated_at,
        CASE WHEN ri.entity_type='offer' THEN json_object(
          'entity', json_object('application_id',json_extract(ri.snapshot_payload,'$.entity.application_id'),
            'status',json_extract(ri.snapshot_payload,'$.entity.status'),'values_json',json_extract(ri.snapshot_payload,'$.entity.values_json')),
          'companyName',json_extract(ri.snapshot_payload,'$.companyName'),'positionTitle',json_extract(ri.snapshot_payload,'$.positionTitle'),
          'businessUnit',json_extract(ri.snapshot_payload,'$.businessUnit'),'department',json_extract(ri.snapshot_payload,'$.department'))
        ELSE ri.snapshot_payload END AS snapshot_payload
        FROM recruitment_recycle_items ri WHERE ri.account_group_id=?1 AND ri.status='active'`,
        `ri.entity_type='offer' AND (lower(ri.deleted_by)=lower(json_extract(?2,'$.username')) OR
          json_extract(ri.snapshot_payload,'$.entity.application_id') IN (SELECT id FROM visible_apps WHERE req IN (SELECT id FROM own_reqs)))`,
        "ORDER BY deleted_at DESC LIMIT 3000"),
      scoped ? {results:[]} as unknown as D1Result<Record<string, unknown>> : database.prepare("SELECT * FROM recruitment_library_records WHERE recruitment_library_records.account_group_id=?1 AND ( kind='job' OR lower(username)=lower(?2) OR ?3=1 ) ORDER BY updated_at DESC LIMIT 3000").bind(group, scope.actorUsername, permissions.elevated ? 1 : 0).all<Record<string, unknown>>(),
      read(`SELECT u.username,u.display_name,m.role,u.status FROM account_group_memberships m
        JOIN forge_users u ON u.id=m.user_id AND u.status='active'
        WHERE m.account_group_id=?1 AND m.status='active'
          AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')`,
        "lower(u.username) IN (SELECT lower(name) FROM visible_people)", "ORDER BY lower(u.display_name),lower(u.username)"),
    ]);
    const positionRows = rows(positions);
    const applicationRows = rows(applications);
    if (candidateArchives.results.length === 3000) {
      // An old archive can still hide an application on the recent page or a candidate card.
      const archived = new Set(candidateArchives.results.filter(row => row.status === "active").map(row => row.application_id));
      const missing = applicationRows.filter(row => row.status === "active" && !archived.has(row.id)).map(row => row.id);
      if (missing.length) {
        const extra = await read(`${archiveBase} AND status='active' AND application_id IN (SELECT value FROM json_each(${candidateParam}))`,
          archiveScope, "ORDER BY archived_at DESC", [JSON.stringify(missing)]);
        candidateArchives.results.push(...extra.results);
      }
    }
    const peopleRows = rows(people);
    const listedNames = new Set(peopleRows.map(person => String(person.username).toLowerCase()));
    const missingOwners = [...new Set(applicationRows.map(row => String(row.recruiter_username || "").toLowerCase())
      .filter(name => name && !listedNames.has(name)))];
    if (missingOwners.length) {
      // Resolve names on visible applications without adding historical owners to assignment choices.
      const owners = await database.prepare(`SELECT u.username,u.display_name,m.role,u.status,1 AS display_only
        FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id
        WHERE m.account_group_id=?1 AND lower(u.username) IN (SELECT value FROM json_each(?2))`)
        .bind(group, JSON.stringify(missingOwners)).all<Record<string, unknown>>();
      peopleRows.push(...rows(owners));
    }
    const standardRows = [...positionRows, ...applicationRows].map(row => ({ row, snapshot: readRoleStandard(row.qualification_standard_snapshot) }));
    const details = await roleStandardDetailsByVersion(database, group, standardRows.map(({ snapshot }) => snapshot));
    for (const { row, snapshot } of standardRows) {
      const enriched = addRoleStandardDetails(snapshot, details);
      if (enriched !== snapshot) row.qualification_standard_snapshot = JSON.stringify(enriched);
    }
    return {
      memberships: [], requisitions: rows(requisitions), positions: positionRows, assignments: rows(assignments),
      jobProfiles: rows(jobProfiles), openings: rows(openings), participants: rows(participants), candidates: rows(candidates),
      applications: applicationRows, stageEvents: rows(stageEvents), interviews: rows(interviews), feedback: rows(feedback),
      decisions: rows(decisions), documents: rows(documents), analyses: rows(analyses), candidateArchives: rows(candidateArchives),
      recycleItems: rows(recycleItems), legacyRecords: rows(legacyRecords), people: peopleRows,
      ...(query.talentMapHandoffOnly && { talentMapHandoffOnly: true }),
    };
  }

  return { scope: permissions, rows: await listWorkspaceRows() };
}

export function createRecruitmentRepository(database: D1Database, context?: TenantScope): RecruitmentRepository {
  const scope = requireTenantScope({ accountGroup: context });
  const group = scope.accountGroupId;
  const ready = () => revalidateTenantScope(database, scope);
  const actor = { username: scope.actorUsername, userId: scope.actorUserId, role: scope.effectiveRole, accountGroup: scope };
  const write = async (entityType: string, entityId: string, statement: D1PreparedStatement, checks: D1PreparedStatement[] = []) => {
    // Compatibility calls are internal business maintenance for Owner and HRVP.
    if (!hasOwnerPermissions(scope.effectiveRole)) throw expectedHttpError("access_denied");
    const audit = database.prepare(AUDIT_SQL).bind(group, crypto.randomUUID(), scope.actorUsername,
      "compatibility_write", entityType, entityId, "{}", "{}", "{}", new Date().toISOString());
    return (await runTenantTransaction(database, scope, [statement, audit], { requiredChanges: [0, 1], checks }))[0];
  };

  async function listWorkspaceRows(query: RecruitmentWorkspaceQuery): Promise<RecruitmentWorkspaceRows> {
    if (query.actorUsername.toLowerCase() !== scope.actorUsername.toLowerCase()) throw expectedHttpError("access_denied");
    return (await readRecruitmentWorkspace(database, actor, query)).rows;
  }

  async function listRequisitions() {
    await ready();
    const result = await database.prepare(`SELECT r.*,COALESCE((SELECT l.position_id FROM recruitment_position_requisitions l WHERE l.account_group_id=?1 AND ( l.requisition_id=r.id ) LIMIT 1),'') AS position_id
      FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND ( r.deleted_at='' ) ORDER BY r.updated_at DESC LIMIT 500`).bind(group).all<Record<string, unknown>>();
    return rows(result).map(publicRecruitmentRow);
  }

  async function findRequisition(id: string) {
    await ready();
    return mapped(await database.prepare(`SELECT r.*,
      COALESCE((SELECT l.position_id FROM recruitment_position_requisitions l WHERE l.account_group_id=?1 AND ( l.requisition_id=r.id ) LIMIT 1),'') AS position_id
      FROM recruitment_requisitions r WHERE r.account_group_id=?1 AND ( r.id=?2 AND r.deleted_at='') `).bind(group, id).first<Record<string, unknown>>());
  }

  async function insertRequisition(input: RecruitmentRequisitionRecord) {
    await ready();
    await write("requisition", input.id, database.prepare("INSERT INTO recruitment_requisitions(account_group_id,id,legacy_id,title,business_unit,department,status,headcount,reason,business_reason,job_profile_payload,hrbp_username,approved_by,approved_at,version,created_by,deleted_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)")
      .bind(group, input.id, input.legacyId, input.title, input.businessUnit, input.department, input.status, input.headcount, input.reason, input.businessReason, input.jobProfilePayload, input.hrbpUsername, input.approvedBy, input.approvedAt, input.version, scope.actorUsername, input.deletedAt, input.createdAt, input.updatedAt));
    return (await findRequisition(input.id)) as RecruitmentRequisitionRecord;
  }

  async function updateRequisition(id: string, expectedVersion: number, patch: RecruitmentRequisitionPatch) {
    await ready();
    const before = await findRequisition(id) as RecruitmentRequisitionRecord | null;
    if (!before) throw new Error("招聘需求不存在");
    const next = { ...before, ...patch };
    const result = await write("requisition", id, database.prepare("UPDATE recruitment_requisitions SET title=?2,business_unit=?3,department=?4,headcount=?5,reason=?6,business_reason=?7,job_profile_payload=?8,hrbp_username=?9,approved_by=?10,approved_at=?11,status=?12,deleted_at=?13,version=version+1,updated_at=?14 WHERE recruitment_requisitions.account_group_id=?1 AND ( id=?15 AND version=?16) ")
      .bind(group, next.title, next.businessUnit, next.department, next.headcount, next.reason, next.businessReason, serialized(next.jobProfilePayload), next.hrbpUsername, next.approvedBy, next.approvedAt, next.status, next.deletedAt, next.updatedAt, id, expectedVersion));
    requireChanged(result);
    return (await findRequisition(id)) as RecruitmentRequisitionRecord;
  }

  async function listApplications() {
    await ready();
    const result = await database.prepare("SELECT * FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( deleted_at='' ) ORDER BY updated_at DESC LIMIT 2000").bind(group).all<Record<string, unknown>>();
    return rows(result).map(publicRecruitmentRow);
  }

  async function findApplication(id: string) {
    await ready();
    return mapped(await database.prepare("SELECT * FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, id).first<Record<string, unknown>>());
  }

  async function insertApplication(input: Record<string, unknown>) {
    if (input.currentStage && input.currentStage !== 'new') throw expectedHttpError('state_conflict');
    await ready();
    await write("application", String(input.id), database.prepare("INSERT INTO recruitment_applications(account_group_id,id,legacy_id,candidate_id,requisition_id,current_stage,status,source,recruiter_username,version,deleted_at,created_by,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)")
      .bind(group, input.id, input.legacyId ?? "", input.candidateId, input.requisitionId, input.currentStage ?? "new", input.status ?? "active", input.source ?? "", input.recruiterUsername ?? "", input.version ?? 1, input.deletedAt ?? "", scope.actorUsername, input.createdAt, input.updatedAt), [
        tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at='')", group, input.candidateId),
        tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_requisitions WHERE account_group_id=? AND id=? AND deleted_at='')", group, input.requisitionId),
      ]);
    return (await findApplication(String(input.id))) ?? {};
  }

  async function updateApplication(id: string, expectedVersion: number, patch: Record<string, unknown>) {
    await ready();
    const before = await findApplication(id);
    if (!before) throw new Error("招聘申请不存在");
    if (patch.currentStage !== undefined && patch.currentStage !== before.currentStage) throw expectedHttpError('state_conflict');
    const next = { ...before, ...patch };
    const result = await write("application", id, database.prepare("UPDATE recruitment_applications SET current_stage=?2,status=?3,source=?4,recruiter_username=?5,deleted_at=?6,version=version+1,updated_at=?7 WHERE recruitment_applications.account_group_id=?1 AND ( id=?8 AND version=?9) ")
      .bind(group, next.currentStage, next.status, next.source, next.recruiterUsername, next.deletedAt, next.updatedAt, id, expectedVersion));
    requireChanged(result);
    return (await findApplication(id)) ?? {};
  }

  async function listStageEvents(applicationId: string) {
    await ready();
    const result = await database.prepare("SELECT * FROM recruitment_stage_events WHERE recruitment_stage_events.account_group_id=?1 AND ( application_id=?2 ) ORDER BY created_at DESC").bind(group, applicationId).all<Record<string, unknown>>();
    return rows(result).map(publicRecruitmentRow);
  }

  async function appendStageEvent(input: Record<string, unknown>) {
    await ready();
    await write("application", String(input.applicationId), database.prepare("INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)")
      .bind(group, input.id, input.applicationId, input.fromStage ?? "", input.toStage, input.reason ?? "", input.evidence ?? "", scope.actorUsername, input.idempotencyKey ?? "", input.createdAt));
    return mapped(await database.prepare("SELECT * FROM recruitment_stage_events WHERE recruitment_stage_events.account_group_id=?1 AND ( id=?2) ").bind(group, input.id).first<Record<string, unknown>>()) ?? {};
  }

  async function listDocuments() {
    await ready();
    const result = await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( deleted_at='' ) ORDER BY updated_at DESC LIMIT 2000").bind(group).all<Record<string, unknown>>();
    return rows(result).map(publicRecruitmentRow);
  }

  async function findDocument(id: string) {
    await ready();
    return mapped(await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, id).first<Record<string, unknown>>());
  }

  async function insertDocument(input: Record<string, unknown>) {
    await ready();
    if (!storedObjectBelongsToGroup(group, String(input.objectKey || ""))) throw expectedHttpError("access_denied");
    const guard = await prepareRecruitmentDocumentGuard(database, actor, String(input.entityType), String(input.entityId));
    await write("document", String(input.id), database.prepare("INSERT INTO recruitment_documents(account_group_id,id,entity_type,entity_id,document_type,object_key,original_name,content_type,size,sha256,extraction_status,extracted_text,proposed_fields,confirmed_fields,access_level,retention_until,extraction_error,uploaded_by,version,deleted_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)")
      .bind(group, input.id, input.entityType, input.entityId, input.documentType ?? "attachment", input.objectKey, input.originalName, input.contentType, input.size, input.sha256 ?? "", input.extractionStatus ?? "pending", input.extractedText ?? "", serialized(input.proposedFields), serialized(input.confirmedFields), input.accessLevel ?? "restricted", input.retentionUntil ?? "", input.extractionError ?? "", scope.actorUsername, input.version ?? 1, input.deletedAt ?? "", input.createdAt, input.updatedAt), guard.checks);
    return (await findDocument(String(input.id))) ?? {};
  }

  async function updateDocument(id: string, patch: Record<string, unknown>) {
    await ready();
    const raw = await database.prepare("SELECT * FROM recruitment_documents WHERE recruitment_documents.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, id).first<Record<string, unknown>>();
    if (!raw) throw new Error("招聘文档不存在");
    const before = publicRecruitmentRow(raw);
    const guard = await prepareRecruitmentDocumentGuard(database, actor, String(raw.entity_type), String(raw.entity_id), raw);
    const next = { ...before, ...patch };
    await write("document", id, database.prepare("UPDATE recruitment_documents SET extracted_text=?2,proposed_fields=?3,confirmed_fields=?4,extraction_status=?5,extraction_error=?6,access_level=?7,retention_until=?8,version=version+1,updated_at=?9 WHERE recruitment_documents.account_group_id=?1 AND ( id=?10) ")
      .bind(group, next.extractedText, serialized(next.proposedFields), serialized(next.confirmedFields), next.extractionStatus, next.extractionError, next.accessLevel, next.retentionUntil, next.updatedAt, id), guard.checks);
    return (await findDocument(id)) ?? {};
  }

  async function deleteDocument(id: string) {
    await ready();
    const { createBoundRecruitmentDocumentPersistence } = await import("./repository/legacy");
    await createBoundRecruitmentDocumentPersistence(database, new Date().toISOString(), () => crypto.randomUUID())
      .deleteRecruitmentDocument(actor, id);
  }

  async function findAnalysis(id: string) {
    await ready();
    return mapped(await database.prepare("SELECT * FROM recruitment_ai_analysis_runs WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?2) ").bind(group, id).first<Record<string, unknown>>());
  }

  async function insertAnalysis(input: Record<string, unknown>) {
    await ready();
    await write("analysis", String(input.id), database.prepare("INSERT INTO recruitment_ai_analysis_runs(account_group_id,id,legacy_id,analysis_type,subject_type,subject_id,requisition_id,application_id,model,prompt_version,schema_version,version,input_snapshot,output_snapshot,status,queued_at,progress_phase,progress_percent,heartbeat_at,cancel_requested_at,review_status,reviewed_by,review_note,supersedes_run_id,error_message,created_by,started_at,completed_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?26,?27,?28,?29)")
      .bind(group, input.id, input.legacyId ?? "", input.analysisType, input.subjectType, input.subjectId, input.requisitionId ?? "", input.applicationId ?? "", input.model, input.promptVersion, input.schemaVersion, input.version ?? 1, serialized(input.inputSnapshot), serialized(input.outputSnapshot), input.status ?? "queued", input.queuedAt ?? "", input.progressPhase ?? "queued", input.progressPercent ?? 0, input.heartbeatAt ?? "", input.cancelRequestedAt ?? "", input.reviewStatus ?? "pending", input.reviewedBy ?? "", input.reviewNote ?? "", input.supersedesRunId ?? "", input.errorMessage ?? "", scope.actorUsername, input.startedAt ?? "", input.completedAt ?? "", input.updatedAt), [recruitmentAiWriteCheck(database, scope, { id: String(input.id), account_group_id: group, subject_type: input.subjectType, subject_id: input.subjectId,
        requisition_id: input.requisitionId || "", application_id: input.applicationId || "", analysis_type: input.analysisType, input_snapshot: serialized(input.inputSnapshot) })]);
    return (await findAnalysis(String(input.id))) ?? {};
  }

  async function updateAnalysis(id: string, patch: Record<string, unknown>) {
    await ready();
    const before = await findAnalysis(id);
    if (!before) throw new Error("招聘分析不存在");
    const next = { ...before, ...patch };
    await write("analysis", id, database.prepare("UPDATE recruitment_ai_analysis_runs SET status=?2,output_snapshot=?3,progress_phase=?4,progress_percent=?5,heartbeat_at=?6,cancel_requested_at=?7,review_status=?8,reviewed_by=?9,review_note=?10,error_message=?11,completed_at=?12,updated_at=?13 WHERE recruitment_ai_analysis_runs.account_group_id=?1 AND ( id=?14) ")
      .bind(group, next.status, serialized(next.outputSnapshot), next.progressPhase, next.progressPercent, next.heartbeatAt, next.cancelRequestedAt, next.reviewStatus, next.reviewedBy, next.reviewNote, next.errorMessage, next.completedAt, next.updatedAt, id), [recruitmentAiWriteCheck(database, scope, {
        id, account_group_id: group, subject_type: before.subjectType, subject_id: before.subjectId,
        requisition_id: before.requisitionId, application_id: before.applicationId, analysis_type: before.analysisType,
        input_snapshot: serialized(before.inputSnapshot) })]);
    return (await findAnalysis(id)) ?? {};
  }

  async function executeDecisionMutation(input: RecruitmentDecisionMutation): Promise<RecruitmentDecisionMutationResult> {
    await ready();
    if (input.actorUsername.toLowerCase() !== scope.actorUsername.toLowerCase()) throw expectedHttpError("access_denied");
    if (input.decision === "recommend_hire" && (input.applicationFrom !== "interview" || input.applicationTo)) throw expectedHttpError("state_conflict");
    if (input.decision === "employer_hire" && (!canRecordEmployerHire(input.applicationFrom) || input.applicationTo)) throw expectedHttpError("state_conflict");
    const before = await findApplication(input.applicationId);
    if (!before) throw expectedHttpError("resource_not_found");
    const librarySource = APPLICATION_LIBRARY_SOURCES[input.applicationTo];
    const retainedCandidate = librarySource ? await database.prepare("SELECT id,version,status,profile_payload FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(group, before.candidateId).first<{ id: string; version: number; status: string; profile_payload: string }>() : null;
    if (librarySource && !retainedCandidate) throw expectedHttpError("resource_not_found");
    const statements = [database.prepare(`INSERT INTO recruitment_decisions(account_group_id,id,application_id,decision,rationale,evidence_payload,ai_run_ids,decided_by,version,created_at,updated_at)
          SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11 FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( id=?12 AND version=?13 AND deleted_at='') `)
      .bind(group, input.decisionId, input.applicationId, input.decision, input.rationale, serialized(input.evidencePayload), serialized(input.aiRunIds, "[]"), scope.actorUsername, input.version, input.occurredAt, input.occurredAt, input.applicationId, input.expectedVersion)];
    if (input.applicationTo) statements.push(
      database.prepare("UPDATE recruitment_applications SET current_stage=?2,status=?3,version=version+1,updated_at=?4 WHERE recruitment_applications.account_group_id=?1 AND ( id=?5 AND version=?6 AND EXISTS (SELECT 1 FROM recruitment_decisions WHERE recruitment_decisions.account_group_id=?1 AND ( id=?7) )) ")
        .bind(group, input.applicationTo, input.applicationStatus, input.occurredAt, input.applicationId, input.expectedVersion, input.decisionId),
      database.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
              SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10 WHERE EXISTS (SELECT 1 FROM recruitment_decisions WHERE recruitment_decisions.account_group_id=?1 AND ( id=?11) )`)
        .bind(group, input.eventId, input.applicationId, input.applicationFrom, input.applicationTo, input.eventReason, input.rationale, scope.actorUsername, `decision:${input.decisionId}`, input.occurredAt, input.decisionId),
    );
    if (retainedCandidate) statements.push(database.prepare("UPDATE recruitment_candidates SET status='active',profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''")
      .bind(serialized({ ...parsedObject(retainedCandidate.profile_payload), libraryEntrySource: librarySource }), input.occurredAt, group, retainedCandidate.id, retainedCandidate.version));
    const auditId = input.auditId || crypto.randomUUID();
    const review = input.applicationTo === "hired" ? await prepareHireReview(database,scope,input.applicationId,input.occurredAt,input) : null;
    if (review) statements.push(...review.statements);
    const projection = input.applicationTo === "hired" ? await prepareHiredEmployeeProjection(database, scope,
      input.applicationId, input.occurredAt, String(parsedObject(input.evidencePayload).hireDate || ""), true) : null;
    if (projection) statements.push(...projection.statements);
    statements.push(database.prepare(AUDIT_SQL).bind(group, auditId, scope.actorUsername, "create_decision", "decision", input.decisionId,
      "{}", serialized({ decision: input.decision, rationale: input.rationale, evidence: input.evidencePayload }),
      serialized({ applicationId: input.applicationId, eventId: input.eventId }), input.occurredAt));
    if (input.applicationTo) statements.push(database.prepare(AUDIT_SQL).bind(group, `${auditId}:transition`, scope.actorUsername,
      "decision_transition", "application", input.applicationId, serialized(before), serialized({ ...before, currentStage: input.applicationTo, status: input.applicationStatus, version: input.expectedVersion + 1 }),
      serialized({ decisionId: input.decisionId, eventId: input.eventId }), input.occurredAt));
    const checks = recruitmentMutationChecks(database, scope, { action: "create_decision", actorUsername: scope.actorUsername,
      auditId, occurredAt: input.occurredAt, authorizationSnapshot: input.authorizationSnapshot,
      input: { applicationId: input.applicationId, toStage:input.applicationTo, legacyOfferEventId:input.legacyOfferEventId, aiRunIds: input.aiRunIds } }, "decision", input.decisionId);
    if (input.applicationTo === 'offer') {
      const guard = await offerTransitionGuard(database, scope, { applicationId: input.applicationId, approvalId: input.approvalId,
        expectedApprovalVersion: input.expectedApprovalVersion, expectedApplicationVersion: input.expectedVersion,
        sentAt: input.sentAt, evidence: String(parsedObject(input.evidencePayload).evidence || '') }, input.occurredAt);
      checks.push(...guard.checks); if (guard.consume) statements.push(guard.consume);
    }
    checks.push(tenantTransactionCheck(database, "EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND version=? AND current_stage=? AND deleted_at='')",
      group, input.applicationId, input.expectedVersion, input.applicationFrom));
    if (retainedCandidate) checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM recruitment_candidates c
      JOIN recruitment_applications a ON a.account_group_id=c.account_group_id AND a.candidate_id=c.id
      WHERE c.account_group_id=? AND c.id=? AND c.version=? AND c.status=? AND c.deleted_at=''
        AND a.id=? AND a.version=? AND a.deleted_at='')`,
      group, retainedCandidate.id, retainedCandidate.version, retainedCandidate.status, input.applicationId, input.expectedVersion));
    const requiredChanges = statements.map((_,index)=>index);
    if (review) {checks.push(...review.checks);statements.push(review.handoff);}
    statements.push(prepareTenantUserSummaryInvalidation(database,scope,{allSubjects:true}));
    const results = await runTenantTransaction(database, scope, statements, { checks: [...checks, ...(projection?.checks || [])], requiredChanges });
    requireChanged(results[0]);
    const decision = await database.prepare("SELECT * FROM recruitment_decisions WHERE recruitment_decisions.account_group_id=?1 AND ( id=?2) ").bind(group, input.decisionId).first<Record<string, unknown>>();
    const application = await database.prepare("SELECT * FROM recruitment_applications WHERE recruitment_applications.account_group_id=?1 AND ( id=?2 AND deleted_at='' ) ").bind(group, input.applicationId).first<Record<string, unknown>>();
    return { decision, application };
  }

  async function markCandidateHired(candidateId: string, updatedAt: string) {
    return createRecruitmentRetentionRepository(database, {
      id: (prefix) => `${prefix}-${crypto.randomUUID()}`, object: parsedObject, parse: parsedObject, json: serialized,
    }, scope).markCandidateHired(candidateId, updatedAt);
  }

  async function appendAuditEvent(input: RecruitmentAuditEvent) {
    await ready();
    await write("audit", input.id, database.prepare(AUDIT_SQL).bind(group,
      input.id, scope.actorUsername, input.action, input.entityType, input.entityId,
      serialized(input.beforeSnapshot), serialized(input.afterSnapshot), serialized(input.metadata), input.createdAt,
    ));
  }

  const { executeAction } = createRecruitmentActionExecutor(database, executeDecisionMutation, scope);

  return {
    listWorkspaceRows,
    listRequisitions,
    findRequisition,
    insertRequisition,
    updateRequisition,
    listApplications,
    findApplication,
    insertApplication,
    updateApplication,
    listStageEvents,
    appendStageEvent,
    listDocuments,
    findDocument,
    insertDocument,
    updateDocument,
    deleteDocument,
    findAnalysis,
    insertAnalysis,
    updateAnalysis,
    executeDecisionMutation,
    markCandidateHired,
    appendAuditEvent,
    executeAction,
  };
}
