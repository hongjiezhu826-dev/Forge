import { buildWeeklyCard, type WeeklyCardMode } from "../../features/weeklyReports/cards";
import type { FeishuConfig } from "../../lib/server/feishuClient";
import { DomainError } from "../../lib/server/httpErrors";
import type { CardCallbackOutcome } from "../feishuCallbacks";
import { objectInput, weeklyChannels } from "./access";
import { addressKey, liveDelivery, type DeliveryContext } from "./deliveryContext";
import { wakeWeeklyDelivery } from "./dispatch";
import { recordFeedback, recordSubmission, reportAnswers } from "./reports";

const actions = ["weekly-fill", "weekly-submit", "weekly-review", "weekly-feedback"] as const;
export function isWeeklyAction(value: unknown) {
  return actions.some(action => action === value);
}
const denied = (): CardCallbackOutcome => ({ kind: "toast", type: "error", content: "请使用本人的飞书账号，在原周报卡片上操作。" });
type Operator = { openId: string; unionId: string; messageId: string };

/** Called only after the Feishu ingress has authenticated the envelope, app and tenant. */
export async function handleWeeklyCard(db: D1Database, config: FeishuConfig, operator: Operator,
  value: Record<string, unknown>, form: unknown, now = Date.now()): Promise<CardCallbackOutcome> {
  const channels = weeklyChannels(config.groupId), uuid = value.delivery;
  if (!channels || config.appId !== channels.web.appId || config.tenantKey !== channels.web.tenantKey ||
    typeof uuid !== "string" || !/^[a-f0-9]{32}$/.test(uuid) || !/^ou_[\w-]+$/.test(operator.openId) ||
    !/^om_[\w-]+$/.test(operator.messageId) || !isWeeklyAction(value.action)) return denied();
  const authorAction = value.action === "weekly-fill" || value.action === "weekly-submit";
  const kind = authorAction ? "invite" : "submission";
  const live = liveDelivery(channels, uuid);
  const actor = {
    sql: `SELECT * FROM (${live.sql}) ctx WHERE kind=?
      AND ((addressType='open_id' AND address=?) OR (addressType='union_id' AND address=?))
      AND destination=(? || '/' || ? || '/' || addressType || '/' || address)`,
    bindings: [...live.bindings, kind, operator.openId, operator.unionId, config.appId, config.tenantKey],
  };
  const lookup = { sql: actor.sql + " AND messageId=?", bindings: [...actor.bindings, operator.messageId] };
  const read = () => db.prepare(lookup.sql).bind(...lookup.bindings).first<DeliveryContext>();
  let row = await read();
  if (!row) {
    // An authenticated interaction can acknowledge a send whose HTTP response was lost.
    const receipt = await db.prepare(`UPDATE weekly_report_deliveries SET status='sent',message_id=?,lease_token='',lease_until=0
      WHERE account_group_id=? AND uuid=? AND message_id='' AND first_send_at IS NOT NULL
        AND status IN ('pending','sending','uncertain') AND EXISTS(SELECT 1 FROM (${actor.sql}))
      RETURNING uuid`).bind(operator.messageId, config.groupId, uuid, ...actor.bindings).first();
    if (receipt) row = await read();
  }
  if (!row) return denied();
  try {
    const submit = value.action === "weekly-submit", feedback = value.action === "weekly-feedback";
    if ((submit && row.status === "open") || (feedback && row.status === "submitted")) {
      const fields = objectInput(typeof form === "string" ? JSON.parse(form) : form);
      const proof = { sql: `EXISTS(SELECT 1 FROM (${lookup.sql}) verified WHERE verified.id=r.id AND verified.destination=?)`,
        bindings: [...lookup.bindings, addressKey(channels, row)] };
      const changed = submit
        ? await recordSubmission(db, config.groupId, row.id, fields, proof, now)
        : await recordFeedback(db, config.groupId, row.id, fields.feedback, proof, now);
      row = await read();
      if (!row) return denied();
      if (changed) wakeWeeklyDelivery(db, row.id);
    }
    let mode: WeeklyCardMode, content: string;
    if (authorAction && row.status === "open") { mode = "form"; content = "请填写本周周报。"; }
    else if (row.status === "reviewed") { mode = "reviewed"; content = "反馈已记录。"; }
    else if (authorAction) { mode = "submitted"; content = "周报已提交。"; }
    else if (row.status === "submitted") { mode = "reviewForm"; content = "请填写反馈。"; }
    else return denied();
    return { kind: "toast", type: "success", content, card: buildWeeklyCard(mode, uuid, { ...row, answers: reportAnswers(row) }) };
  } catch (error) {
    if (error instanceof DomainError || error instanceof SyntaxError) return { kind: "toast", type: "error", content: error instanceof DomainError ? error.publicMessage : "请检查表单内容后重新提交。" };
    throw error;
  }
}
