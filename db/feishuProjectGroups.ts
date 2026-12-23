import { resolveAccountGroupContext } from '../app/auth/accountGroupContext';
import type { FeishuConfig } from '../lib/server/feishuClient';
import { expectedHttpError } from '../lib/server/httpErrors';
import { feishuActors } from './feishuAccess';
import { projectAccessPredicate, projectScope } from './projectTenancy';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export type FeishuProjectGroup = {
  chatId: string; appId: string; tenantKey: string; enabled: number;
  notificationsEnabled: number; revision: number;
};

export async function readFeishuProjectGroups(db: D1Database, group: string, projectId: string) {
  return (await db.prepare(`SELECT chat_id AS chatId,app_id AS appId,tenant_key AS tenantKey,enabled,
    notifications_enabled AS notificationsEnabled,revision FROM feishu_chat_projects
    WHERE account_group_id=? AND project_id=? ORDER BY created_at,chat_id`).bind(group, projectId).all<FeishuProjectGroup>()).results;
}

/** A signed group command proves the chat; project management authorization is checked again in the write. */
export async function bindFeishuProjectGroup(db: D1Database, config: FeishuConfig, openId: string,
  chatId: string, projectName: string, messageId: string, clock: Date) {
  if (!/^oc_[A-Za-z0-9_-]{1,160}$/u.test(chatId) || !messageId) throw expectedHttpError('invalid_request');
  const actor = (await feishuActors(db, config.groupId, config)).find(item => item.open_id === openId);
  if (!actor) throw expectedHttpError('access_denied');
  const accountGroup = await resolveAccountGroupContext(db, { userId: actor.id, username: actor.username }, config.groupId);
  if (!accountGroup) throw expectedHttpError('access_denied');
  const scope = await projectScope(db, actor.username, accountGroup, accountGroup.effectiveRole);
  const projects = (await db.prepare("SELECT id,name,lifecycle FROM project_hubs WHERE account_group_id=? AND name=? AND deleted_at='' LIMIT 2")
    .bind(config.groupId, projectName).all<{ id: string; name: string; lifecycle: string }>()).results;
  if (projects.length !== 1) return { error: projects.length ? '存在同名项目，请先在本站为项目设置唯一名称。' : '没有找到该项目，请核对名称。' };
  const project = projects[0], access = projectAccessPredicate(scope, true);
  const allowed = await db.prepare(`SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.lifecycle='active' AND ${access.sql}`)
    .bind(config.groupId, project.id, ...access.bindings).first();
  if (!allowed) return { error: '只有项目负责人或站点负责人可以绑定，且项目必须处于活跃状态。' };
  const receipt = `bind:${config.groupId}:${messageId}`;
  if (await db.prepare('SELECT 1 FROM feishu_event_receipts WHERE id=?').bind(receipt).first()) return { project, duplicate: true };
  const conflict = await db.prepare(`SELECT 1 FROM feishu_chat_projects WHERE account_group_id=? AND enabled=1
    AND ((project_id=? AND chat_id<>?) OR (chat_id=? AND project_id<>?))`).bind(config.groupId, project.id, chatId, chatId, project.id).first();
  if (conflict) return { error: '项目或本群已有其他绑定，请由对应项目管理人在本站解除原绑定后再操作。' };
  const now = clock.toISOString();
  const same = await db.prepare(`SELECT 1 FROM feishu_chat_projects WHERE account_group_id=? AND project_id=? AND chat_id=?
    AND enabled=1 AND notifications_enabled=1 AND app_id=? AND tenant_key=?`).bind(config.groupId, project.id, chatId, config.appId, config.tenantKey).first();
  const checks = [
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND open_id=? AND app_id=? AND tenant_key=? AND enabled=1)`, config.groupId, actor.id, openId, config.appId, config.tenantKey),
    tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at='' AND p.lifecycle='active' AND ${access.sql})`, config.groupId, project.id, ...access.bindings),
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM feishu_chat_projects WHERE account_group_id=? AND enabled=1 AND ((project_id=? AND chat_id<>?) OR (chat_id=? AND project_id<>?)))`, config.groupId, project.id, chatId, chatId, project.id),
  ];
  await runTenantTransaction(db, scope, [
    // Keep the chosen transport on the project even if this chat is later reused elsewhere.
    db.prepare("UPDATE project_hubs SET feishu_group_transport='chat' WHERE account_group_id=? AND id=?").bind(config.groupId,project.id),
    ...(!same ? [db.prepare(`INSERT INTO feishu_chat_projects(account_group_id,chat_id,project_id,bound_by,created_at,updated_at,app_id,tenant_key,enabled,notifications_enabled,revision)
      SELECT ?,?,?,?,?,?,?,?,1,1,1 WHERE NOT EXISTS(SELECT 1 FROM feishu_event_receipts WHERE id=?)
      ON CONFLICT(account_group_id,chat_id) DO UPDATE SET project_id=excluded.project_id,bound_by=excluded.bound_by,
      updated_at=excluded.updated_at,app_id=excluded.app_id,tenant_key=excluded.tenant_key,enabled=1,notifications_enabled=1,revision=feishu_chat_projects.revision+1`)
      .bind(config.groupId, chatId, project.id, openId, now, now, config.appId, config.tenantKey, receipt)] : []),
    db.prepare('INSERT INTO feishu_event_receipts(id,created_at) VALUES (?,?) ON CONFLICT DO NOTHING').bind(receipt, now),
  ], { checks });
  return { project, duplicate: false };
}
