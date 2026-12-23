import { FeishuError, sendFeishuChatCard, sendFeishuGroupCard, type FeishuConfig, type FeishuGroupCard, type FeishuGroupWebhook } from '../lib/server/feishuClient';
import { getRuntimeEnv } from '../app/runtimeEnv';
import { readFeishuProjectGroups } from './feishuProjectGroups';

type Delivery = { account_group_id: string; id: string; source_id: string; attempts: number; first_attempt_at: string;
  transport: '' | 'chat' | 'webhook'; target_id: string; binding_revision: number };
type Route = { transport: 'chat'; target: string; revision: number } | { transport: 'webhook'; target: string; revision: number; hook: FeishuGroupWebhook };
export type FeishuGroupIo = { sendChat: typeof sendFeishuChatCard; sendWebhook: typeof sendFeishuGroupCard };

async function groupCard(db: D1Database, row: Delivery): Promise<(FeishuGroupCard & { projectId: string }) | 'MEMBER_NOTIFICATION_DISABLED' | null> {
  const event = await db.prepare(`SELECT e.event_type,e.subject_id,p.name AS project_name,p.id AS project_id
    FROM project_collaboration_events e JOIN project_hubs p ON p.account_group_id=e.account_group_id AND p.id=e.project_id
    JOIN account_groups g ON g.id=p.account_group_id
    WHERE e.account_group_id=? AND e.id=? AND p.deleted_at='' AND p.lifecycle='active' AND g.status='active'
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=p.account_group_id)`)
    .bind(row.account_group_id, row.source_id).first<{ event_type: string; subject_id: string; project_name: string; project_id: string }>();
  if (!event) return null;
  if (event.event_type === 'member') return 'MEMBER_NOTIFICATION_DISABLED';
  let detail = `${event.project_name}｜`;
  const deliverable = await db.prepare(`SELECT source_name,uploader_username,visibility FROM project_deliverables
      WHERE account_group_id=? AND project_id=? AND id=?`).bind(row.account_group_id, event.project_id, event.subject_id)
      .first<{ source_name: string; uploader_username: string; visibility: string }>();
  if (!deliverable || deliverable.visibility !== 'project') return null;
  detail += event.event_type === 'submission'
    ? `${deliverable.uploader_username} 提交了交付物《${deliverable.source_name}》`
    : `交付物《${deliverable.source_name}》验收结果已更新`;
  return { uuid: row.id, title: 'FORGE · 项目动态', detail, path: `/projects?id=${encodeURIComponent(event.project_id)}`, projectId: event.project_id };
}

async function resolveRoute(db: D1Database, row: Delivery, projectId: string, config: FeishuConfig | null): Promise<Route | null> {
  const groups = await readFeishuProjectGroups(db, row.account_group_id, projectId);
  const active = groups.filter(group => group.enabled && group.notificationsEnabled);
  if (active.length === 1 && config && active[0].appId === config.appId && active[0].tenantKey === config.tenantKey) {
    return { transport: 'chat', target: active[0].chatId, revision: active[0].revision };
  }
  // An application binding, including an explicit unlink, must never fall back to another audience.
  if (active.length || groups.some(group => group.appId)) return null;
  const projectMode=await db.prepare("SELECT feishu_group_transport FROM project_hubs WHERE account_group_id=? AND id=?").bind(row.account_group_id,projectId).first<{feishu_group_transport:string}>();
  if(projectMode?.feishu_group_transport==='chat')return null;
  const scoped = await db.prepare(`SELECT webhook_url,secret FROM feishu_project_webhooks
    WHERE account_group_id=? AND project_id=? AND enabled=1`).bind(row.account_group_id, projectId).first<{ webhook_url: string; secret: string }>();
  const origin = config?.origin ?? getRuntimeEnv('FORGE_PUBLIC_ORIGIN')?.trim();
  if (!scoped || !origin) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scoped.webhook_url));
  const target = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { transport: 'webhook', target, revision: 0, hook: { url: scoped.webhook_url, secret: scoped.secret, origin, groupId: row.account_group_id } };
}

/** Independent queue job. Fix the destination before first send and check it again on retries. */
export async function dispatchFeishuGroupEvents(db: D1Database, config: FeishuConfig | null,
  io: FeishuGroupIo = { sendChat: sendFeishuChatCard, sendWebhook: sendFeishuGroupCard }, clock = new Date()) {
  const now = clock.toISOString(), leaseUntil = new Date(clock.getTime() + 120000).toISOString();
  let sent = 0, skipped = 0, failed = 0;
  const group = config?.groupId ?? 'ag_example';
  await db.prepare("DELETE FROM feishu_group_outbox WHERE status IN ('sent','skipped','failed') AND updated_at<?").bind(new Date(clock.getTime() - 30 * 86400000).toISOString()).run();
  const rows = (await db.prepare(`SELECT * FROM feishu_group_outbox q WHERE q.account_group_id=?
    AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=q.account_group_id)
    ORDER BY created_at,id LIMIT 12`).bind(group, now, now).all<Delivery>()).results;
  for (let offset = 0; offset < rows.length; offset += 4) await Promise.all(rows.slice(offset, offset + 4).map(async row => {
    const lease = crypto.randomUUID();
    const claim = await db.prepare(`UPDATE feishu_group_outbox SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,
      first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END,updated_at=?
      WHERE account_group_id=? AND id=? AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?)) RETURNING *`)
      .bind(lease, leaseUntil, now, now, row.account_group_id, row.id, now, now).first<Delivery>();
    if (!claim) return;
    async function finish(status: string, code = '', messageId = '', available = now) {
      await db.prepare(`UPDATE feishu_group_outbox SET status=?,error_code=?,message_id=?,available_at=?,lease_until='',lease_token='',updated_at=?
        WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'`)
        .bind(status, code, messageId, available, now, row.account_group_id, row.id, lease).run();
    }
    let transport = claim.transport;
    try {
      const card = await groupCard(db, claim);
      if (card === 'MEMBER_NOTIFICATION_DISABLED') { await finish('skipped', card); skipped++; return; }
      if (!card) { await finish('skipped', 'NO_LONGER_ELIGIBLE'); skipped++; return; }
      const route = await resolveRoute(db, claim, card.projectId, config);
      if (claim.transport && (!route || route.transport !== claim.transport || route.target !== claim.target_id || route.revision !== claim.binding_revision)) {
        await finish('skipped', 'BINDING_CHANGED'); skipped++; return;
      }
      if (!route) {
        await db.prepare(`UPDATE feishu_group_outbox SET attempts=max(attempts-1,0),first_attempt_at=CASE WHEN attempts<=1 THEN '' ELSE first_attempt_at END
          WHERE account_group_id=? AND id=? AND lease_token=?`).bind(row.account_group_id, row.id, lease).run();
        await finish('pending', 'NO_GROUP_BINDING', '', new Date(clock.getTime() + 600000).toISOString()); skipped++; return;
      }
      transport = route.transport;
      if (transport === 'webhook' && claim.transport && claim.attempts > 1) {
        await finish('failed', 'DELIVERY_UNKNOWN'); failed++; return;
      }
      if (claim.attempts > 5 || clock.getTime() - Date.parse(claim.first_attempt_at) >= 50 * 60000) {
        await finish('failed', 'RETRY_WINDOW_EXPIRED'); failed++; return;
      }
      await db.prepare(`UPDATE feishu_group_outbox SET transport=?,target_id=?,binding_revision=? WHERE account_group_id=? AND id=? AND lease_token=?`)
        .bind(route.transport, route.target, route.revision, row.account_group_id, row.id, lease).run();
      if (route.transport === 'chat') {
        const result = await io.sendChat(card, route.target, config!);
        await finish('sent', '', result.messageId);
      } else {
        await io.sendWebhook(card, route.hook);
        await finish('sent');
      }
      sent++;
    } catch (error) {
      const uncertain = !(error instanceof FeishuError) || error.code === 'NETWORK' || error.code === 'DELIVERY_UNKNOWN';
      const retry = transport === 'chat' && (!(error instanceof FeishuError) || error.retryable) && claim.attempts < 5;
      await finish(retry ? 'pending' : 'failed', transport === 'webhook' && uncertain ? 'DELIVERY_UNKNOWN'
        : error instanceof FeishuError ? error.code : 'TRANSIENT_FAILURE', '', new Date(clock.getTime() + Math.min(600000, 60000 * 2 ** claim.attempts)).toISOString());
      if (!retry) failed++;
    }
  }));
  return { sent, skipped, failed };
}
