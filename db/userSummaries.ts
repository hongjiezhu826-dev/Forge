import { env } from "cloudflare:workers";
import { requireTenantScope, resolveAccountGroupContext, revalidateTenantScope } from "../app/auth/accountGroupContext";
import { activeUserRoleSql, type UserRole } from "../app/auth/roles";
import { businessDate } from "../app/projects/taskDeadline";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import { tenantMutationGuard } from "./tenantScope";

import { probationTaskQuery } from "./probationTasks";
import { hrRole } from "./probation/access";
import { pendingProbationIntake } from "./probation/intakeQueue";
import { verifiedInterviewerIds } from "./recruitment/interviewDirectory";
import { hasRecruitmentWorkbenchAccess } from "./recruitment/policy";
import { pendingNativeOfferApprovalCountSql, pendingNativeOfferIssuerCountSql } from "./recruitment/offerDeliveryNotifications";
import { pendingDirectoryAssessments } from "./talentMap/assessmentDirectory";

const WORKSPACE = "ws_default";
export type UserSummary = { workspaceId: string; pendingCount: number; unreadCount: number; approvalCount: number; riskCount: number; dueTodayCount: number; updatedAt: string };
export type UserSummaryProjection = UserSummary & { messageUnreadCount: number; projectionRole: UserRole; projectionVersion: 2; stale: false };
export type UserSummaryReconciliationResult = { attempted: number; refreshed: number; failed: number };
type ProjectionRow = { workspace_id: string; pending_count: number; unread_count: number; message_unread_count: number; approval_count: number;
  risk_count: number; due_today_count: number; updated_at: string; projection_role: UserRole; projection_version: number; is_stale: number;
  assessment_due_at: string | null };

function emptySummary(): UserSummary {
  return { workspaceId: WORKSPACE, pendingCount: 0, unreadCount: 0, approvalCount: 0, riskCount: 0, dueTodayCount: 0, updatedAt: "" };
}
function summary(row: ProjectionRow): UserSummary {
  // Keep the single open directory invitation out of the stored counts. Its
  // identity or roster eligibility can change independently of the cache.
  return { workspaceId: row.workspace_id, pendingCount: Number(row.pending_count || 0) + Number(row.assessment_due_at !== null),
    unreadCount: Number(row.unread_count || 0), approvalCount: Number(row.approval_count || 0), riskCount: Number(row.risk_count || 0),
    dueTodayCount: Number(row.due_today_count || 0) + Number(row.assessment_due_at === businessDate()), updatedAt: row.updated_at };
}
function projection(row: ProjectionRow): UserSummaryProjection {
  return { ...summary(row), messageUnreadCount: Number(row.message_unread_count || 0), projectionRole: row.projection_role, projectionVersion: 2, stale: false };
}
async function actorScope(db: D1Database, username: string, role: UserRole | undefined, accountGroup?: AccountGroupContext) {
  const scope = await revalidateTenantScope(db, requireTenantScope({ accountGroup }));
  if (scope.actorUsername.toLowerCase() !== username.toLowerCase() || (role && scope.effectiveRole !== role)) throw expectedHttpError("access_denied");
  return scope;
}

const SUBJECT_SQL = `SELECT users.id,users.username,groups.id AS account_group_id,
    CASE WHEN users.platform_role='platform_owner' THEN 'owner' ELSE ${activeUserRoleSql('member.role')} END AS role
  FROM forge_users users JOIN account_groups groups ON groups.status='active'
  LEFT JOIN account_group_memberships member ON member.user_id=users.id AND member.account_group_id=groups.id AND member.status='active'
  WHERE users.status='active' AND (users.platform_role='platform_owner' OR member.user_id IS NOT NULL)
    AND (users.platform_role='platform_owner' OR member.role IN ('owner','site_admin','hrvp','hr_specialist','recruitment_specialist','compensation_performance','department_manager','hrbp','admin','member','visitor'))
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=users.id AND reset.resolved_at='')`;

const genericAction = `NOT (action.source_type='approval' AND EXISTS(
  SELECT 1 FROM forge_approvals mirror WHERE mirror.account_group_id=action.account_group_id
    AND mirror.id=action.source_id AND mirror.entity_type='recruitment-offer'))`;

function lifecycleCounts(scope: TenantScope) {
  const tasks = probationTaskQuery(scope);
  const hr = hrRole(scope);
  const offers = `SELECT count(*) FROM recruitment_offer_approval_links l
    JOIN forge_approvals a ON a.account_group_id=l.account_group_id AND a.id=l.approval_id
    JOIN recruitment_applications app ON app.account_group_id=l.account_group_id AND app.id=l.application_id AND app.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=app.account_group_id AND r.id=app.requisition_id AND r.deleted_at=''
    WHERE l.account_group_id=u.account_group_id AND l.approver_user_id=u.id AND a.entity_type='recruitment-offer'
      AND lower(a.approver_username)=lower(u.username) AND lower(a.requester_username)<>lower(u.username)
      AND a.status='pending' AND l.retired_at='' AND l.consumed_at='' AND l.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND app.version=json_extract(l.snapshot_json,'$.applicationVersion') AND r.version=json_extract(l.snapshot_json,'$.requisitionVersion')
      AND EXISTS(SELECT 1 FROM recruitment_job_profile_versions p WHERE p.account_group_id=l.account_group_id
        AND p.requisition_id=r.id AND p.id=json_extract(l.snapshot_json,'$.profileVersionId') AND p.status='published'
        AND p.payload=json_extract(l.snapshot_json,'$.profilePayload'))
      AND NOT EXISTS(SELECT 1 FROM recruitment_position_requisitions x LEFT JOIN recruitment_positions p
        ON p.account_group_id=x.account_group_id AND p.id=x.position_id WHERE x.account_group_id=l.account_group_id AND x.requisition_id=r.id
        AND (p.id IS NOT json_extract(l.snapshot_json,'$.positionId') OR p.version IS NOT json_extract(l.snapshot_json,'$.positionVersion') OR p.deleted_at<>''))
      AND (json_extract(l.snapshot_json,'$.positionId') IS NULL OR EXISTS(SELECT 1 FROM recruitment_position_requisitions x
        WHERE x.account_group_id=l.account_group_id AND x.requisition_id=r.id AND x.position_id=json_extract(l.snapshot_json,'$.positionId')))
      AND (${hasRecruitmentWorkbenchAccess(scope.effectiveRole) ? "1" : scope.effectiveRole === "member" ? `EXISTS(
        SELECT 1 FROM recruitment_assignments x WHERE x.account_group_id=r.account_group_id AND x.requisition_id=r.id
          AND lower(x.username)=lower(u.username) AND (x.assignment_role='recruitment_lead' OR
            (x.assignment_role='hrbp' AND lower(u.username) IN (lower(r.created_by),lower(r.hrbp_username)))))` : "0"}))
    + (${pendingNativeOfferApprovalCountSql})`;
  const offersTotal = `(${offers}`;
  const waiting = `(SELECT count(*) FROM (${tasks.sql}))
    ${hr ? "+ (SELECT count(*) " + pendingProbationIntake + ")" : ""}
    + (SELECT count(*) FROM tm_handoffs h WHERE h.account_group_id=u.account_group_id AND lower(h.recipient)=lower(u.username) AND h.status='open')
    + (SELECT count(*) FROM recruitment_interviews i
      JOIN recruitment_applications app ON app.account_group_id=i.account_group_id AND app.id=i.application_id AND app.deleted_at=''
      JOIN recruitment_requisitions r ON r.account_group_id=app.account_group_id AND r.id=app.requisition_id AND r.deleted_at=''
      JOIN recruitment_candidates c ON c.account_group_id=app.account_group_id AND c.id=app.candidate_id AND c.deleted_at=''
      WHERE i.account_group_id=u.account_group_id AND i.status<>'cancelled' AND EXISTS(
        SELECT 1 FROM json_each(i.interviewer_usernames) interviewer WHERE lower(interviewer.value) IN (SELECT ref FROM interview_refs))
      AND NOT EXISTS(SELECT 1 FROM recruitment_interview_feedback f WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id
        AND f.status='submitted' AND lower(f.reviewer_username) IN (SELECT ref FROM interview_refs)))
    + (SELECT count(*) FROM employee_development_actions d JOIN employee_development_plans p
        ON p.account_group_id=d.account_group_id AND p.id=d.plan_id AND p.employee_id=d.employee_id
      WHERE d.account_group_id=u.account_group_id AND d.communicated=1 AND (
        (d.status='open' AND EXISTS(SELECT 1 FROM employee_account_bindings b JOIN employee_records e
          ON e.account_group_id=b.account_group_id AND e.id=b.employee_id AND e.status='active' AND e.deleted_at=''
          AND e.employment_status IN ('active','probation') WHERE b.account_group_id=d.account_group_id
          AND b.employee_id=d.employee_id AND b.user_id=u.id))
        OR (d.status='submitted' AND d.reviewer_user_id=u.id AND NOT EXISTS(SELECT 1 FROM employee_account_bindings b
          WHERE b.account_group_id=d.account_group_id AND b.employee_id=d.employee_id AND b.user_id=u.id))))
    + (${pendingNativeOfferIssuerCountSql})`;
  return {offers:offersTotal,waiting,bindings:[...tasks.args,...(hr ? [scope.accountGroupId] : [])]};
}
/** Restricted system projection: current DB subject facts only, no business mutation or fabricated Owner session. */
async function refreshGroupSubject(db: D1Database, groupId: string, userId: string, authorization?: TenantScope, eventId?: string) {
  let scope = authorization;
  if (!scope) {
    const subject = await db.prepare(SUBJECT_SQL + " AND groups.id=? AND users.id=?").bind(groupId,userId).first<{username:string}>();
    if (!subject) return null;
    scope = requireTenantScope({accountGroup:await resolveAccountGroupContext(db,{userId,username:subject.username},groupId)});
  }
  const guard = tenantMutationGuard(scope);
  const counts = lifecycleCounts(scope);
  const now = new Date();
  const assessment = pendingDirectoryAssessments(scope);
  const event = eventId ? `AND EXISTS(SELECT 1 FROM forge_activity_events event
    WHERE event.account_group_id=u.account_group_id AND event.id=? AND lower(event.username)=lower(u.username))` : "";
  const row = await db.prepare(`WITH subject AS (${SUBJECT_SQL} AND groups.id=? AND users.id=?),
    interview_refs(ref) AS (SELECT lower(username) FROM subject WHERE lower(username) NOT LIKE 'feishu:%'
      UNION SELECT 'feishu:' || id FROM (${verifiedInterviewerIds})),
    counts AS (SELECT u.*,CASE WHEN u.role='visitor' THEN 0 ELSE (${counts.offers}) END offer_count,
      CASE WHEN u.role='visitor' THEN 0 ELSE (${counts.waiting}) END waiting_count FROM subject u)
    INSERT INTO forge_user_summaries(account_group_id,workspace_id,username,pending_count,unread_count,message_unread_count,
      approval_count,risk_count,due_today_count,projection_role,projection_version,is_stale,updated_at)
    SELECT u.account_group_id,'${WORKSPACE}',u.username,
      u.waiting_count + u.offer_count + (SELECT COUNT(*) FROM forge_action_items action
        LEFT JOIN project_hubs project ON project.account_group_id=action.account_group_id AND project.id=action.project_id
        WHERE action.account_group_id=u.account_group_id AND action.deleted_at='' AND ${genericAction} AND action.status IN ('pending','snoozed')
          AND lower(action.assigned_to)=lower(u.username) AND (action.project_id='' OR (
            project.deleted_at='' AND (u.role IN ('owner','hrvp','admin') OR EXISTS(SELECT 1 FROM project_members member
              WHERE member.account_group_id=action.account_group_id AND member.project_id=action.project_id AND lower(member.username)=lower(u.username) AND member.status='active'))))),
      ((SELECT COUNT(*) FROM forge_messages message WHERE message.account_group_id=u.account_group_id AND lower(message.recipient_username)=lower(u.username)
          AND message.recipient_deleted=0 AND message.read_at='')
        + (SELECT COUNT(*) FROM project_notifications notification JOIN project_hubs project
          ON project.account_group_id=notification.account_group_id AND project.id=notification.project_id
          WHERE notification.account_group_id=u.account_group_id AND lower(notification.recipient_username)=lower(u.username)
            AND notification.read_at='' AND project.deleted_at='' AND (u.role IN ('owner','hrvp','admin') OR EXISTS(
              SELECT 1 FROM project_members member WHERE member.account_group_id=notification.account_group_id AND member.project_id=notification.project_id
                AND lower(member.username)=lower(u.username) AND member.status='active')))),
      (SELECT COUNT(*) FROM forge_messages message WHERE message.account_group_id=u.account_group_id AND lower(message.recipient_username)=lower(u.username)
        AND message.recipient_deleted=0 AND message.read_at='' AND (u.role<>'visitor' OR EXISTS(
          SELECT 1 FROM forge_users sender LEFT JOIN account_group_memberships membership ON membership.user_id=sender.id
            AND membership.account_group_id=message.account_group_id AND membership.status='active'
          WHERE lower(sender.username)=lower(message.sender_username) AND sender.status='active'
            AND (sender.platform_role='platform_owner' OR membership.role IN ('owner','hrvp'))
            AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=sender.id AND reset.resolved_at='')))),
      u.offer_count + (SELECT COUNT(*) FROM forge_approvals approval LEFT JOIN project_hubs project
          ON project.account_group_id=approval.account_group_id AND project.id=approval.project_id
        WHERE approval.account_group_id=u.account_group_id AND approval.status='pending' AND approval.entity_type<>'recruitment-offer'
          AND (lower(approval.approver_username)=lower(u.username) OR u.role IN ('owner','hrvp','admin'))
          AND (approval.project_id='' OR (project.deleted_at='' AND (u.role IN ('owner','hrvp','admin') OR EXISTS(
            SELECT 1 FROM project_members member WHERE member.account_group_id=approval.account_group_id AND member.project_id=approval.project_id
              AND lower(member.username)=lower(u.username) AND member.status='active'))))),
      (SELECT COUNT(DISTINCT run.project_id) FROM forge_automation_runs run JOIN forge_automation_rules rule
          ON rule.account_group_id=run.account_group_id AND rule.id=run.rule_id
        JOIN project_hubs project ON project.account_group_id=run.account_group_id AND project.id=run.project_id
        WHERE run.account_group_id=u.account_group_id AND run.status IN ('pending','failed') AND rule.trigger_type='project_health_risk'
          AND (lower(run.triggered_by)=lower(u.username) OR u.role IN ('owner','hrvp','admin')) AND project.deleted_at=''
          AND (u.role IN ('owner','hrvp','admin') OR EXISTS(SELECT 1 FROM project_members member
            WHERE member.account_group_id=run.account_group_id AND member.project_id=run.project_id AND lower(member.username)=lower(u.username) AND member.status='active'))),
      (SELECT COUNT(*) FROM forge_action_items action LEFT JOIN project_hubs project ON project.account_group_id=action.account_group_id AND project.id=action.project_id
        WHERE action.account_group_id=u.account_group_id AND action.deleted_at='' AND action.status='pending'
          AND lower(action.assigned_to)=lower(u.username) AND date(action.due_at,'+8 hours')=?
          AND (action.project_id='' OR (project.deleted_at='' AND (u.role IN ('owner','hrvp','admin') OR EXISTS(SELECT 1 FROM project_members member
            WHERE member.account_group_id=action.account_group_id AND member.project_id=action.project_id AND lower(member.username)=lower(u.username) AND member.status='active'))))),
      u.role,2,0,? FROM counts u WHERE ${guard.sql} ${event}
    ON CONFLICT(account_group_id,workspace_id,username) DO UPDATE SET
      pending_count=excluded.pending_count,unread_count=excluded.unread_count,message_unread_count=excluded.message_unread_count,
      approval_count=excluded.approval_count,risk_count=excluded.risk_count,due_today_count=excluded.due_today_count,
      projection_role=excluded.projection_role,projection_version=excluded.projection_version,is_stale=0,updated_at=excluded.updated_at
    RETURNING workspace_id,pending_count,unread_count,message_unread_count,approval_count,risk_count,due_today_count,
      projection_role,projection_version,is_stale,updated_at,(SELECT due_at FROM (${assessment.sql})) AS assessment_due_at`)
    .bind(groupId, userId, groupId, userId, ...counts.bindings, businessDate(now), now.toISOString(),
      ...guard.bindings, ...(eventId ? [eventId] : []), ...assessment.bindings)
    .first<ProjectionRow>();
  return row ? projection(row) : null;
}

export async function refreshUserSummaryProjectionWithDb(db: D1Database, userId: string, accountGroup?: AccountGroupContext) {
  const scope = requireTenantScope({ accountGroup });
  await revalidateTenantScope(db, scope);
  if (scope.actorUserId !== userId) throw expectedHttpError("access_denied");
  return refreshGroupSubject(db, scope.accountGroupId, userId, scope);
}
export async function refreshUserSummaryProjectionByUsernameWithDb(db: D1Database, username: string, accountGroup?: AccountGroupContext) {
  const scope = await actorScope(db, username, undefined, accountGroup);
  return refreshGroupSubject(db, scope.accountGroupId, scope.actorUserId, scope);
}
export async function refreshUserSummaryProjectionFromEventWithDb(db: D1Database, eventId: string, expectedGroup?: string) {
  const event = await db.prepare(`SELECT event.account_group_id,users.id AS user_id FROM forge_activity_events event
    JOIN account_groups groups ON groups.id=event.account_group_id AND groups.status='active'
    JOIN forge_users users ON lower(users.username)=lower(event.username) AND users.status='active'
    WHERE event.id=? ${expectedGroup ? "AND event.account_group_id=?" : ""}`).bind(eventId, ...(expectedGroup ? [expectedGroup] : []))
    .first<{ account_group_id: string; user_id: string }>();
  return event ? refreshGroupSubject(db, event.account_group_id, event.user_id, undefined, eventId) : null;
}
export async function getUserSummaryWithDb(db: D1Database, username: string, role: UserRole, accountGroup?: AccountGroupContext): Promise<UserSummary> {
  const scope = await actorScope(db, username, role, accountGroup);
  const assessment = pendingDirectoryAssessments(scope);
  const row = await db.prepare(`SELECT s.*,(SELECT due_at FROM (${assessment.sql})) AS assessment_due_at
    FROM forge_user_summaries s WHERE s.account_group_id=? AND s.workspace_id=?
    AND lower(s.username)=lower(?) AND date(s.updated_at,'+8 hours')=?
    AND NOT EXISTS(SELECT 1 FROM recruitment_offer_approval_links l
      WHERE l.account_group_id=s.account_group_id AND l.approver_user_id=? AND l.retired_at='' AND l.consumed_at=''
        AND l.expires_at>s.updated_at AND l.expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
    .bind(...assessment.bindings, scope.accountGroupId, WORKSPACE, scope.actorUsername, businessDate(), scope.actorUserId).first<ProjectionRow>();
  if (row && row.is_stale === 0 && row.projection_version === 2 && row.projection_role === scope.effectiveRole) return summary(row);
  const refreshed = await refreshGroupSubject(db, scope.accountGroupId, scope.actorUserId, scope);
  if (!refreshed) await revalidateTenantScope(db, scope);
  return refreshed ? { workspaceId: refreshed.workspaceId, pendingCount: refreshed.pendingCount, unreadCount: refreshed.unreadCount,
    approvalCount: refreshed.approvalCount, riskCount: refreshed.riskCount, dueTodayCount: refreshed.dueTodayCount, updatedAt: refreshed.updatedAt } : emptySummary();
}
export async function refreshUserSummaryWithDb(db: D1Database, username: string, role: UserRole, accountGroup?: AccountGroupContext): Promise<UserSummary> {
  const scope = await actorScope(db, username, role, accountGroup);
  const refreshed = await refreshGroupSubject(db, scope.accountGroupId, scope.actorUserId, scope);
  return refreshed ? { workspaceId: refreshed.workspaceId, pendingCount: refreshed.pendingCount, unreadCount: refreshed.unreadCount,
    approvalCount: refreshed.approvalCount, riskCount: refreshed.riskCount, dueTodayCount: refreshed.dueTodayCount, updatedAt: refreshed.updatedAt } : emptySummary();
}
export async function getUserSummary(username: string, role: UserRole, accountGroup?: AccountGroupContext): Promise<UserSummary> {
  requireTenantScope({ accountGroup });
  const db = (env as { DB?: D1Database }).DB;
  return db ? getUserSummaryWithDb(db, username, role, accountGroup) : emptySummary();
}

export async function reconcileUserSummaryProjectionsWithDb(db: D1Database, limit = 25): Promise<UserSummaryReconciliationResult> {
  const subjects = await db.prepare(`WITH subjects AS (${SUBJECT_SQL}), pending AS (
      SELECT subject.id,subject.account_group_id,COALESCE(summary.updated_at,'') AS updated_at,
        ROW_NUMBER() OVER(PARTITION BY subject.account_group_id ORDER BY COALESCE(summary.updated_at,''),subject.id) AS ordinal
      FROM subjects subject LEFT JOIN forge_user_summaries summary ON summary.account_group_id=subject.account_group_id
        AND summary.workspace_id=? AND lower(summary.username)=lower(subject.username)
      WHERE summary.username IS NULL OR summary.is_stale<>0 OR summary.projection_version<>2 OR summary.projection_role<>subject.role
    ) SELECT id,account_group_id FROM pending ORDER BY ordinal,updated_at,account_group_id,id LIMIT ?`)
    .bind(WORKSPACE, Math.max(1, Math.min(25, Math.trunc(limit) || 25))).all<{ id: string; account_group_id: string }>();
  let refreshed = 0;
  let failed = 0;
  for (const subject of subjects.results ?? []) {
    try {
      if (await refreshGroupSubject(db, subject.account_group_id, subject.id)) refreshed += 1;
      else failed += 1;
    } catch { failed += 1; }
  }
  return { attempted: subjects.results?.length ?? 0, refreshed, failed };
}
export async function reconcileUserSummaryProjections(limit = 25): Promise<UserSummaryReconciliationResult> {
  const db = (env as { DB?: D1Database }).DB;
  return db ? reconcileUserSummaryProjectionsWithDb(db, limit) : { attempted: 0, refreshed: 0, failed: 0 };
}
