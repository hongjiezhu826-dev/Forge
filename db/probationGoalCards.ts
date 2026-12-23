import { expectedHttpError } from "../lib/server/httpErrors";
import { conflict, invalid } from "../lib/probation/validation";
import type { FeishuStableIdentity } from "../lib/server/feishuClient";
import { resolveAccountGroupContext } from "../app/auth/accountGroupContext";
import { probationBotActor, probationBotRecipient } from "./probationBotIdentity";
import type { BotApp } from "./probationBotRecipients";
import { probationGoalRecipientProof } from "./probation/goalDelivery";
import { probationDeliveryBinding } from "./probation/deliveryAddress";
import { hash } from "./probation/requests";
import { mutateCase } from "./probation/store";

type Delivery = {case_id:string; task_key:string; assignee_id:string; destination_binding:string; active:number; revision:number; prior_revision:number|null};
type RosterRecipient={user_id:string; username:string; source_id:string; web_open_id:string; union_id:string; binding_id:string};
const rosterPrefix="goal-roster:";

export async function probationRosterGoalRecipient(db:D1Database,app:BotApp,caseId:string,version:number,userId:string,
  operator?:{openId:string;unionId?:string;userId?:string}) {
  const predicate=probationGoalRecipientProof(app.groupId,caseId,version,app);
  let query=`SELECT * FROM (${predicate.sql}) p WHERE p.user_id=?`;
  const bindings=[...predicate.bindings,userId];
  if (operator?.userId) {
    query+=` AND NOT EXISTS(SELECT 1 FROM feishu_bindings f WHERE f.account_group_id=? AND f.tenant_key=p.tenant_key
      AND ((f.app_id=p.web_app AND f.open_id=p.web_open_id) OR (f.app_id=p.hr_app AND f.open_id=p.hr_open_id))
      AND f.verified_binding_id=f.id AND f.verified_user_id NOT IN ('',?))`;
    bindings.push(app.groupId,operator.userId);
  }
  const row=await db.prepare(query).bind(...bindings).first<RosterRecipient>();
  if(!row || (operator && (operator.openId!==row.web_open_id || (operator.unionId && operator.unionId!==row.union_id)))) return null;
  const scope=await resolveAccountGroupContext(db,{userId:row.user_id,username:row.username},app.groupId);
  if (!scope || scope.platformRole!=="standard" || scope.effectiveRole==="visitor") return null;
  const bindingId=rosterPrefix+JSON.stringify([caseId,version,row.user_id,row.source_id,row.binding_id,app.appId,app.tenantKey,row.web_open_id,row.union_id]);
  const proof={sql:`SELECT 1 FROM (${query}) matched WHERE matched.source_id=? AND matched.binding_id=? AND matched.web_open_id=? AND matched.union_id=?`,
    args:[...bindings,row.source_id,row.binding_id,row.web_open_id,row.union_id]};
  return {scope,userId:row.user_id,destination:{type:"open_id" as const,id:row.web_open_id},bindingId,proof};
}

export async function probationGoalDeliveryRecipient(db:D1Database,app:BotApp,caseId:string,version:number,userId:string) {
  const verified=await probationRosterGoalRecipient(db,app,caseId,version,userId);
  if(verified) return verified;
  // A goal issued with roster evidence must keep that evidence through delivery and signing.
  const direct=`SELECT 1 FROM probation_cases c JOIN employee_records e
    ON e.account_group_id=c.account_group_id AND e.id=c.employee_id
    JOIN json_each(c.record_json,'$.versions') v
    WHERE c.account_group_id=? AND c.id=? AND c.employee_user_id=? AND c.deleted_at IS NULL
    AND json_extract(v.value,'$.number')=? AND json_type(v.value,'$.feishuRecipient') IS NULL
    AND coalesce(json_extract(v.value,'$.offeredTo.id'),c.employee_user_id)=c.employee_user_id
    AND NOT EXISTS(SELECT 1 FROM probation_roster_candidates r
      WHERE r.account_group_id=c.account_group_id AND ((e.employee_no<>'' AND r.employee_no=e.employee_no) OR EXISTS(
        SELECT 1 FROM probation_roster_links l WHERE l.account_group_id=c.account_group_id AND l.employee_id=c.employee_id AND l.source_id=r.source_id)))`;
  const args=[app.groupId,caseId,userId,version];
  if (!await db.prepare(direct).bind(...args).first()) return null;
  const linked=await probationBotRecipient(db,app,userId);
  return linked && {...linked,proof:{sql:`SELECT 1 WHERE EXISTS(${direct}) AND EXISTS(${linked.proof.sql})`,
    args:[...args,...linked.proof.args]}};
}

export async function acceptProbationGoalCard(db:D1Database, app:BotApp, openId:string, sender:FeishuStableIdentity,
  input:Record<string,unknown>) {
  const {action,eventId,deliveryId,messageId,note} = input;
  if ((action!=="goal-confirm" && action!=="goal-return") ||
      typeof eventId!=="string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(eventId) ||
      typeof deliveryId!=="string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(deliveryId) ||
      typeof messageId!=="string" || !/^om_[A-Za-z0-9_-]{1,180}$/u.test(messageId))
    invalid("目标卡片缺少有效的飞书回执信息。");
  if (action==="goal-return" && (typeof note!=="string" || !note.trim() || note.length>1000))
    invalid("请填写退回主管的修改意见，最多 1000 字。");

  const requestId="pbcard-"+await hash([app.appId,app.tenantKey,eventId]);
  const delivery=await db.prepare(`SELECT d.case_id,d.task_key,d.assignee_id,d.destination_binding,d.active,c.revision,
    (SELECT json_extract(r.result_json,'$.revision')-1 FROM probation_requests r WHERE r.account_group_id=d.account_group_id
      AND r.actor_id=d.assignee_id AND r.request_id=?) prior_revision
    FROM probation_bot_deliveries d JOIN probation_cases c ON c.account_group_id=d.account_group_id AND c.id=d.case_id
    WHERE d.account_group_id=? AND d.id=? AND d.external_id=? AND d.status='sent' AND c.deleted_at IS NULL`)
    .bind(requestId,app.groupId,deliveryId,messageId).first<Delivery>();
  if (!delivery || !delivery.destination_binding.startsWith(probationDeliveryBinding(app.appId,""))) throw expectedHttpError("access_denied");
  const match=/^confirm-([1-9]\d{0,7})$/u.exec(delivery.task_key);
  if (!match) throw expectedHttpError("access_denied");
  const version=Number(match[1]);
  const byRoster=delivery.destination_binding.startsWith(probationDeliveryBinding(app.appId,rosterPrefix));
  const actor=byRoster ? await probationRosterGoalRecipient(db,app,delivery.case_id,version,delivery.assignee_id,{...sender,openId})
    : await probationBotActor(db,app,openId,sender);
  if(!actor || actor.userId!==delivery.assignee_id) throw expectedHttpError("access_denied");
  const recipient=byRoster ? actor : await probationGoalDeliveryRecipient(db,app,delivery.case_id,version,actor.userId);
  if (!recipient || probationDeliveryBinding(app.appId,recipient.bindingId)!==delivery.destination_binding) throw expectedHttpError("access_denied");
  if (!delivery.active && delivery.prior_revision===null) conflict("这一版目标已经办理或撤回，请查看最新记录。");
  const command = {
    action:action==="goal-confirm" ? "confirm" as const : "return" as const, version,
    input:{source:"feishu-work-card",deliveryId,messageId,...(action==="goal-return" ? {note:(note as string).trim()} : {})},
  };
  // An exact retry may read its committed receipt after the signing task closes.
  // Both the latest Feishu operator proof and this specific delivered message are checked in the write transaction.
  const guard={sql:`EXISTS(${actor.proof.sql}) ${byRoster?"":"AND EXISTS("+recipient.proof.sql+")"} AND EXISTS(
    SELECT 1 FROM probation_bot_deliveries d WHERE d.account_group_id=? AND d.id=? AND d.case_id=? AND d.task_key=?
      AND d.assignee_id=? AND d.external_id=? AND d.destination_binding=? AND d.status='sent'
      AND (d.active=1 OR EXISTS(SELECT 1 FROM probation_requests r WHERE r.account_group_id=d.account_group_id
        AND r.actor_id=d.assignee_id AND r.case_id=d.case_id AND r.request_id=?)))`,
    bindings:[...actor.proof.args,...(byRoster?[]:recipient.proof.args),app.groupId,deliveryId,delivery.case_id,delivery.task_key,actor.userId,
      messageId,delivery.destination_binding,requestId]};
  const result=await mutateCase(db,actor.scope,delivery.case_id,command,requestId,delivery.prior_revision ?? delivery.revision,guard);
  const saved=result.record.versions.find(candidate=>candidate.number===version);
  if (!saved || (command.action==="confirm" ? saved.employee?.userId!==actor.userId : saved.status!=="returned"))
    conflict("未取得这一版目标的办理回执，请打开网页核对。");
  const receipt = { caseId: delivery.case_id, version, actedAt: result.record.updatedAt };
  if (command.action === "confirm") return { ...receipt, outcome: "confirmed" as const };
  const noteCharacters = Array.from(saved.feedback.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim());
  const noteSummary = noteCharacters.length > 300 ? noteCharacters.slice(0, 299).join("") + "…" : noteCharacters.join("");
  return { ...receipt, outcome: "returned" as const, noteSummary };
}
