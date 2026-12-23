import type { QualificationIdp, QualificationReview } from "../../app/qualification/types";
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../../lib/qualificationRoleStandard";
import type { Nomination, PeriodRole, PeriodRow } from "../talentMap/internalTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import { BackfillTenant, sourceId } from "./backfillStorage";
import { successionDevelopmentPlanId } from "./developmentPlans";

type ActionRow = {
  id: string; title: string; acceptance: string; assignee: string; assigneeId?: string; reviewer: string; reviewerId?: string;
  due: string; communicated: boolean; progress: number; evidence: string; status: string; signer?: string; signedAt?: string; note?: string;
};
type PlanRow = {
  id: string; employee: string; source: "qualification_review" | "succession_plan"; sourceId: string;
  position?: string; level?: string; strategy?: string; title: string; start: string; end: string; status: string;
  by: string; at: string; actions: ActionRow[];
};

function planStatements(t: BackfillTenant, p: PlanRow) {
  const progress = p.actions.length ? Math.round(p.actions.reduce((n, a) => n + a.progress, 0) / p.actions.length) : 0;
  const statements = [t.db.prepare(`INSERT INTO employee_development_plans(account_group_id,id,employee_id,source_type,
    source_id,target_org_position_id,target_level,strategy_code,title,start_date,end_date,progress_pct,status,updated_by,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,id) DO NOTHING`)
    .bind(t.group, p.id, p.employee, p.source, p.sourceId, p.position ?? "", p.level ?? "", p.strategy ?? "",
      p.title, p.start, p.end, progress, p.status, p.by, p.at)];
  const member = (name: "assignee" | "reviewer" | "signer") => `(SELECT u.id FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
    WHERE m.account_group_id=?1 ${name === "signer" ? "" : "AND m.status='active' AND u.status='active'"}
      AND u.username=(a.value->>'${name}') COLLATE NOCASE)`;
  // A qualification action's free-text owner may be the employee's display name. Only resolve that name through this
  // employee's binding. Never match another employee or a similarly named member by display name.
  const boundOwner = `(SELECT b.user_id FROM employee_account_bindings b JOIN employee_records e
    ON e.account_group_id=b.account_group_id AND e.id=b.employee_id JOIN forge_users u ON u.id=b.user_id AND u.status='active'
    JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=b.user_id AND m.status='active'
    WHERE b.account_group_id=?1 AND b.employee_id=?3 AND e.name=a.value->>'assignee')`;
  function addActions(chunk: ActionRow[]) {
    const payload = JSON.stringify(chunk);
    statements.push(tenantTransactionCheck(t.db,
      `EXISTS(SELECT 1 FROM employee_development_plans WHERE account_group_id=?1 AND id=?2 AND employee_id=?3
        AND source_type=?4 AND source_id=?5) AND NOT EXISTS(SELECT 1 FROM json_each(?6) a
        JOIN employee_development_actions prior ON prior.account_group_id=?1 AND prior.id=a.value->>'id'
        WHERE prior.plan_id<>?2 OR prior.employee_id<>?3)`, t.group, p.id, p.employee, p.source, p.sourceId, payload));
    // Only the bound employee and reviewers of newly imported actions can gain a pending item.
    statements.push(t.db.prepare(`WITH additions AS (SELECT a.value FROM json_each(?3) a WHERE NOT EXISTS(
      SELECT 1 FROM employee_development_actions prior WHERE prior.account_group_id=?1 AND prior.id=a.value->>'id'))
      UPDATE forge_user_summaries SET is_stale=1 WHERE account_group_id=?1 AND is_stale=0
      AND EXISTS(SELECT 1 FROM additions) AND username IN (SELECT u.username FROM forge_users u WHERE u.id IN
        (SELECT b.user_id FROM employee_account_bindings b WHERE b.account_group_id=?1 AND b.employee_id=?2
         UNION SELECT coalesce(nullif(a.value->>'reviewerId',''),${member("reviewer")}) FROM additions a))`)
      .bind(t.group, p.employee, payload));
    statements.push(t.db.prepare(`INSERT INTO employee_development_actions(account_group_id,id,plan_id,employee_id,
      task_title,acceptance_criteria,assignee_user_id,reviewer_user_id,due_on,communicated,progress_pct,
      evidence_text,status,signed_by_user_id,signed_at,sign_note,updated_at)
      SELECT ?1,a.value->>'id',?2,?3,a.value->>'title',a.value->>'acceptance',
        coalesce(nullif(a.value->>'assigneeId',''),${member("assignee")},CASE WHEN ?4='qualification_review' THEN ${boundOwner} END,''),
        coalesce(nullif(a.value->>'reviewerId',''),${member("reviewer")},''),a.value->>'due',a.value->>'communicated',
        a.value->>'progress',a.value->>'evidence',a.value->>'status',
        coalesce(CASE WHEN a.value->>'signer'=a.value->>'reviewer' COLLATE NOCASE THEN nullif(a.value->>'reviewerId','') END,
          ${member("signer")},''),coalesce(a.value->>'signedAt',''),coalesce(a.value->>'note',''),?5
      FROM json_each(?6) a WHERE true
      ON CONFLICT(account_group_id,id) DO NOTHING`)
      .bind(t.group, p.id, p.employee, p.source, p.at, payload));
    // A live dual-write may have already created this plan with only some of its legacy actions. Use the actual
    // action progress, including any intervening submissions, when additional actions have just been inserted.
    statements.push(t.db.prepare(`WITH totals AS (SELECT coalesce(round(avg(progress_pct)),0) pct,
      CASE WHEN count(*)>0 AND sum(status<>'signed')=0 THEN 'completed' ELSE 'active' END action_status
      FROM employee_development_actions WHERE account_group_id=?1 AND plan_id=?2 AND status<>'cancelled')
      UPDATE employee_development_plans SET progress_pct=totals.pct,
        status=CASE WHEN source_type='succession_plan' AND status IN ('active','completed') THEN totals.action_status ELSE status END,
        version=version+1 FROM totals WHERE account_group_id=?1 AND id=?2 AND changes()>0 AND
        (progress_pct<>totals.pct OR (source_type='succession_plan' AND status IN ('active','completed') AND status<>totals.action_status))`)
      .bind(t.group, p.id));
  }
  const encoder = new TextEncoder();
  let chunk: ActionRow[] = [], bytes = 0;
  for (const action of p.actions) {
    const size = encoder.encode(JSON.stringify(action)).length + 1;
    if (chunk.length && bytes + size > 120_000) {
      addActions(chunk);
      chunk = []; bytes = 0;
    }
    chunk.push(action);
    bytes += size;
  }
  if (chunk.length) addActions(chunk);
  return statements;
}

export async function importSuccessionPlan(t: BackfillTenant, row: PeriodRow, role: PeriodRole, n: Nomination, by: string, at: string) {
  const position = await t.db.prepare("SELECT org_position_id FROM tm_roles WHERE account_group_id=? AND id=?")
    .bind(t.group, role.id).first<string>("org_position_id");
  const actions = n.actions.map(a => ({
    id: a.id, title: a.task, acceptance: a.acceptance, assignee: a.assignee, assigneeId: a.assigneeUserId,
    reviewer: a.reviewer, reviewerId: a.reviewerUserId, due: a.due, communicated: a.communicated, progress: a.signedAt || a.evidence ? 100 : 0,
    evidence: a.evidence, status: a.signedAt ? "signed" : a.evidence ? "submitted" : "open",
    signer: a.signedBy, signedAt: a.signedAt, note: a.reason,
  }));
  return planStatements(t, { id: successionDevelopmentPlanId(row.id, role.id, n.employeeId), employee: n.employeeId,
    source: "succession_plan", sourceId: row.id, position: position ?? "", level: role.nextLevel, title: role.title + "继任培养计划",
    start: row.starts_on, end: row.ends_on, status: actions.every(a => a.status === "signed") ? "completed" : "active", by, at, actions });
}

type IdpRow = { username: string; version: number; item: string; profileRecord: string | null; review: string | null;
  positionId: string | null; actor: string | null; hidden: number };

// User workspaces may contain the same plan with different versions. Shared plans take precedence. Keep obsolete
// private copies without giving employees access to records removed from the shared workspace.
const idpSources = `WITH copies AS (
  SELECT w.username,w.version,p.value item,p.value->>'id' id,
    row_number() OVER (PARTITION BY p.value->>'id' ORDER BY (w.username=?2) DESC,
      julianday(p.value->>'updatedAt') DESC,w.username,p.key) rank
  FROM qualification_workspaces w,json_each(w.payload,'$.idps') p
  WHERE w.account_group_id=?1 AND p.value->>'id'>?3
), chosen AS (SELECT * FROM copies WHERE rank=1 ORDER BY id LIMIT 8)
SELECT pick.username,pick.version,pick.item,
  (SELECT e.value->>'employeeRecordId' FROM json_each(w.payload,'$.employees') e WHERE e.value->>'id'=pick.item->>'employeeId') profileRecord,
  (SELECT r.value FROM json_each(w.payload,'$.reviews') r WHERE r.value->>'id'=pick.item->>'reviewId') review,
  (SELECT s.value->>'positionId' FROM json_each(w.payload,'$.standards') s JOIN json_each(w.payload,'$.reviews') r
    ON r.value->>'standardId'=s.value->>'id' WHERE r.value->>'id'=pick.item->>'reviewId') positionId,
  (SELECT a.value->>'actor' FROM json_each(w.payload,'$.audit') a WHERE a.value->>'entityType'='idp'
    AND a.value->>'entityId'=pick.id ORDER BY a.value->>'createdAt' DESC LIMIT 1) actor,
  ((pick.username<>?2 AND EXISTS(SELECT 1 FROM qualification_workspaces shared WHERE shared.account_group_id=?1 AND shared.username=?2))
    OR EXISTS(SELECT 1 FROM qualification_workspaces trashSource,json_each(trashSource.payload,'$.trash') trash
      WHERE trashSource.account_group_id=?1 AND (pick.username<>?2 OR trashSource.username=?2) AND trash.value->>'entityType'='idp'
        AND trash.value->>'entityId'=pick.id AND julianday(trash.value->>'deletedAt')>=julianday(pick.item->>'updatedAt'))) hidden
FROM chosen pick JOIN qualification_workspaces w ON w.account_group_id=?1 AND w.username=pick.username ORDER BY pick.id`;

export async function importQualificationPlans(t: BackfillTenant) {
  let after = "";
  while (true) {
    const rows = await t.db.prepare(idpSources).bind(t.group, QUALIFICATION_SHARED_WORKSPACE_KEY, after).all<IdpRow>();
    if (!rows.results.length) return;
    for (const row of rows.results) {
      const q = JSON.parse(row.item) as QualificationIdp;
      const talent = q.source?.type === "talent_assessment" ? q.source : undefined;
      const review = q.reviewSnapshot ?? (row.review ? JSON.parse(row.review) as QualificationReview : undefined);
      const employee = talent?.employeeRecordId || q.employeeSnapshot?.employeeRecordId || row.profileRecord ||
        await t.db.prepare("SELECT id FROM employee_records WHERE account_group_id=? AND qualification_employee_id=?")
          .bind(t.group, q.employeeId).first<string>("id") || q.employeeId;
      const actions = q.actions.map(a => ({
        // IDPA-1 and IDPA-2 are generated independently for every qualification plan.
        id: sourceId("qualification_action", q.id, a.id), title: a.title, acceptance: a.completionStandard,
        assignee: a.owner, reviewer: review?.reviewer ?? "", due: a.dueDate,
        communicated: !talent && !row.hidden && q.status !== "draft",
        progress: a.progress, evidence: a.evidence, status: a.status === "completed" ? "signed" : "open",
      }));
      const plan = planStatements(t, { id: q.id, employee, source: "qualification_review",
        sourceId: talent?.publicationId ?? q.reviewId ?? "", position: review?.standardSnapshot?.positionId ?? row.positionId ?? "",
        level: q.targetLevel ?? review?.targetLevel ?? "", strategy: q.strategy ?? (q.source?.type === "qualification_review" ? q.source.strategy : ""),
        title: (q.employeeName ?? q.employeeSnapshot?.name ?? "") + "个人发展计划", start: q.startDate, end: q.endDate,
        status: row.hidden && !talent ? "archived" : q.status, by: row.actor ?? row.username, at: q.updatedAt, actions });
      await t.write(plan, [tenantTransactionCheck(t.db,
        "EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=? AND username=? AND version=?)",
        t.group, row.username, row.version)]);
      after = q.id;
    }
  }
}
