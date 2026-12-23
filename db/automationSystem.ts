import { env } from "cloudflare:workers";
import { storedObjectBelongsToGroup } from "./fileCompensations";
import { tenantRequireChanges, tenantTransactionCheck } from "./tenantTransactions";
import { automationObject, AUTOMATION_PRESETS, type AutomationTrigger } from "./automationManagement";

type Project = { account_group_id: string; id: string; name: string; payload: string; version: number; updated_at: string };
type Source = { trigger: AutomationTrigger; eventKey: string; snapshot: Record<string, unknown>; recipient: string; checks: D1PreparedStatement[] };

/** This service creates confirmation candidates only. It has no user role, execution token, approval or notification writer. */
async function systemRecipient(db: D1Database, project: Project, username: string) {
  const management = !username;
  const role = "CASE WHEN u.platform_role='platform_owner' THEN 'owner' ELSE gm.role END";
  const query = `SELECT u.id,u.username,u.token_version,COALESCE(gm.version,0) AS membership_version,${role} AS role,COALESCE(pm.project_role,'') AS project_role
    FROM forge_users u LEFT JOIN account_group_memberships gm ON gm.user_id=u.id AND gm.account_group_id=? AND gm.status='active'
    LEFT JOIN project_members pm ON pm.account_group_id=? AND pm.project_id=? AND lower(pm.username)=lower(u.username) AND pm.status='active'
    WHERE u.status='active' AND (u.platform_role='platform_owner' OR gm.user_id IS NOT NULL) AND ${role}<>'visitor'
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
      ${management ? `AND pm.project_role IN ('pm','pmo','sponsor') AND (${role}<>'admin' OR pm.project_role='pm')`
    : `AND lower(u.username)=lower(?) AND (${role}='owner' OR pm.username IS NOT NULL)`}`;
  const bindings = [project.account_group_id, project.account_group_id, project.id, ...(management ? [] : [username])];
  const contact = await db.prepare(`${query} ORDER BY CASE pm.project_role WHEN 'pm' THEN 0 WHEN 'pmo' THEN 1 ELSE 2 END,lower(u.username) LIMIT 1`)
    .bind(...bindings).first<{ id: string; username: string; token_version: number; membership_version: number; role: string; project_role: string }>();
  if (!contact) return null;
  return { username: contact.username, check: tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${query}) current
    WHERE current.id=? AND current.username=? AND current.token_version=? AND current.membership_version=? AND current.role=? AND current.project_role=?)`,
  ...bindings, contact.id, contact.username, contact.token_version, contact.membership_version, contact.role, contact.project_role) };
}

async function* systemSources(db: D1Database, project: Project): AsyncGenerator<Source> {
  const group = project.account_group_id, today = new Date().toISOString().slice(0, 10);
  const taskPredicate = `account_group_id=? AND project_id=? AND deleted_at='' AND item_type<>'approval' AND source_type<>'approval'`;
  let afterTask = "";
  while (true) {
    const tasks = await db.prepare(`SELECT id,assigned_to,title,due_at,status,version,updated_at FROM forge_action_items WHERE ${taskPredicate}
      AND status IN ('pending','snoozed') AND due_at<>'' AND substr(due_at,1,10)<? AND id>? ORDER BY id LIMIT 240`)
      .bind(group, project.id, today, afterTask).all<{ id: string; assigned_to: string; title: string; due_at: string; status: string; version: number; updated_at: string }>();
    const page = tasks.results ?? [];
    for (const task of page) {
      if (!task.assigned_to) continue;
      yield { trigger: "task_overdue", eventKey: `overdue:${task.id}:${today}`, recipient: task.assigned_to,
        snapshot: { entityType: "work-item", entityId: task.id, projectId: project.id, title: task.title, dueAt: task.due_at },
        checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_action_items WHERE ${taskPredicate} AND id=? AND assigned_to=?
          AND title=? AND due_at=? AND status=? AND version=? AND updated_at=?)`, group, project.id, task.id, task.assigned_to, task.title, task.due_at, task.status, task.version, task.updated_at)] };
    }
    if (page.length < 240) break;
    afterTask = page[page.length - 1].id;
  }
  const countsQuery = `SELECT COALESCE(SUM(status='rejected'),0) AS blocked,
    COALESCE(SUM(status IN ('pending','snoozed') AND due_at<>'' AND substr(due_at,1,10)<?),0) AS overdue,
    COALESCE(SUM(assigned_to='' OR due_at=''),0) AS unowned FROM forge_action_items WHERE ${taskPredicate} AND status<>'completed'`;
  const counts = await db.prepare(countsQuery).bind(today, group, project.id).first<{ blocked: number; overdue: number; unowned: number }>();
  const payload = automationObject(project.payload), verification = automationObject(payload.verification);
  const evidence = Array.isArray(payload.evidence) ? payload.evidence.map(automationObject) : [];
  const score = Number(counts?.blocked || 0) * 2 + Number(counts?.overdue || 0) * 2 + Number(counts?.unowned || 0)
    + (evidence.some((item) => item.state !== "confirmed") ? 1 : 0) + (!verification.reviewDate || String(verification.reviewDate) < today ? 1 : 0);
  if (score >= 5 && counts) yield { trigger: "project_health_risk", eventKey: `health-risk:${project.id}:${today}`, recipient: "",
    snapshot: { entityType: "project", entityId: project.id, projectId: project.id, title: project.name, score, ...counts },
    checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${countsQuery}) current WHERE blocked=? AND overdue=? AND unowned=?)`, today, group, project.id, counts.blocked, counts.overdue, counts.unowned)] };
  const deliveryQuery = `SELECT d.* FROM project_deliverables d JOIN forge_action_items a ON a.account_group_id=d.account_group_id
    AND a.project_id=d.project_id AND a.id=d.task_id AND a.deleted_at='' AND a.item_type<>'approval' AND a.source_type<>'approval'
    WHERE d.account_group_id=? AND d.project_id=? AND d.acceptance_status='pending'`;
  let afterDelivery = "";
  while (true) {
    const deliveries = await db.prepare(`${deliveryQuery} AND d.id>? ORDER BY d.id LIMIT 80`).bind(group, project.id, afterDelivery).all<Record<string, unknown>>();
    const page = deliveries.results ?? [];
    for (const delivery of page) {
      if (!storedObjectBelongsToGroup(group, String(delivery.source_object_key)) || !["project", "managers"].includes(String(delivery.visibility))) continue;
      yield { trigger: "deliverable_submitted", eventKey: `deliverable:${delivery.id}`, recipient: "",
        snapshot: { entityType: "deliverable", entityId: delivery.id, projectId: project.id, taskId: delivery.task_id, title: delivery.note || delivery.source_name, submittedAt: delivery.created_at },
        checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM (${deliveryQuery}) current WHERE id=? AND task_id=? AND source_object_key=?
          AND note=? AND source_name=? AND visibility=? AND version=? AND updated_at=?)`, group, project.id, delivery.id, delivery.task_id,
        delivery.source_object_key, delivery.note, delivery.source_name, delivery.visibility, delivery.version, delivery.updated_at)] };
    }
    if (page.length < 80) break;
    afterDelivery = String(page[page.length - 1].id);
  }
}

async function queueSource(db: D1Database, project: Project, source: Source) {
  const recipient = await systemRecipient(db, project, source.recipient); if (!recipient) return 0;
  const group = project.account_group_id, now = new Date().toISOString();
  const rules = await db.prepare(`SELECT id FROM forge_automation_rules WHERE account_group_id=? AND project_id=? AND trigger_type=?
    AND action_type=? AND requires_confirmation=1 AND status='active'`).bind(group, project.id, source.trigger, AUTOMATION_PRESETS[source.trigger]).all<{ id: string }>();
  if (!rules.results?.length) return 0;
  const inserts = rules.results.map((rule) => db.prepare(`INSERT INTO forge_automation_runs(account_group_id,id,rule_id,project_id,triggered_by,
    trigger_event_id,status,input_snapshot,output_snapshot,reviewed_by,reviewed_at,created_at,updated_at)
    SELECT r.account_group_id,?,r.id,r.project_id,'system',?,'pending',?,'{}','','',?,? FROM forge_automation_rules r
    WHERE r.account_group_id=? AND r.id=? AND r.project_id=? AND r.trigger_type=? AND r.action_type=? AND r.requires_confirmation=1 AND r.status='active'
    ON CONFLICT(account_group_id,rule_id,trigger_event_id) DO NOTHING RETURNING id`).bind(crypto.randomUUID(), source.eventKey,
    JSON.stringify({ ...source.snapshot, recipientUsername: recipient.username }), now, now, group, rule.id, project.id, source.trigger, AUTOMATION_PRESETS[source.trigger]));
  const checks = [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p JOIN account_groups g ON g.id=p.account_group_id AND g.status='active'
    WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND p.version=? AND p.updated_at=? AND p.payload=?)`, group, project.id, project.version, project.updated_at, project.payload),
  recipient.check, ...source.checks];
  // System invalidation can only clear this group's projections; no synthetic user context or global UPSERT.
  const summary = db.prepare(`UPDATE forge_user_summaries SET pending_count=0,unread_count=0,message_unread_count=0,approval_count=0,
    risk_count=0,due_today_count=0,is_stale=1,updated_at=? WHERE account_group_id=? AND (
      lower(username)=lower(?) OR EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=forge_user_summaries.account_group_id
        AND m.project_id=? AND lower(m.username)=lower(forge_user_summaries.username))
      OR EXISTS(SELECT 1 FROM forge_users u WHERE lower(u.username)=lower(forge_user_summaries.username) AND (u.platform_role='platform_owner'
        OR EXISTS(SELECT 1 FROM account_group_memberships gm WHERE gm.user_id=u.id AND gm.account_group_id=forge_user_summaries.account_group_id
          AND gm.status='active' AND gm.role IN ('owner','hrvp','admin')))))`).bind(now, group, recipient.username, project.id);
  try {
    const results = await db.batch([...checks, ...inserts, summary]);
    return results.slice(checks.length, checks.length + inserts.length).reduce((n, r) => n + r.results.length, 0);
  } catch (cause) {
    // A source/contact/group changed during materialization. Other independent groups can still progress.
    if (cause instanceof Error && /malformed JSON/i.test(cause.message)) return 0;
    throw cause;
  }
}

export async function materializeAllAutomationCandidates() {
  const db = (env as { DB?: D1Database }).DB; if (!db) return 0;
  await recoverExpiredAutomationClaims(db);
  // This system-only inventory carries the explicit enterprise into every subsequent query and mutation.
  let created = 0, afterGroup = "", afterProject = "";
  while (true) {
    const projects = await db.prepare(`SELECT p.account_group_id,p.id,p.name,p.payload,p.version,p.updated_at FROM project_hubs p
      JOIN account_groups g ON g.id=p.account_group_id AND g.status='active'
      WHERE p.deleted_at='' AND (p.account_group_id>? OR (p.account_group_id=? AND p.id>?))
        AND EXISTS(SELECT 1 FROM forge_automation_rules r WHERE r.account_group_id=p.account_group_id
        AND r.project_id=p.id AND r.status='active') ORDER BY p.account_group_id,p.id LIMIT 500`)
      .bind(afterGroup, afterGroup, afterProject).all<Project>();
    const page = projects.results ?? [];
    for (const project of page) for await (const source of systemSources(db, project)) created += await queueSource(db, project, source);
    if (page.length < 500) break;
    afterGroup = page[page.length - 1].account_group_id; afterProject = page[page.length - 1].id;
  }
  return created;
}

/** Only v2 effects are atomic with the run. Expiry never grants permission to perform or repeat a business action. */
async function recoverExpiredAutomationClaims(db: D1Database) {
  const now = new Date().toISOString();
  const rows = await db.prepare(`SELECT x.account_group_id,x.id,x.output_snapshot FROM forge_automation_runs x
    JOIN account_groups g ON g.id=x.account_group_id AND g.status='active'
    JOIN forge_automation_rules r ON r.account_group_id=x.account_group_id AND r.id=x.rule_id AND r.project_id=x.project_id
    JOIN project_hubs p ON p.account_group_id=x.account_group_id AND p.id=x.project_id AND p.deleted_at=''
    WHERE x.status='running' AND CASE WHEN json_valid(x.output_snapshot) THEN
      json_extract(x.output_snapshot,'$.executionProtocol')=2
      AND json_extract(x.output_snapshot,'$.executionScope.accountGroupId')=x.account_group_id
      AND json_extract(x.output_snapshot,'$.executionExpiresAt')<=? ELSE 0 END
    ORDER BY x.updated_at,x.account_group_id,x.id LIMIT 50`).bind(now).all<{ account_group_id: string; id: string; output_snapshot: string }>();
  for (const row of rows.results ?? []) {
    // The full claimed output guards against a late completion or a new lease winning while the scheduler was reading.
    try { await db.batch([
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_automation_runs x JOIN account_groups g ON g.id=x.account_group_id AND g.status='active'
      JOIN forge_automation_rules r ON r.account_group_id=x.account_group_id AND r.id=x.rule_id AND r.project_id=x.project_id
      JOIN project_hubs p ON p.account_group_id=x.account_group_id AND p.id=x.project_id AND p.deleted_at=''
      WHERE x.account_group_id=? AND x.id=? AND x.status='running' AND x.output_snapshot=?)`, row.account_group_id, row.id, row.output_snapshot),
    db.prepare(`UPDATE forge_automation_runs SET status='failed',output_snapshot=?,updated_at=?
      WHERE account_group_id=? AND id=? AND status='running' AND output_snapshot=?
        AND EXISTS(SELECT 1 FROM account_groups WHERE id=forge_automation_runs.account_group_id AND status='active')`)
      .bind(JSON.stringify({ ...automationObject(row.output_snapshot), error: "automation_claim_expired" }), now, row.account_group_id, row.id, row.output_snapshot),
    tenantRequireChanges(db),
    db.prepare(`INSERT INTO account_group_audit_events(id,account_group_id,actor_user_id,actor_username,actor_platform_role,
      action,entity_type,entity_id,before_snapshot,after_snapshot,created_at)
      VALUES(?,?,'system','system','standard','recover-expired-claim','automation',?,'{"status":"running"}','{"status":"failed","reason":"claim_expired"}',?)`)
      .bind(crypto.randomUUID(), row.account_group_id, row.id, now),
    tenantRequireChanges(db),
    db.prepare(`UPDATE forge_user_summaries SET pending_count=0,unread_count=0,message_unread_count=0,approval_count=0,risk_count=0,due_today_count=0,is_stale=1,updated_at=?
      WHERE account_group_id=? AND EXISTS(SELECT 1 FROM account_groups WHERE id=forge_user_summaries.account_group_id AND status='active')`)
      .bind(now, row.account_group_id)]); }
    catch (cause) {
      if (!(cause instanceof Error && /malformed JSON/i.test(cause.message))) throw cause;
    }
  }
}
