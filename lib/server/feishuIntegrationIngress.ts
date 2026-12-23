import {handleSupplyCardAction,isSupplyProcessAction} from '../../db/administrationCardActions';
import {dispatchSupplyDeliveries} from '../../db/administrationDeliveries';
import { acceptAssistantMessage } from '../../db/feishuAssistantIngress';
import { acceptFeishuRecruitmentDecision } from '../../db/feishuRecruitmentApproval';
import type { FeishuIngressDispatch } from './feishuIngress';
import { DomainError } from './httpErrors';
import { backgroundScheduler } from './backgroundTasks';
import { processRegisteredFeishuIntegrations } from '../../worker/feishuIntegrationRegistry';
import { logServerEvent } from './safeLogger';
import { markTaskReconcile } from '../../db/feishuTaskEvents';
import { parseTaskHint } from '../feishu/taskPolicy';
import { handleInterviewEvaluationCardAction, INTERVIEW_EVALUATION_DENIED } from '../../db/recruitment/interviewEvaluationFeishu';
import { handleRecommendationFeishuReply } from '../../db/recruitment/recommendationFeishuReply';
import { handleWeeklyCard, isWeeklyAction } from '../../db/weeklyReports/cardActions';
import { handleProbationGoalAction, PROBATION_CARD_DENIED } from '../../db/probationFeishuCallbacks';

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const string = (value: unknown) => typeof value === 'string' ? value : '';

/** The callback only accepts durable work. Scheduler failure leaves the cron recovery intact. */
export function feishuIntegrationIngress(schedule?: (work: Promise<unknown>) => void): FeishuIngressDispatch {
  return async ({ db, config, payload, actor, openId }) => {
    const event = object(payload.event), action = object(event.action ?? payload.action);
    const header = object(payload.header);
    // Task events contain no reliable human actor. Persist a fetch hint only.
    if (header.event_type === 'task.task.update_user_access_v2') {
      const hint = parseTaskHint(event);
      if (!hint || header.app_id !== config.appId || header.tenant_key !== config.tenantKey) return { kind: 'handled' };
      try {
        await markTaskReconcile(db, { appId: config.appId, tenantKey: config.tenantKey,
          eventId: string(header.event_id), guid: hint.guid, eventTypes: event.event_types as string[] });
        return { kind: 'handled' };
      } catch { return { kind: 'retry' }; }
    }
    const value = object(action.value), message = object(event.message);
    if (value.action === 'probation_goal_confirm' || value.action === 'probation_goal_return') {
      if (!event.action) return { kind: 'toast', type: 'error', content: PROBATION_CARD_DENIED };
      return handleProbationGoalAction(db, config, {
        header, operator: object(event.operator), openId,
        action: value.action === 'probation_goal_confirm' ? 'goal-confirm' : 'goal-return',
        deliveryId: value.deliveryId, form: action.form_value,
        messageId: object(event.context).open_message_id,
      });
    }
    if (value.action === 'interview-eval-open' || value.action === 'interview-eval-submit') {
      const operator = object(event.operator);
      if (!event.action || header.event_type !== 'card.action.trigger' || header.app_id !== config.appId || header.tenant_key !== config.tenantKey
        || operator.tenant_key !== config.tenantKey || !openId || operator.open_id !== openId) {
        return { kind: 'toast', type: 'error', content: INTERVIEW_EVALUATION_DENIED };
      }
      let formValue: Record<string, unknown>;
      try {
        formValue = object(typeof action.form_value === 'string' ? JSON.parse(action.form_value) : action.form_value);
      } catch {
        return { kind: 'toast', type: 'error', content: '反馈表单数据格式异常，请重新填写并提交。' };
      }
      return handleInterviewEvaluationCardAction(db, config, actor, { openId, unionId: string(operator.union_id) }, value, formValue);
    }
    if (isWeeklyAction(value.action)) {
      const operator = object(event.operator);
      if (header.event_type !== 'card.action.trigger' || header.app_id !== config.appId || header.tenant_key !== config.tenantKey ||
        operator.tenant_key !== config.tenantKey || !openId || operator.open_id !== openId) {
        return { kind: 'toast', type: 'error', content: '请在本企业的飞书周报卡片上操作。' };
      }
      return handleWeeklyCard(db, config, { openId, unionId: string(operator.union_id),
        messageId: string(object(event.context).open_message_id) }, value, action.form_value);
    }
    const supplyAction = isSupplyProcessAction(value.action);
    const recruitment = value.action === 'recruitment-decision';
    const recommendationReply = value.action === 'recommendation-reply-open' || value.action === 'recommendation-reply-submit';
    let text = '';
    if (message.message_type === 'text') {
      try { text = string(object(JSON.parse(string(message.content))).text).trim(); } catch { /* Invalid messages are never accepted. */ }
    }
    const assistant = /^问\s*FORGE(?:\s|$)/iu.test(text);
    if (!supplyAction && !recruitment && !recommendationReply && !assistant) return null;
    try {
      if (supplyAction) {
        const operator = object(payload.operator ?? event.operator);
        const operatorId = string(operator.open_id) || string(object(operator.operator_id).open_id);
        if (!operatorId || operatorId !== openId || (string(header.app_id) || string(payload.app_id) || string(event.app_id)) !== config.appId
          || (string(header.tenant_key) || string(payload.tenant_key) || string(event.tenant_key)) !== config.tenantKey) return {kind:'toast',type:'error',content:'当前领用单或行政接收人不可用。'};
        const outcome=await handleSupplyCardAction(db,config,operatorId,value,action.form_value);
          if(['supply-reject-submit','supply-fulfill-submit','supply-fulfill-all'].includes(string(value.action))){
          try{const defer=schedule??backgroundScheduler();defer(Promise.resolve().then(()=>dispatchSupplyDeliveries(db,config)).catch(()=>{
            logServerEvent('warn',{event:'feishu.supply.background',requestId:crypto.randomUUID(),route:'feishu-integrations',outcome:'failed',reasonCode:'deferred_to_scheduler'});
          }));}catch{/* Durable receipt and movement deliveries remain available to cron. */}
        }
        return outcome;
      }
      if (recommendationReply) {
        const modern = !!event.action;
        const operator = object(modern ? event.operator : payload.operator);
        const operatorId = string(operator.open_id) || string(object(operator.operator_id).open_id);
        const envelope = modern ? header : payload;
        if ((modern && header.event_type !== 'card.action.trigger')
          || (envelope.app_id && envelope.app_id !== config.appId)
          || (envelope.tenant_key && envelope.tenant_key !== config.tenantKey) || !openId || operatorId !== openId
          || (operator.tenant_key !== undefined && operator.tenant_key !== config.tenantKey)) {
          return { kind: 'toast', type: 'error', content: '请在本企业的飞书简历推荐卡片上操作。' };
        }
        const messageId = string(object(event.context).open_message_id);
        const directoryOperator = modern && header.app_id === config.appId && header.tenant_key === config.tenantKey
          && operator.tenant_key === config.tenantKey && operator.open_id === openId && messageId
          ? { openId, messageId, unionId:string(operator.union_id), userId:string(operator.user_id) } : null;
        const form = typeof action.form_value === 'string' ? JSON.parse(action.form_value) : action.form_value;
        return await handleRecommendationFeishuReply(db, config, actor, value, form, directoryOperator);
      }
      if (!actor) return { kind: 'toast', type: 'error', content: '请先在本站绑定有效的飞书账号。' };
      if (recruitment) {
        const form = typeof action.form_value === 'string' ? JSON.parse(action.form_value) : action.form_value;
        await acceptFeishuRecruitmentDecision(db, config, actor, value, form);
      } else {
        if (message.chat_type !== 'p2p' || object(event.sender).sender_type !== 'user'
          || object(payload.header).event_type !== 'im.message.receive_v1') return { kind: 'handled' };
        await acceptAssistantMessage(db, config, { openId, messageId: string(message.message_id), text });
      }
      try {
        const defer = schedule ?? backgroundScheduler();
        defer(Promise.resolve().then(() => processRegisteredFeishuIntegrations(db, config)).catch(() => {
          logServerEvent('warn', { event: 'feishu.integration.background', requestId: crypto.randomUUID(), route: 'feishu-integrations', outcome: 'failed', reasonCode: 'deferred_to_scheduler' });
        }));
      } catch { /* Acceptance is durable; the existing two-minute scheduler resumes it. */ }
      return recruitment ? { kind: 'toast', type: 'success', content: '已收到决定，处理结果将更新到本站。' } : { kind: 'handled' };
    } catch (error) {
      if (recommendationReply && error instanceof DomainError && [400,403,404,409].includes(error.status)) {
        const content = error.status === 403 || error.status === 404
          ? '请在本人收到的简历推荐卡片上操作。若仍无法提交，请联系推荐人。' : error.publicMessage;
        return { kind: 'toast', type: 'error', content };
      }
      if (error instanceof TypeError || error instanceof SyntaxError || error instanceof DomainError && [400,403,404,409].includes(error.status)
        || error instanceof Error && /^FEISHU_(ASSISTANT|WORK_LIMIT)/u.test(error.message)) {
        return { kind: 'toast', type: 'error', content: supplyAction&&error instanceof DomainError?error.publicMessage:supplyAction&&error instanceof TypeError?error.message:error instanceof Error && error.message === 'FEISHU_WORK_LIMIT_REACHED'
          ? '请求较多，请等待当前问题完成后再试。' : '当前请求无法处理，请回本站核对权限、版本或填写内容。' };
      }
      return { kind: 'retry' };
    }
  };
}
