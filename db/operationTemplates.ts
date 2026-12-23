import { env } from "cloudflare:workers";
import type { UserRole } from "../app/auth/roles";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { projectPermission } from "./operationWorkItems";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { tenantActivityStatements } from "./tenantActivity";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { operationAccessDenied, OperationConflictError } from "./operationErrors";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { assertActiveTemplateType, loadTenantTemplate, serializeTemplate, templateObject, templateTaskTitles, tenantTemplateCheck } from "./templateTenancy";
import { prepareTemplateProjectFiles } from "./templateFiles";

const database = () => { const db = (env as { DB?: D1Database }).DB; if (!db) throw unexpectedDomainError(); return db; };
const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
function json(value: unknown) {
  const result = JSON.stringify(value ?? {});
  if (result.length > 350_000) throw expectedHttpError("payload_too_large");
  return result;
}
async function actorScope(db: D1Database, username: string, context?: AccountGroupContext, role?: UserRole, actorId?: unknown) {
  const scope = await projectScope(db, username, context, role);
  if (scope.effectiveRole === "visitor" || (actorId !== undefined && actorId !== scope.actorUserId)) throw operationAccessDenied();
  return scope;
}
function revision(db: D1Database, scope: TenantScope, id: string, version: number, snapshot: unknown, note: string) {
  return db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    VALUES(?,?,'template',?,?,?,?,?,?)`).bind(scope.accountGroupId, crypto.randomUUID(), id, version, json(snapshot), note, scope.actorUsername, new Date().toISOString());
}
export async function createTemplate(username: string, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  assertActiveTemplateType(clip(input.templateType, 50));
  const db = database(), scope = await actorScope(db, username, accountGroup, undefined, input.__authenticatedActorId), now = new Date().toISOString();
  const template = { id: crypto.randomUUID(), ownerUsername: scope.actorUsername, name: clip(input.name, 180) || "未命名模板",
    templateType: clip(input.templateType, 50) || "project", description: clip(input.description, 800), scope: input.scope === "shared" ? "shared" : "personal",
    version: 1, status: "active", payload: templateObject(input.payload), createdAt: now, updatedAt: now };
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_templates(account_group_id,id,owner_username,name,template_type,description,scope,version,status,payload,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,1,'active',?,?,?)`).bind(scope.accountGroupId, template.id, scope.actorUsername, template.name, template.templateType,
      template.description, template.scope, json(template.payload), now, now), revision(db, scope, template.id, 1, template, "创建模板")], { requiredChanges: [0, 1] });
  return template;
}
export async function updateTemplate(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database(), scope = await actorScope(db, username, accountGroup, role, input.__authenticatedActorId);
  const existing = await loadTenantTemplate(db, scope, clip(input.id, 80), true, true);
  if (!existing) throw operationAccessDenied();
  assertActiveTemplateType(existing.template_type);
  if (input.expectedVersion !== undefined && Number(input.expectedVersion) !== existing.version) throw new OperationConflictError();
  const next = { ...serializeTemplate(existing), name: clip(input.name, 180) || existing.name,
    description: input.description === undefined ? existing.description : clip(input.description, 800),
    scope: input.scope === "shared" || input.scope === "personal" ? input.scope : existing.scope,
    status: input.status === "active" || input.status === "archived" ? input.status : existing.status,
    payload: input.payload === undefined ? templateObject(existing.payload) : templateObject(input.payload),
    version: existing.version + 1, updatedAt: new Date().toISOString() };
  await runTenantTransaction(db, scope, [db.prepare(`UPDATE forge_templates SET name=?,description=?,scope=?,status=?,payload=?,version=?,updated_at=?
    WHERE account_group_id=? AND id=? AND version=?`).bind(next.name, next.description, next.scope, next.status, json(next.payload), next.version,
      next.updatedAt, scope.accountGroupId, existing.id, existing.version),
  revision(db, scope, existing.id, next.version, next, clip(input.changeNote, 320) || "发布新版本")],
  { checks: [tenantTemplateCheck(db, scope, existing, true, true)], requiredChanges: [0, 1] });
  return true;
}
export async function getTemplateForUser(username: string, id: unknown, accountGroup?: AccountGroupContext) {
  const db = database(), scope = await actorScope(db, username, accountGroup);
  const row = await loadTenantTemplate(db, scope, clip(id, 80));
  await revalidateTenantScope(db, scope);
  return row ? serializeTemplate(row) : null;
}

async function managedProject(db: D1Database, scope: TenantScope, id: string) {
  const access = projectPermission(scope, true);
  const row = await db.prepare(`SELECT p.* FROM project_hubs p WHERE p.id=? AND ${access.sql}`).bind(id, ...access.bindings).first<Record<string, unknown>>();
  if (!row) throw operationAccessDenied();
  const check = tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p WHERE p.id=? AND ${access.sql} AND p.version=? AND p.payload=? AND p.updated_at=?)`,
    id, ...access.bindings, row.version, row.payload, row.updated_at);
  return { row, check };
}
export async function cloneTemplateFilesToProject(username: string, templateIdValue: unknown, projectIdValue: unknown, role: UserRole = "member", accountGroup?: AccountGroupContext) {
  const db = database(), scope = await actorScope(db, username, accountGroup, role);
  const template = await loadTenantTemplate(db, scope, clip(templateIdValue, 80));
  if (!template) throw operationAccessDenied();
  assertActiveTemplateType(template.template_type);
  const projectId = clip(projectIdValue, 100), project = await managedProject(db, scope, projectId);
  const files = await prepareTemplateProjectFiles(db, scope, template.id, projectId);
  const statements = [...files.statements, ...(files.count ? tenantActivityStatements(db, scope, { projectId, entityType: "template", entityId: template.id,
    action: "copy-files", summary: `补充模板附件：${template.name}`, detail: `复制 ${files.count} 个附件` }) : [])];
  const requiredChanges = statements.map((_, index) => index);
  if (files.count) statements.push(await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [projectId], includePrivileged: true }));
  await runTenantTransaction(db, scope, statements, { checks: [tenantTemplateCheck(db, scope, template), project.check, ...files.checks],
    requiredChanges });
  return files.count;
}
export async function applyTemplateUpgrade(username: string, role: UserRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = database(), scope = await actorScope(db, username, accountGroup, role, input.__authenticatedActorId);
  const template = await loadTenantTemplate(db, scope, clip(input.templateId, 80));
  if (!template) throw operationAccessDenied();
  assertActiveTemplateType(template.template_type);
  const projectId = clip(input.projectId, 100), project = await managedProject(db, scope, projectId), projectPayload = templateObject(project.row.payload);
  const source = templateObject(projectPayload.templateSource), fromVersion = Math.max(1, Number(source.version) || 1);
  if (source.id !== template.id) throw expectedHttpError("invalid_request");
  if (template.version <= fromVersion
    || (input.expectedProjectVersion !== undefined && Number(input.expectedProjectVersion) !== project.row.version)
    || (input.expectedTemplateVersion !== undefined && Number(input.expectedTemplateVersion) !== template.version)) throw new OperationConflictError();
  const selections = templateObject(input.selections), payload = templateObject(template.payload);
  const existing = (await db.prepare("SELECT id,title FROM forge_action_items WHERE account_group_id=? AND project_id=? AND deleted_at=''")
    .bind(scope.accountGroupId, projectId).all<{ id: string; title: string }>()).results ?? [];
  const taskComparisonCheck = tenantTransactionCheck(db, `(SELECT COUNT(*) FROM forge_action_items WHERE account_group_id=? AND project_id=? AND deleted_at='')=?
    AND NOT EXISTS(SELECT 1 FROM forge_action_items a WHERE a.account_group_id=? AND a.project_id=? AND a.deleted_at=''
      AND json_array(a.id,a.title) NOT IN(SELECT value FROM json_each(?)))`, scope.accountGroupId, projectId, existing.length,
      scope.accountGroupId, projectId, JSON.stringify(existing.map((r) => JSON.stringify([r.id, r.title]))));
  // Legacy payload actions remain intact until the separately guarded project hydration migrates them.
  const legacyTitles = (Array.isArray(projectPayload.actions) ? projectPayload.actions : []).map((r) => String(templateObject(r).task || ""));
  const existingTitles = new Set([...existing.map((r) => r.title), ...legacyTitles].map((title) => title.trim().toLowerCase()));
  const titles = selections.tasks === false ? [] : templateTaskTitles(payload).filter((title) => !existingTitles.has(title.toLowerCase()));
  if (titles.length > 60) throw expectedHttpError("payload_too_large");
  const files = selections.files === false ? { statements: [], checks: [], count: 0 } : await prepareTemplateProjectFiles(db, scope, template.id, projectId);
  const now = new Date().toISOString(), next = { ...projectPayload, templateSource: { id: template.id, version: template.version }, updatedAt: now };
  const result = { projectId, projectName: String(project.row.name), templateId: template.id, fromVersion, toVersion: template.version, addedActions: titles.length, copiedFiles: files.count };
  const statements = [db.prepare("UPDATE project_hubs SET payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?")
    .bind(json(next), now, scope.accountGroupId, projectId, project.row.version),
  ...titles.map((title) => db.prepare(`INSERT INTO forge_action_items(account_group_id,id,created_by,assigned_to,item_type,project_id,source_type,source_id,
    title,detail,priority,status,metadata,created_at,updated_at)
    SELECT ?,?,?,CASE WHEN EXISTS(SELECT 1 FROM project_members m WHERE m.account_group_id=? AND m.project_id=? AND lower(m.username)=lower(?) AND m.status='active')
      THEN ? ELSE '' END,'task',?,'project',?, ?,?,'medium','pending',?,?,? WHERE NOT EXISTS(SELECT 1 FROM forge_action_items a
        WHERE a.account_group_id=? AND a.project_id=? AND a.deleted_at='' AND lower(trim(a.title))=lower(?))`)
    .bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, scope.accountGroupId, projectId, scope.actorUsername, scope.actorUsername,
      projectId, projectId, title, selections.acceptance === false ? "" : clip(payload.acceptance, 2000),
      json({ projectId, milestoneId: "", startDate: "", dependsOn: [], progress: 0 }), now, now, scope.accountGroupId, projectId, title)),
  ...files.statements,
  db.prepare(`INSERT INTO forge_entity_revisions(account_group_id,id,entity_type,entity_id,version,snapshot,change_note,created_by,created_at)
    SELECT ?,?,'project',?,COALESCE(MAX(version),0)+1,?,?,?,? FROM forge_entity_revisions WHERE account_group_id=? AND entity_type='project' AND entity_id=?`)
    .bind(scope.accountGroupId, crypto.randomUUID(), projectId, json(result), `选择性应用模板 V${template.version}`, scope.actorUsername, now, scope.accountGroupId, projectId),
  ...tenantActivityStatements(db, scope, { projectId, entityType: "template", entityId: template.id, action: "upgrade",
    summary: `升级项目模板：V${fromVersion} → V${template.version}`, detail: `新增 ${titles.length} 项任务，复制 ${files.count} 个附件` })];
  const requiredChanges = statements.map((_, index) => index);
  statements.push(await prepareTenantUserSummaryInvalidation(db, scope, { projectIds: [projectId], includePrivileged: true }));
  await runTenantTransaction(db, scope, statements, { checks: [tenantTemplateCheck(db, scope, template), project.check,
    ...(selections.tasks === false ? [] : [taskComparisonCheck]), ...files.checks], requiredChanges });
  return result;
}
