import { getRuntimeEnv } from "../app/runtimeEnv";
import { probationTaskLink } from "../lib/probation/taskLink";
import { probationGoalCard } from "../lib/probation/goalCard";
import { probationDeliveryBinding } from "./probation/deliveryAddress";
import { loadCase } from "./probation/reads";
import { probationGoalDeliveryRecipient } from "./probationGoalCards";
import {
  FeishuError,
  feishuConfig,
  sendFeishuCard,
  type FeishuConfig,
} from "../lib/server/feishuClient";
import {
  probationBotRecipient,
  probationIdentityApps,
} from "./probationBotIdentity";
import { probationIdentitySources } from "./probationBotRecipients";
import { activeTenantPeople } from "./probation/access";
import { currentProbationTask, liveProbationTaskMatch, reconcileProbationRouting } from "./probationTasks";
import { deliveryDueDate } from "./probation/taskDates";
import { rosterMatchesEmployee } from "./probation/rosterReferences";
import { isFeishuNotificationMuted, notMutedFeishuUserSql } from "./feishuNotificationMute";

type Delivery = {
  id: string;
  case_id: string;
  assignee_id: string;
  task_key: string;
  kind: "assigned" | "near" | "due";
  due_on: string;
  first_send_at: number;
  destination_binding: string;
  attempts: number;
};
type Options = {
  send?: typeof sendFeishuCard;
  now?: () => number;
  leadDays?: number;
  limit?: number;
};
const minute = 60_000,
  day = 24 * 60 * minute,
  retryWindow = 45 * minute;
const leaseGuard =
  "account_group_id=? AND id=? AND active=1 AND status='sending' AND lease_token=?";
// Shanghai observes UTC+8 throughout the year. Store and compare epoch milliseconds.
const dueStart = `(unixepoch((${deliveryDueDate}) || 'T09:00:00+08:00')*1000)`;
const ready =
  "(d.status='pending' OR (d.status='sending' AND d.lease_until<=?)) AND d.available_at<=?";
const supervisorTasks = ["goals", "verify", "manager"];
class Stopped extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export async function dispatchProbationNotifications(
  db: D1Database,
  config: FeishuConfig | null = feishuConfig(),
  options: Options = {},
) {
  if (!config) return { sent: 0 };
  const group = config.groupId,
    clock = options.now ?? Date.now,
    now = clock();
  const configured = Number(
    options.leadDays ?? getRuntimeEnv("PROBATION_REMINDER_LEAD_DAYS") ?? 3,
  );
  const lead =
    Number.isInteger(configured) && configured >= 1 && configured <= 30
      ? configured
      : 3;
  const limit = Math.min(12, Math.max(1, Math.floor(options.limit ?? 8)));
  // Keep the delivery log, even when the assignment has already been completed.
  const enterprise = await db
    .prepare(
      "SELECT 1 FROM account_groups g WHERE g.id=? AND g.status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=g.id)",
    )
    .bind(group)
    .first();
  if (!enterprise) return { sent: 0 };
  await reconcileProbationRouting(db, group);
  const opened = `CASE WHEN d.kind='due' THEN ${dueStart} ELSE ${dueStart}-${lead * day} END`;
  const closed = `CASE WHEN d.kind='near' THEN ${dueStart}-${9 * 60 * minute} ELSE ${dueStart}+${15 * 60 * minute} END`;
  await db
    .prepare(
      `UPDATE probation_bot_deliveries AS d SET status=CASE WHEN first_send_at>0 THEN 'uncertain' ELSE 'expired' END,
  lease_token='',lease_until=0,error_code='WINDOW_CLOSED'
  WHERE d.account_group_id=? AND d.active=1 AND (status='pending' OR (status='sending' AND lease_until<=?))
  AND ((first_send_at>0 AND first_send_at<=?) OR (kind<>'assigned' AND (?>=${closed} OR created_at>=${opened})))`,
    )
    .bind(group, now, now - retryWindow, now)
    .run();
  // Exclude unmapped recipients before LIMIT, even if thousands of early tasks are waiting for binding.
  const sources = probationIdentitySources(probationIdentityApps(config));
  const candidates = await db
    .prepare(
      `SELECT d.id FROM probation_bot_deliveries d
  LEFT JOIN (SELECT user_id,max(CASE WHEN app_id=? OR union_id<>'' OR tenant_user_id<>'' THEN 1 ELSE 0 END) AS ready_identity
    FROM (${sources.sql}) GROUP BY user_id) b ON b.user_id=d.assignee_id
  JOIN (${activeTenantPeople}) actor ON actor.account_group_id=d.account_group_id AND actor.id=d.assignee_id
  WHERE d.account_group_id=? AND d.active=1 AND ${ready}
    AND ${notMutedFeishuUserSql("d.account_group_id", "d.assignee_id")}
    AND (actor.platform_role='standard' OR (actor.can_manage_case AND d.task_key IN ('${supervisorTasks.join("','")}')
      AND EXISTS(SELECT 1 FROM probation_cases c WHERE c.account_group_id=d.account_group_id AND c.id=d.case_id
        AND c.manager_id=d.assignee_id AND c.deleted_at IS NULL AND json_extract(c.record_json,'$.managerAssignment')='case')))
    AND (b.user_id IS NOT NULL OR (d.task_key LIKE 'confirm-%' AND EXISTS(
      SELECT 1 FROM probation_cases c
      JOIN employee_records e ON e.account_group_id=c.account_group_id AND e.id=c.employee_id
      JOIN probation_roster_candidates r ON r.account_group_id=e.account_group_id AND ${rosterMatchesEmployee}
      WHERE c.account_group_id=d.account_group_id AND c.id=d.case_id AND c.employee_user_id=d.assignee_id
        AND c.deleted_at IS NULL AND r.web_app=? AND r.tenant_key=?)))
    AND (d.kind='assigned' OR (? >= ${opened} AND ? < ${closed} AND d.created_at<${opened}))
  ORDER BY coalesce(b.ready_identity,1) DESC,d.available_at,CASE WHEN d.task_key LIKE 'confirm-%' THEN 0 ELSE 1 END,d.id LIMIT ?`,
    )
    .bind(config.appId, ...sources.args, group, now, now, config.appId, config.tenantKey, now, now, limit)
    .all<{ id: string }>();
  let sent = 0;
  for (const { id } of candidates.results) {
    const lease = crypto.randomUUID(),
      claimAt = clock();
    const row = await db
      .prepare(
        `UPDATE probation_bot_deliveries AS d SET due_on=${deliveryDueDate},status='sending',lease_token=?,lease_until=?
   WHERE account_group_id=? AND id=? AND active=1 AND ${ready} RETURNING *`,
      )
      .bind(lease, claimAt + 90_000, group, id, claimAt, claimAt)
      .first<Delivery>();
    if (!row) continue;
    const leaseArgs = [group, id, lease];
    let networkStarted = false;
    try {
      const offered=/^confirm-([1-9]\d*)$/u.exec(row.task_key);
      const resolveRecipient=async()=>{
        const userId=row.assignee_id;
        if (await isFeishuNotificationMuted(db,group,{userId})) throw new Stopped("RECIPIENT_MUTED");
        const recipient=offered ? await probationGoalDeliveryRecipient(db,config,row.case_id,Number(offered[1]),userId)
          : await probationBotRecipient(db, config, userId, {
            supervisorCaseId: supervisorTasks.includes(row.task_key) ? row.case_id : undefined,
          });
        if (recipient?.destination.type==="open_id" && await isFeishuNotificationMuted(db,group,{openId:recipient.destination.id}))
          throw new Stopped("RECIPIENT_MUTED");
        return recipient;
      };
      const recipient = await resolveRecipient();
      if (!recipient) throw new Stopped("RECIPIENT_UNAVAILABLE");
      const task = await currentProbationTask(
        db,
        recipient.scope,
        row.case_id,
        row.task_key,
      );
      if (!task) throw new Stopped("TASK_UNAVAILABLE");
      const deliveryBinding = probationDeliveryBinding(config.appId, recipient.bindingId);
      if (row.first_send_at && row.destination_binding !== deliveryBinding)
        throw new Stopped("DESTINATION_CHANGED");
      const signing = /^confirm-[1-9]\d*$/.test(row.task_key);
      const prefix =
        row.kind === "assigned"
          ? ""
          : row.kind === "near"
            ? "临近到期 · "
            : "今日到期 · ";
      const guard = async () => {
        const current = await resolveRecipient();
        if (
          !current ||
          current.destination.type !== recipient.destination.type ||
          current.destination.id !== recipient.destination.id ||
          current.bindingId !== recipient.bindingId
        )
          throw new Stopped("RECIPIENT_UNAVAILABLE");
        const live = await currentProbationTask(
          db,
          current.scope,
          row.case_id,
          row.task_key,
        );
        if (
          !live ||
          live.dueOn !== task.dueOn ||
          (row.kind !== "assigned" && live.dueOn !== row.due_on)
        )
          throw new Stopped("TASK_UNAVAILABLE");
        const time = clock();
        const permitted = liveProbationTaskMatch(
          current.scope,
          row.case_id,
          row.task_key,
          task.dueOn,
        );
        // Evaluate both live proofs in the same write without nesting their expressions in the lease predicate.
        const valid = await db
          .prepare(
            `WITH verified_recipient AS MATERIALIZED (${current.proof.sql}),
     eligible_task AS MATERIALIZED (${permitted.sql})
     UPDATE probation_bot_deliveries AS d SET attempts=attempts+1,
     destination_binding=?,first_send_at=CASE WHEN first_send_at=0 THEN ? ELSE first_send_at END
     WHERE ${leaseGuard} AND lease_until>? AND (first_send_at=0 OR (first_send_at>? AND destination_binding=?))
     AND (kind='assigned' OR (? >= ${opened} AND ? < ${closed}))
     AND d.assignee_id=? AND ${notMutedFeishuUserSql("d.account_group_id", "d.assignee_id")}
     AND EXISTS(SELECT 1 FROM verified_recipient) AND EXISTS(SELECT 1 FROM eligible_task)`,
          )
          .bind(
            ...current.proof.args,
            ...permitted.args,
            deliveryBinding,
            time,
            ...leaseArgs,
            time,
            time - retryWindow,
            deliveryBinding,
            time,
            time,
            current.scope.actorUserId,
          )
          .run();
        if (!valid.meta.changes) {
          const muted = await isFeishuNotificationMuted(db, group, { userId: row.assignee_id });
          throw new Stopped(muted ? "RECIPIENT_MUTED" : "LEASE_CHANGED");
        }
        networkStarted = true;
      };
      let signingContent;
      if (signing) {
        const {record,rights}=await loadCase(db,recipient.scope,row.case_id);
        const version=record.versions.find(item=>item.number===record.pendingVersion && "confirm-"+item.number===row.task_key);
        if (!rights.employee || !version || version.status!=="offered" || !version.manager ||
            (version.offeredTo && version.offeredTo.id!==recipient.scope.actorUserId)) throw new Stopped("TASK_UNAVAILABLE");
        signingContent=probationGoalCard(row.case_id,row.id,version);
      }
      const content=signingContent ?? {
        title:task.title,detail:(task.key==="goals" ? "请打开员工档案，填写目标、验收标准和截止日期。" : "请登录 Forge 查看并办理。")
          +(task.dueOn ? "\n办理日期："+task.dueOn : ""),
        buttonLabel:task.key==="goals" ? "填写试用期目标" : "查看办理事项",path:probationTaskLink(row.case_id,row.task_key),
      };
      if (await isFeishuNotificationMuted(db,group,{userId:row.assignee_id,
        openId:recipient.destination.type==="open_id"?recipient.destination.id:undefined})) throw new Stopped("RECIPIENT_MUTED");
      const result = await (options.send ?? sendFeishuCard)(
        {
          ...(recipient.destination.type === "open_id"
            ? { openId: recipient.destination.id }
            : { recipient: recipient.destination }),
          uuid: row.id,
          ...content,
          title:prefix+content.title,
        },
        config,
        guard,
      );
      if (!networkStarted) throw new Stopped("SEND_GUARD_REQUIRED");
      const ack = await db
        .prepare(
          `UPDATE probation_bot_deliveries SET status='sent',external_id=?,lease_token='',lease_until=0,error_code='' WHERE ${leaseGuard}`,
        )
        .bind(result.messageId, ...leaseArgs)
        .run();
      if (!ack.meta.changes) {
        // The task may close between the guarded HTTP request and its receipt.
        // Keep the provider message ID without reopening an already closed delivery.
        await db
          .prepare(
            "UPDATE probation_bot_deliveries SET external_id=?,status=CASE WHEN status='uncertain' THEN 'sent' ELSE status END WHERE account_group_id=? AND id=? AND active=0 AND status IN ('cancelled','uncertain') AND external_id='' AND destination_binding=?",
          )
          .bind(result.messageId, group, id, deliveryBinding)
          .run();
      }
      sent++;
    } catch (error) {
      if (error instanceof Stopped && error.reason === "RECIPIENT_MUTED") {
        await db.prepare(`UPDATE probation_bot_deliveries SET status='cancelled',lease_token='',lease_until=0,
          error_code='RECIPIENT_MUTED' WHERE ${leaseGuard}`).bind(...leaseArgs).run();
        continue;
      }
      const code =
        error instanceof Stopped
          ? error.reason
          : error instanceof FeishuError
            ? error.code
            : "DELIVERY_ERROR";
      const terminal =
        error instanceof Stopped
          ? error.reason === "DESTINATION_CHANGED"
          : error instanceof FeishuError && !error.retryable;
      const attempts = row.attempts + 1;
      const absoluteStop = terminal || attempts >= 6;
      const state = absoluteStop
        ? networkStarted || row.first_send_at
          ? "uncertain"
          : "failed"
        : "pending";
      const wait =
        error instanceof Stopped
          ? 15 * minute
          : Math.max(
              Math.min(10 * minute, minute * 2 ** Math.min(4, attempts - 1)),
              error instanceof FeishuError ? (error.retryAfterMs ?? 0) : 0,
            );
      await db
        .prepare(
          `UPDATE probation_bot_deliveries SET status=?,available_at=?,lease_token='',lease_until=0,error_code=?,
    attempts=attempts+? WHERE ${leaseGuard}`,
        )
        .bind(
          state,
          clock() + wait,
          code,
          !networkStarted && !(error instanceof Stopped) ? 1 : 0,
          ...leaseArgs,
        )
        .run();
    }
  }
  return { sent };
}
