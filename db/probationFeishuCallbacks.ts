import { probationGoalCardPath } from "../lib/probation/goalCard";
import { invalid } from "../lib/probation/validation";
import { buildFeishuCard, feishuPersonIdPatterns, type FeishuConfig, type FeishuStableIdentity } from "../lib/server/feishuClient";
import { DomainError } from "../lib/server/httpErrors";
import type { AnyCallbackOutcome } from "./feishuCallbacks";
import { acceptProbationGoalCard } from "./probationGoalCards";

type Fields = Record<string, unknown>;
export const PROBATION_CARD_DENIED = "请在「FORGE 工作提醒」发给本人的试用期目标卡片上操作。";

export function probationFeishuSender(ids: Fields): ({ openId: string } & FeishuStableIdentity) | null {
  const { open_id: openId, union_id: unionId, user_id: userId } = ids;
  if (typeof openId !== "string" || !feishuPersonIdPatterns.open_id.test(openId)) return null;
  const sender: FeishuStableIdentity = {};
  if (unionId != null && unionId !== "") {
    if (typeof unionId !== "string" || !feishuPersonIdPatterns.union_id.test(unionId)) return null;
    sender.unionId = unionId;
  }
  if (userId != null && userId !== "") {
    if (typeof userId !== "string" || !feishuPersonIdPatterns.user_id.test(userId)) return null;
    sender.userId = userId;
  }
  return { openId, ...sender };
}

function returnFeedback(form: unknown): unknown {
  if (typeof form === "string") {
    try { form = JSON.parse(form); }
    catch { invalid("请重新填写并提交退回意见。"); }
  }
  return form && typeof form === "object" && "feedback" in form ? form.feedback : undefined;
}

export async function handleProbationGoalAction(db: D1Database, config: FeishuConfig, input: {
  header: Fields; operator: Fields; action: "goal-confirm" | "goal-return"; form: unknown;
  deliveryId: unknown; messageId: unknown; openId: string;
}): Promise<AnyCallbackOutcome> {
  const { header, operator } = input;
  const sender = probationFeishuSender(operator);
  if (header.event_type !== "card.action.trigger" || header.app_id !== config.appId || header.tenant_key !== config.tenantKey
    || operator.tenant_key !== config.tenantKey || !sender || input.openId !== sender.openId) {
    return { kind: "toast", type: "error", content: PROBATION_CARD_DENIED };
  }
  try {
    const receipt = await acceptProbationGoalCard(db, config, sender.openId, sender, {
      action: input.action, eventId: header.event_id, deliveryId: input.deliveryId, messageId: input.messageId,
      ...(input.action === "goal-return" ? { note: returnFeedback(input.form) } : {}),
    });
    const confirmed = receipt.outcome === "confirmed";
    const title = confirmed ? `已确认 V${receipt.version} 试用期目标` : `V${receipt.version} 试用期目标已退回主管`;
    const detail = confirmed ? "确认时间（北京时间）" + new Date(receipt.actedAt).toLocaleString("sv-SE", {
      timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short",
    }) : "修改意见　" + receipt.noteSummary;
    const card = buildFeishuCard({ title, detail, buttonLabel: "查看完整目标", path: probationGoalCardPath(receipt.caseId, receipt.version) }, config);
    if (confirmed) card.header.template = "green";
    return { kind: "toast", type: "success", content: title, card };
  } catch (error) {
    if (error instanceof DomainError && error.status >= 400 && error.status < 500) {
      const content = error.status === 403 || error.status === 404
        ? "无法核对这张卡片和当前账号，请打开目标原单查看。" : error.publicMessage;
      return { kind: "toast", type: "error", content };
    }
    throw error;
  }
}

export function isProbationQuery(text: string): boolean {
  const subject = text.replace(/\s+/gu, "").replace(/[。？！?!]+$/u, "")
    .replace(/^(?:请|帮我)/u, "").replace(/^(?:查看|查询|看看|查一下|看一下|查)/u, "")
    .replace(/^(?:我们组的|我的?)/u, "").replace(/(?:怎么样了|怎么样|如何|有哪些|情况|了)$/u, "");
  return /^(?:试用期(?:待办|管理|进展|进度|目标(?:书|签了吗|确认了吗|签了没)?)?|转正(?:待办|进展|进度)|目标签了吗|目标确认了吗|负责的试用期员工|试用期员工待办|打开(?:我的)?试用期目标书|确认(?:我的)?试用期目标)$/u.test(subject);
}
