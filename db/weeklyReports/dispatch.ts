import { buildWeeklyCard, type WeeklyCardMode } from "../../features/weeklyReports/cards";
import { occurrence } from "../../features/weeklyReports/contracts";
import { FeishuError, sendFeishuNativeCard } from "../../lib/server/feishuClient";
import { backgroundScheduler } from "../../lib/server/backgroundTasks";
import { weeklyChannels, type WeeklyChannels } from "./access";
import { addressKey, liveDelivery, type DeliveryContext } from "./deliveryContext";
import { reportAnswers } from "./reports";
import { isFeishuNotificationMuted } from "../feishuNotificationMute";

type Options = { now?: () => number; send?: typeof sendFeishuNativeCard };
const minute = 60_000;
const ready = "((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<=?))";
const leaseWhere = "account_group_id=? AND uuid=? AND status='sending' AND lease_token=?";

type Claim = { uuid: string; kind: string; attempts: number; first_send_at: number | null; destination: string };
class DeliveryChanged extends Error {}

async function deliver(db: D1Database, channels: WeeklyChannels, uuid: string, clock: () => number, send: typeof sendFeishuNativeCard) {
  const group = channels.web.groupId, now = clock(), lease = crypto.randomUUID();
  const row = await db.prepare(`UPDATE weekly_report_deliveries SET status='sending',lease_token=?,lease_until=?
    WHERE account_group_id=? AND uuid=? AND ${ready} RETURNING uuid,kind,attempts,first_send_at,destination`)
    .bind(lease, now + 2 * minute, group, uuid, now, now).first<Claim>();
  if (!row) return 0;
  const keys = [group, uuid, lease];
  const finish = (state: string, next = now, message = "") => db.prepare(`UPDATE weekly_report_deliveries
    SET status=?,available_at=?,message_id=?,lease_token='',lease_until=0 WHERE ${leaseWhere}`).bind(state, next, message, ...keys).run();
  const live = liveDelivery(channels, uuid);
  const context = await db.prepare(live.sql).bind(...live.bindings).first<DeliveryContext>();
  const recipientMuted = (context: DeliveryContext) => isFeishuNotificationMuted(db, group, {
    userId: context.recipientId, openId: context.addressType === "open_id" ? context.address : undefined,
  });
  if (context && await recipientMuted(context)) { await finish("expired"); return 0; }
  if (row.first_send_at !== null && now - row.first_send_at >= 45 * minute) { await finish("uncertain"); return 0; }
  if (!context) { await finish("pending", now + 5 * minute); return 0; }
  const destination = addressKey(channels, context);
  if (row.destination && row.destination !== destination) { await finish("uncertain"); return 0; }
  if (row.kind === "invite") {
    const slot = occurrence(context, now);
    if (context.status !== "open" || now >= context.dueAt) { await finish("expired"); return 0; }
    if (!context.inviteSelected || slot.week !== context.week || now >= slot.dueAt) { await finish("pending", now + minute); return 0; }
  }
  const mode: WeeklyCardMode = context.kind === "submission" ? (context.status === "reviewed" ? "reviewed" : "review") : context.kind;
  const card = buildWeeklyCard(mode, uuid, { ...context, answers: reportAnswers(context) });
  let attempted = false;
  try {
    const receipt = await send({ uuid, recipient: { type: context.addressType, id: context.address }, card }, channels.web, async () => {
      if (await recipientMuted(context)) throw new FeishuError("RECIPIENT_MUTED");
      const at = clock();
      const active = context.kind === "invite" ? "AND inviteSelected=1 AND status='open' AND dueAt>? AND startDay=? AND startTime=? AND endDay=? AND endTime=?" : "";
      const activeArgs = context.kind === "invite" ? [at, context.startDay, context.startTime, context.endDay, context.endTime] : [];
      const changed = await db.prepare(`UPDATE weekly_report_deliveries SET attempts=attempts+1,first_send_at=coalesce(first_send_at,?),destination=?
        WHERE ${leaseWhere} AND lease_until>? AND EXISTS(SELECT 1 FROM (${live.sql}) WHERE addressType=? AND address=? ${active})`)
        .bind(at, destination, ...keys, at, ...live.bindings, context.addressType, context.address, ...activeArgs).run();
      if (!changed.meta.changes) throw new DeliveryChanged();
      attempted = true;
    });
    if (!attempted) throw new DeliveryChanged();
    await finish("sent", now, receipt.messageId);
    return 1;
  } catch (error) {
    if (error instanceof FeishuError && error.code === "RECIPIENT_MUTED") { await finish("expired"); return 0; }
    if (error instanceof DeliveryChanged) { await finish("pending", now + minute); return 0; }
    const permanent = error instanceof FeishuError && !error.retryable;
    const delay = Math.max(error instanceof FeishuError ? error.retryAfterMs ?? 0 : 0,
      Math.min(10 * minute, minute * 2 ** Math.min(row.attempts, 4)));
    await finish(permanent ? "failed" : "pending", now + delay);
    return 0;
  }
}

/** Finish delivery of reports already created before weekly report management was retired. */
export async function runWeeklyReports(db: D1Database, options: Options = {}, reportId?: string) {
  const channels = weeklyChannels(), clock = options.now ?? Date.now;
  if (!channels) return { sent: 0 };
  const now = clock(), group = channels.web.groupId;
  // Expire unclaimed invites even if the original recipient has since left the directory.
  await db.prepare(`UPDATE weekly_report_deliveries AS d SET status=CASE WHEN first_send_at IS NULL THEN 'expired' ELSE 'uncertain' END,
    lease_token='',lease_until=0 WHERE d.account_group_id=? AND d.kind='invite' AND ${ready}
    AND EXISTS(SELECT 1 FROM weekly_reports r WHERE r.account_group_id=d.account_group_id AND r.id=d.report_id
      AND (r.due_at<=? OR r.status<>'open'))`).bind(group, now, now, now).run();
  const { results } = await db.prepare(`SELECT uuid FROM weekly_report_deliveries WHERE account_group_id=? AND ${ready}
    ${reportId ? "AND report_id=?" : ""} ORDER BY available_at,uuid LIMIT 16`)
    .bind(group, now, now, ...(reportId ? [reportId] : [])).all<{ uuid: string }>();
  let sent = 0;
  for (let start = 0; start < results.length; start += 4) {
    const counts = await Promise.all(results.slice(start, start + 4).map(r => deliver(db, channels, r.uuid, clock, options.send ?? sendFeishuNativeCard)));
    sent += counts.reduce<number>((sum, n) => sum + n, 0);
  }
  return { sent };
}
export function wakeWeeklyDelivery(db: D1Database, reportId: string) {
  let schedule: ReturnType<typeof backgroundScheduler>;
  try { schedule = backgroundScheduler(); } catch { return; }
  schedule(runWeeklyReports(db, {}, reportId));
}
