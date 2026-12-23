import { hasCapability } from '../../app/auth/capabilities';
import { expectedHttpError } from '../../lib/server/httpErrors';

export const WORKFLOW_TYPES = ['qa', 'handoff', 'supplies', 'probation', 'leave', 'remedy', 'travel_draft', 'mail', 'system'] as const;
export type WorkflowType = typeof WORKFLOW_TYPES[number];
export const workflowLabels: Record<WorkflowType, string> = {
  qa: '问答', handoff: '人工转接', supplies: '物资领用', probation: '试用期', leave: '请假',
  remedy: '补卡', travel_draft: '出差草稿', mail: '邮件', system: '系统',
};
export const OUTCOMES = ['answered', 'no_knowledge', 'model_error', 'delivery_error', 'processing_error', 'service_unavailable', 'human_pending', 'human_replied', 'human_closed'] as const;
export const REVIEWS = ['unreviewed', 'reviewed', 'follow_up', 'knowledge_gap'] as const;
export type Outcome = typeof OUTCOMES[number];
export type ReviewState = typeof REVIEWS[number];
export type PolicyExcerpt = {title: string; excerpt: string};
export type PolicyEvidence = {focus: PolicyExcerpt[]; matches: PolicyExcerpt[]};
export type MonitorEvent = {
  policyEvidence?: PolicyEvidence;
  id: string; occurredAt: string; employeeKey: string; employeeName: string; department: string;
  chatType: 'p2p' | 'group'; question: string; answer: string; outcome: Outcome;
  delivery: 'sent' | 'failed' | 'unknown'; durationMs: number; model: string;
  sourceTitles: string[]; errorCode: string; truncated: boolean; workflowType?: WorkflowType;
  handoffTicketId?: string; messageRole?: 'employee' | 'agent' | 'system'; handoffState?: 'open' | 'closed';
};
export type ServiceTimes = {received: string|null; completed: string|null; confirmed: string|null};
export type ServiceQuality = {
  received:number; completed:number; confirmed:number; resolved:number; repeatQuestions:number;
  handlingSeconds:number|null; confirmationSeconds:number|null;
};
export type MonitorRecord = MonitorEvent & {
  serviceTimes?: ServiceTimes;
  receivedAt: string; reviewState: ReviewState; reviewNote: string; reviewedBy: string; reviewedAt: string; version: number; workflowType: WorkflowType;
};
export type MonitorQuery = { q: string; employee: string; from: string; to: string; outcome: string; review: string; page: number; ticket?: string; employeeKey?: string; workflowType?: WorkflowType };
export type MonitorEmployeeGroup = { employeeKey:string; employeeName:string; department:string; lastOccurredAt:string; total:number; exceptions:number; pending:number };
export type MonitorEmployeeRecords = { employeeKey:string; items:MonitorRecord[]; total:number; page:number; pageSize:number };
export type MonitorTopic = {
  label: string; questions: number; transfers: number; unanswered: number; failures: number; open: number; gaps: number;
};
export type MonitorSnapshot = {
  topics?: MonitorTopic[];
  quality?: ServiceQuality;
  items: MonitorRecord[]; total: number; page: number; pageSize: number;
  employeeGroups: MonitorEmployeeGroup[]; totalEmployees:number;
  metrics: { total: number; employees: number; delivered: number; exceptions: number; pending: number };
  trend: Array<{ date: string; total: number; exceptions: number }>;
  connection: { configured: boolean; lastReceivedAt: string | null };
};
export const outcomeLabels: Record<Outcome, string> = { answered: '已回复', no_knowledge: '无制度依据', model_error: '模型失败', delivery_error: '发送失败', processing_error: '处理失败', service_unavailable: '服务未就绪', human_pending:'人工处理中', human_replied:'人工已回复', human_closed:'人工已结束' };
export const reviewLabels: Record<ReviewState, string> = { unreviewed: '待复核', reviewed: '已复核', follow_up: '待跟进', knowledge_gap: '待补知识' };
export const deliveryLabels = { sent: '已送达', failed: '发送失败', unknown: '未确认' };
export function canMonitorHrBot(role: unknown): boolean { return hasCapability(role, 'hrBot.monitor.view'); }
function invalid(): never { throw expectedHttpError('invalid_request'); }
function text(value: unknown, max: number, required = false): string {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()) || value.includes('\0')) invalid();
  return value;
}
function realDate(value: string): boolean {
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
function parseEvidence(raw: unknown, sources: string[], answer: string): PolicyEvidence {
  if(!raw || typeof raw !== 'object' || Object.keys(raw).some(k=>k!=='focus' && k!=='matches')) invalid();
  const parts=(value:unknown, checkAnswer:boolean) => {
    if(!Array.isArray(value) || value.length>5) invalid();
    return value.map(row=>{
      if(!row || typeof row!=='object' || Object.keys(row).some(k=>k!=='title' && k!=='excerpt')) invalid();
      const title=text(row.title,300,true), excerpt=text(row.excerpt,300,true);
      if(!sources.includes(title) || (checkAnswer && !answer.includes(excerpt))) invalid();
      return {title,excerpt};
    });
  };
  const {focus,matches}=raw as Record<string,unknown>;
  return {focus:parts(focus,false),matches:parts(matches,true)};
}

export function parseMonitorEvent(value: unknown): MonitorEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const v = value as Record<string, unknown>;
  const keys = ['id','occurredAt','employeeKey','employeeName','department','chatType','question','answer','outcome','delivery','durationMs','model','sourceTitles','policyEvidence','errorCode','truncated','handoffTicketId','messageRole','handoffState','workflowType'];
  if (Object.keys(v).some(k => !keys.includes(k))) invalid();
  const workflowType = v.workflowType === undefined ? 'qa' : v.workflowType as WorkflowType;
  if (!WORKFLOW_TYPES.includes(workflowType)) invalid();
  const occurredAt = text(v.occurredAt, 40, true);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(occurredAt) || !realDate(occurredAt.slice(0,10)) || !Number.isFinite(Date.parse(occurredAt))) invalid();
  if (!OUTCOMES.includes(v.outcome as Outcome) || !['sent','failed','unknown'].includes(v.delivery as string) || !['p2p','group'].includes(v.chatType as string)) invalid();
  if (!Number.isSafeInteger(v.durationMs) || Number(v.durationMs) < 0 || Number(v.durationMs) > 86400000 || typeof v.truncated !== 'boolean') invalid();
  if (!Array.isArray(v.sourceTitles) || v.sourceTitles.length > 30) invalid();
  const sourceTitles=v.sourceTitles.map(s=>text(s,300,true));
  const answer=text(v.answer,100000);
  const hasHandoff=['handoffTicketId','messageRole','handoffState'].some(k=>v[k]!==undefined);
  let handoff: Pick<MonitorEvent,'handoffTicketId'|'messageRole'|'handoffState'> = {};
  if(hasHandoff) {
    const id=text(v.handoffTicketId,64,true);
    if(!/^HR-[A-Za-z0-9-]+$/.test(id) || !['employee','agent','system'].includes(v.messageRole as string) || !['open','closed'].includes(v.handoffState as string)) invalid();
    handoff={handoffTicketId:id,messageRole:v.messageRole as MonitorEvent['messageRole'],handoffState:v.handoffState as MonitorEvent['handoffState']};
  } else if(String(v.outcome).startsWith('human_')) invalid();
  return {
    id: text(v.id, 128, true), occurredAt: new Date(occurredAt).toISOString(), employeeKey: text(v.employeeKey,128,true),
    employeeName: text(v.employeeName,120), department: text(v.department,120), chatType: v.chatType as MonitorEvent['chatType'],
    question: text(v.question,50000,true), answer, outcome: v.outcome as Outcome,
    workflowType, delivery: v.delivery as MonitorEvent['delivery'], durationMs: v.durationMs as number, model: text(v.model,120),
    sourceTitles, ...(v.policyEvidence===undefined?{}:{policyEvidence:parseEvidence(v.policyEvidence,sourceTitles,answer)}),
    errorCode: text(v.errorCode,80), truncated: v.truncated, ...handoff,
  };
}
export function parseMonitorQuery(params: URLSearchParams): MonitorQuery {
  const q = text(params.get('q') || '',200), employee = text(params.get('employee') || '',128);
  const outcome = params.get('outcome') || '', review = params.get('review') || '';
  const workflowType = (params.get('workflowType') || undefined) as WorkflowType | undefined;
  if (workflowType && !WORKFLOW_TYPES.includes(workflowType)) invalid();
  if ((outcome && !OUTCOMES.includes(outcome as Outcome)) || (review && !REVIEWS.includes(review as ReviewState))) invalid();
  const pageText = params.get('page') || '1';
  if (!/^\d{1,6}$/.test(pageText) || Number(pageText) < 1) invalid();
  const bound = (name: string) => { const s = params.get(name) || ''; if (s && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !realDate(s))) invalid(); return s; };
  const fromDate = bound('from'), toDate = bound('to');
  if (fromDate && toDate && fromDate > toDate) invalid();
  const ticket=text(params.get('ticket')||'',64); if(ticket && !/^HR-[A-Za-z0-9-]+$/.test(ticket)) invalid();
  const employeeKey=params.has('employeeKey')?text(params.get('employeeKey'),128,true):undefined;
  return { q, employee, outcome, review, ticket, employeeKey, workflowType, page: Number(pageText),
    from: fromDate ? new Date(`${fromDate}T00:00:00+08:00`).toISOString() : '',
    to: toDate ? new Date(Date.parse(`${toDate}T00:00:00+08:00`) + 86400000).toISOString() : '',
  };
}
export function monitorCsv(records: MonitorRecord[]): string {
  const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[\s\uFEFF]*[=+@-]/u.test(s)) s = "'" + s; return '"' + s.replaceAll('"','""') + '"'; };
  const excerpts=(items:PolicyExcerpt[]|undefined)=>items?.map(item=>item.title+' · '+item.excerpt).join('\n');
  const rows: unknown[][] = [['提问时间（北京时间）','员工','飞书用户标识','部门','场景','问题或人工操作','回答或转发内容','处理结果','送达状态','耗时(ms)','模型或人工服务','输入制度范围','检索重点','答复中可核对的原文','复核状态','备注','复核人','复核时间','正文是否截断','人工工单','消息角色','人工状态','业务类型']];
  for (const r of records) rows.push([new Date(r.occurredAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}),r.employeeName,r.employeeKey,r.department,r.chatType === 'p2p' ? '私聊' : '群聊',r.question,r.answer,outcomeLabels[r.outcome],deliveryLabels[r.delivery],r.durationMs,r.model,r.sourceTitles.join('；'),excerpts(r.policyEvidence?.focus),excerpts(r.policyEvidence?.matches),reviewLabels[r.reviewState],r.reviewNote,r.reviewedBy,r.reviewedAt,r.truncated ? '是' : '否',r.handoffTicketId||'',r.messageRole==='agent'?'人工客服':r.messageRole==='system'?'系统':'员工',r.handoffState==='open'?'处理中':r.handoffState==='closed'?'已结束':'',workflowLabels[r.workflowType]]);
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
