import { env } from 'cloudflare:workers';
import { isInternalBotConfigured } from '../lib/server/internalBotAuth';
import { requireTenantScope, revalidateTenantScope, type AccountGroupContext, type TenantScope } from '../app/auth/accountGroupContext';
import { hasCapability } from '../app/auth/capabilities';
import { expectedHttpError } from '../lib/server/httpErrors';
import { runTenantTransaction } from './tenantTransactions';
import { directoryGeneration, freshDirectoryGeneration } from './core/feishuDirectorySql';
import { canMonitorHrBot, REVIEWS, type MonitorEvent, type MonitorRecord, type MonitorQuery, type MonitorSnapshot, type MonitorEmployeeRecords, type MonitorEmployeeGroup, type MonitorTopic, type ReviewState } from '../features/hrBotMonitoring/contracts';

type Session = { role: unknown; accountGroup?: AccountGroupContext };
type ReviewInput = {id:string;reviewState:ReviewState;reviewNote:string;expectedVersion:number};
type Row = Omit<MonitorRecord,'sourceTitles'|'truncated'> & { sourceTitlesJson: string; evidenceJson: string|null; serviceTimesJson:string|null; truncated: number };
// Only the HR app's Open ID identifies the sender. A Forge login is not required.
const directoryPeople = `SELECT p.account_group_id, p.hr_open_id AS employee_key, trim(p.name) AS directory_name,
  (SELECT group_concat(label,' / ') FROM (
    SELECT trim(d.name) AS label FROM json_each(p.department_ids_json) j
    JOIN probation_org_departments d ON d.account_group_id=p.account_group_id AND d.id=j.value AND d.observed_at=p.observed_at
    WHERE trim(d.name)<>'' GROUP BY trim(d.name) ORDER BY min(j.key)
  )) AS directory_department
  FROM probation_org_people p WHERE p.account_group_id=?1
    AND EXISTS (SELECT 1 FROM probation_org_state s WHERE ${directoryGeneration} AND ${freshDirectoryGeneration})`;

function latestField(field: 'employee_name' | 'department') {
  return `(SELECT h.${field} FROM hr_bot_logs h
    WHERE h.account_group_id=k.account_group_id AND h.employee_key=k.employee_key AND trim(h.${field})<>''
    ORDER BY h.occurred_at DESC,h.id DESC LIMIT 1)`;
}

// Resolve one identity per employee before date filtering or pagination. ?1 is always the authorized group.
const identifiedLogs = `hr_bot_logs JOIN (
  SELECT k.account_group_id,k.employee_key,
    coalesce(${latestField('employee_name')},d.directory_name,'') AS matched_name,
    coalesce(${latestField('department')},d.directory_department,'') AS matched_department
  FROM (SELECT DISTINCT account_group_id,employee_key FROM hr_bot_logs WHERE account_group_id=?1) k
  LEFT JOIN (${directoryPeople}) d USING(account_group_id,employee_key)
) identity USING(account_group_id,employee_key)`;

const serviceReceived="min(CASE WHEN h.message_role='employee' AND h.handoff_state='open' THEN h.occurred_at END)";
const serviceDone="min(CASE WHEN h.message_role='agent' AND h.handoff_state='closed' AND h.id GLOB 'service-done:*' THEN h.occurred_at END)";
const serviceConfirmed="min(CASE WHEN h.message_role='employee' AND h.handoff_state='closed' AND (h.id GLOB 'service-resolved:*' OR h.id GLOB 'service-unresolved:*') THEN h.occurred_at END)";
const COLUMNS = `id,occurred_at AS occurredAt,received_at AS receivedAt,employee_key AS employeeKey,
 CASE WHEN trim(employee_name)='' THEN matched_name ELSE employee_name END AS employeeName,
 CASE WHEN trim(department)='' THEN matched_department ELSE department END AS department,
 chat_type AS chatType,question,answer,outcome,delivery,duration_ms AS durationMs,model,source_titles_json AS sourceTitlesJson,policy_evidence_json AS evidenceJson,
 error_code AS errorCode,truncated,review_state AS reviewState,review_note AS reviewNote,reviewed_by AS reviewedBy,reviewed_at AS reviewedAt,version,
 CASE WHEN handoff_ticket_id<>'' THEN (SELECT json_object('received',${serviceReceived},'completed',${serviceDone},'confirmed',${serviceConfirmed})
 FROM hr_bot_logs h WHERE h.account_group_id=hr_bot_logs.account_group_id AND h.handoff_ticket_id=hr_bot_logs.handoff_ticket_id
 AND h.employee_key=hr_bot_logs.employee_key) END AS serviceTimesJson,
 handoff_ticket_id AS handoffTicketId,message_role AS messageRole,handoff_state AS handoffState,workflow_type AS workflowType`;
function record(row: Row): MonitorRecord {
  const {sourceTitlesJson,evidenceJson,serviceTimesJson,...rest} = row;
  return {...rest,...(serviceTimesJson?{serviceTimes:JSON.parse(serviceTimesJson) as MonitorRecord['serviceTimes']}:{}),
    ...(evidenceJson?{policyEvidence:JSON.parse(evidenceJson) as MonitorRecord["policyEvidence"]}:{}),sourceTitles:JSON.parse(sourceTitlesJson) as string[],truncated:Boolean(row.truncated)};
}
export async function openHrBotMonitor(session: Session, db = env.DB) {
  if (!canMonitorHrBot(session.role)) throw expectedHttpError('access_denied');
  const scope = await revalidateTenantScope(db, requireTenantScope(session));
  if (!hasCapability(scope.effectiveRole,'hrBot.monitor.view')) throw expectedHttpError('access_denied');
  return {
    list: (query:MonitorQuery) => listRecords(scope,query,db),
    employee: (query:MonitorQuery) => listEmployeeRecords(scope,query,db),
    detail: (id:string) => readRecord(scope,id,db),
    exportCsvRows: (query:MonitorQuery) => exportRecords(scope,query,db),
    review: (input:ReviewInput) => saveReview(session,scope,input,db),
  };
}
export async function ingestMonitorEvents(accountGroupId: string, events: MonitorEvent[], db = env.DB) {
  const receivedAt = new Date().toISOString();
  const insert = db.prepare(`WITH sender AS (SELECT ?1 AS account_group_id,?2 AS employee_key,?3 AS employee_name,?4 AS department)
  INSERT INTO hr_bot_logs (
    account_group_id,id,occurred_at,received_at,employee_key,employee_name,department,chat_type,question,answer,
    outcome,delivery,duration_ms,model,source_titles_json,policy_evidence_json,error_code,truncated,handoff_ticket_id,message_role,handoff_state,workflow_type
  ) SELECT account_group_id,?,?,?,employee_key,
    CASE WHEN trim(employee_name)='' THEN coalesce(directory_name,'') ELSE employee_name END,
    CASE WHEN trim(department)='' THEN coalesce(directory_department,'') ELSE department END,
    ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
  FROM sender LEFT JOIN (${directoryPeople}) USING(account_group_id,employee_key)
  WHERE 1 ON CONFLICT(account_group_id,id) DO NOTHING`);
  return runTenantTransaction(db, { accountGroupId, systemJob: 'hr-bot-monitor' }, events.map(event =>
    insert.bind(accountGroupId,event.employeeKey,event.employeeName,event.department,event.id,event.occurredAt,receivedAt,
      event.chatType,event.question,event.answer,event.outcome,event.delivery,event.durationMs,event.model,
      JSON.stringify(event.sourceTitles),event.policyEvidence?JSON.stringify(event.policyEvidence):null,event.errorCode,Number(event.truncated),event.handoffTicketId ?? '',
      event.messageRole ?? 'employee',event.handoffState ?? '',event.workflowType ?? 'qa')
  ));
}
export async function ingestMonitorEvent(groupId: string, event: MonitorEvent, db = env.DB) {
  const [result] = await ingestMonitorEvents(groupId, [event], db);
  return {ok:true,id:event.id,duplicate:!result.meta.changes};
}
function where(group: string, q: MonitorQuery) {
  const clauses = ['account_group_id=?1']; const args: (string|number)[] = [group];
  // instr treats %, _, and quotation marks literally rather than wildcard SQL.
  if(q.q) {clauses.push('(instr(lower(question),lower(?))>0 OR instr(lower(answer),lower(?))>0)');args.push(q.q,q.q);}
  // Identity is account-wide, so an old unnamed record is found after a later
  // verified name arrives, even when that identity record is outside the dates.
  if(q.employee) {clauses.push(`(instr(lower(employee_key),lower(?))>0
    OR instr(lower(matched_name),lower(?))>0 OR instr(lower(matched_department),lower(?))>0 OR EXISTS (
    SELECT 1 FROM hr_bot_logs identity_log WHERE identity_log.account_group_id=hr_bot_logs.account_group_id
    AND identity_log.employee_key=hr_bot_logs.employee_key
    AND (instr(lower(identity_log.employee_name),lower(?))>0 OR instr(lower(identity_log.department),lower(?))>0)))`);
    args.push(q.employee,q.employee,q.employee,q.employee,q.employee);}
  if(q.employeeKey) {clauses.push('employee_key=?');args.push(q.employeeKey);}
  if(q.ticket) {clauses.push('handoff_ticket_id=?');args.push(q.ticket);}
  if(q.workflowType) {clauses.push('workflow_type=?');args.push(q.workflowType);}
  for(const [column,value,operator] of [['occurred_at',q.from,'>='],['occurred_at',q.to,'<'],['outcome',q.outcome,'='],['review_state',q.review,'=']]) if(value) {clauses.push(`${column}${operator}?`);args.push(value);}
  return {sql:clauses.join(' AND '),args,countSource:q.employee ? identifiedLogs : 'hr_bot_logs'};
}
export async function listMonitorRecords(session: Session, query: MonitorQuery, db = env.DB): Promise<MonitorSnapshot> {
  return (await openHrBotMonitor(session,db)).list(query);
}
// Only an immediate private follow-up by the same employee can count as a transfer.
function topicCounts(db:D1Database, filter:ReturnType<typeof where>){
  return db.prepare(`WITH questions AS (
    SELECT hr_bot_logs.id,employee_key,occurred_at,chat_type,outcome,review_state,
      CASE
        WHEN workflow_type IN ('leave','remedy') THEN '假期与考勤'
        WHEN workflow_type='supplies' THEN '物资与采购'
        WHEN workflow_type='travel_draft' THEN '差旅与报销'
        WHEN workflow_type='mail' THEN '邮件'
        WHEN workflow_type='probation' THEN '试用与转正'
        WHEN question LIKE '%假%' OR question LIKE '%考勤%' OR question LIKE '%调休%' OR question LIKE '%补卡%' OR question LIKE '%打卡%' THEN '假期与考勤'
        WHEN question LIKE '%出差%' OR question LIKE '%差旅%' OR question LIKE '%报销%' OR question LIKE '%机票%' OR question LIKE '%酒店%' THEN '差旅与报销'
        WHEN question LIKE '%采购%' OR question LIKE '%领用%' OR question LIKE '%物资%' THEN '物资与采购'
        WHEN question LIKE '%工资%' OR question LIKE '%薪酬%' OR question LIKE '%福利%' OR question LIKE '%社保%' THEN '薪酬与福利'
        WHEN question LIKE '%入职%' OR question LIKE '%离职%' OR question LIKE '%合同%' OR question LIKE '%调岗%' THEN '人事手续'
        ELSE '其他问题' END AS label
      FROM ${filter.countSource} WHERE ${filter.sql}
      AND message_role='employee' AND workflow_type NOT IN ('handoff','system') AND handoff_ticket_id=''
  ), routed AS MATERIALIZED (
    SELECT q.*,CASE WHEN q.chat_type='p2p' THEN (
      SELECT CASE WHEN h.outcome='human_pending' AND h.handoff_ticket_id<>'' THEN h.handoff_ticket_id END
      FROM hr_bot_logs h WHERE h.account_group_id=?1 AND h.employee_key=q.employee_key AND h.chat_type='p2p'
        AND h.message_role='employee' AND h.occurred_at>q.occurred_at
        AND h.occurred_at<=strftime('%Y-%m-%dT%H:%M:%fZ',q.occurred_at,'+5 minutes')
      ORDER BY h.occurred_at,h.id LIMIT 1) END AS ticket
    FROM questions q
  )
  SELECT label,count(*) AS questions,count(ticket) AS transfers,
    sum(outcome='no_knowledge') AS unanswered,
    sum(outcome IN ('model_error','delivery_error','processing_error','service_unavailable')) AS failures,
    sum(ticket IS NOT NULL AND NOT EXISTS(SELECT 1 FROM hr_bot_logs c WHERE c.account_group_id=?1
        AND c.handoff_ticket_id=routed.ticket AND c.handoff_state='closed')) AS open,
    sum(review_state='knowledge_gap') AS gaps
  FROM routed GROUP BY label ORDER BY questions DESC,label`).bind(...filter.args).all<MonitorTopic>();
}

function serviceQuality(db:D1Database,filter:ReturnType<typeof where>){
  // Pick tickets under the active filters, then measure the complete life of each selected ticket.
  return db.prepare(`WITH chosen AS (
    SELECT DISTINCT employee_key,handoff_ticket_id FROM ${filter.countSource}
    WHERE ${filter.sql} AND handoff_ticket_id<>''
  ), rounds AS (
    SELECT ${serviceReceived} AS received, ${serviceDone} AS completed, ${serviceConfirmed} AS confirmed,
      max(h.message_role='employee' AND h.handoff_state='closed' AND h.id GLOB 'service-resolved:*') AS resolved,
      count(*) FILTER(WHERE h.message_role='employee' AND h.handoff_state='open' AND h.outcome='human_pending' AND h.question<>'转人工')
      -count(DISTINCT trim(h.question)) FILTER(WHERE h.message_role='employee' AND h.handoff_state='open' AND h.outcome='human_pending' AND h.question<>'转人工') AS repeated
    FROM chosen c JOIN hr_bot_logs h ON h.account_group_id=?1 AND h.handoff_ticket_id=c.handoff_ticket_id AND h.employee_key=c.employee_key
    GROUP BY c.employee_key,c.handoff_ticket_id
  )
  SELECT count(received) AS received,count(completed) AS completed,count(confirmed) AS confirmed,
    coalesce(sum(resolved),0) AS resolved,coalesce(sum(repeated),0) AS repeatQuestions,
    round(avg((julianday(completed)-julianday(received))*86400) FILTER(WHERE completed>=received)) AS handlingSeconds,
    round(avg((julianday(confirmed)-julianday(completed))*86400) FILTER(WHERE confirmed>=completed)) AS confirmationSeconds
  FROM rounds`).bind(...filter.args).first<NonNullable<MonitorSnapshot['quality']>>();
}

async function listRecords(scope:TenantScope, query:MonitorQuery, db:D1Database): Promise<MonitorSnapshot> {
  const filter = where(scope.accountGroupId,query);
  const [rows,metrics,trend,last,topics,quality] = await Promise.all([
    db.prepare(`SELECT employee_key AS employeeKey,
      matched_name AS employeeName, matched_department AS department,
      MAX(occurred_at) AS lastOccurredAt,COUNT(*) AS total,
      SUM(outcome NOT IN ('answered','human_pending','human_replied','human_closed')) AS exceptions,
      SUM(review_state<>'reviewed') AS pending
      FROM ${identifiedLogs} WHERE ${filter.sql} GROUP BY employee_key
      ORDER BY lastOccurredAt DESC,employee_key ASC LIMIT 25 OFFSET ?`).bind(...filter.args,(query.page-1)*25).all<MonitorEmployeeGroup>(),
    db.prepare(`SELECT COUNT(*) AS total,COUNT(DISTINCT employee_key) AS employees,COALESCE(SUM(delivery='sent'),0) AS delivered,COALESCE(SUM(outcome NOT IN ('answered','human_pending','human_replied','human_closed')),0) AS exceptions,COALESCE(SUM(review_state<>'reviewed'),0) AS pending FROM ${filter.countSource} WHERE ${filter.sql}`).bind(...filter.args).first<MonitorSnapshot['metrics']>(),
    db.prepare(`SELECT date(occurred_at,'+8 hours') AS date,COUNT(*) AS total,SUM(outcome NOT IN ('answered','human_pending','human_replied','human_closed')) AS exceptions FROM ${filter.countSource} WHERE ${filter.sql} GROUP BY date ORDER BY date DESC LIMIT 30`).bind(...filter.args).all<MonitorSnapshot['trend'][number]>(),
    db.prepare('SELECT MAX(received_at) AS lastReceivedAt FROM hr_bot_logs WHERE account_group_id=?').bind(scope.accountGroupId).first<{lastReceivedAt:string|null}>(),
    topicCounts(db,filter),
    serviceQuality(db,filter),
  ]);
  return {items:[],topics:topics.results,quality:quality??undefined,employeeGroups:rows.results,totalEmployees:metrics?.employees || 0,total:metrics?.total || 0,page:query.page,pageSize:25,
    metrics:metrics || {total:0,employees:0,delivered:0,exceptions:0,pending:0},trend:trend.results.reverse(),
    connection:{configured:isInternalBotConfigured('monitor', scope.accountGroupId),lastReceivedAt:last?.lastReceivedAt || null}};
}
export async function listMonitorEmployeeRecords(session: Session, query: MonitorQuery, db = env.DB): Promise<MonitorEmployeeRecords> {
  return (await openHrBotMonitor(session,db)).employee(query);
}
async function listEmployeeRecords(scope:TenantScope, query:MonitorQuery, db:D1Database): Promise<MonitorEmployeeRecords> {
  if(typeof query.employeeKey!=='string' || !query.employeeKey.trim() || query.employeeKey.length>128) throw expectedHttpError('invalid_request');
  const filter=where(scope.accountGroupId,query);
  const [rows,count]=await Promise.all([
    db.prepare(`SELECT ${COLUMNS} FROM ${identifiedLogs} WHERE ${filter.sql} ORDER BY occurred_at DESC,id DESC LIMIT 25 OFFSET ?`).bind(...filter.args,(query.page-1)*25).all<Row>(),
    db.prepare(`SELECT COUNT(*) AS total FROM ${filter.countSource} WHERE ${filter.sql}`).bind(...filter.args).first<{total:number}>(),
  ]);
  return {employeeKey:query.employeeKey,items:rows.results.map(record),total:count?.total||0,page:query.page,pageSize:25};
}
export async function getMonitorRecord(session: Session, id: string, db = env.DB): Promise<MonitorRecord> {
  return (await openHrBotMonitor(session,db)).detail(id);
}
async function readRecord(scope:TenantScope,id:string,db:D1Database): Promise<MonitorRecord> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM ${identifiedLogs} WHERE account_group_id=?1 AND id=?`).bind(scope.accountGroupId,id).first<Row>();
  if(!row) throw expectedHttpError('resource_not_found'); return record(row);
}
export async function exportMonitorRecords(session: Session, query: MonitorQuery, db = env.DB) {
  return (await openHrBotMonitor(session,db)).exportCsvRows(query);
}
async function exportRecords(scope:TenantScope,query:MonitorQuery,db:D1Database) {
  const filter = where(scope.accountGroupId,query);
  const rows = await db.prepare(`SELECT ${COLUMNS} FROM ${identifiedLogs} WHERE ${filter.sql} ORDER BY occurred_at DESC,id DESC LIMIT 5001`).bind(...filter.args).all<Row>();
  if(rows.results.length>5000) throw expectedHttpError('payload_too_large');
  return rows.results.map(record);
}
export async function reviewMonitorRecord(session: Session, input:ReviewInput, db = env.DB) {
  return (await openHrBotMonitor(session,db)).review(input);
}
async function saveReview(session:Session,scope:TenantScope,input:ReviewInput,db:D1Database):Promise<MonitorRecord> {
  if(!input || typeof input.id !== 'string' || !input.id || input.id.length>128 || !REVIEWS.includes(input.reviewState)
    || typeof input.reviewNote !== 'string' || input.reviewNote.length>2000 || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion<1) throw expectedHttpError('invalid_request');
  const existing = await readRecord(scope,input.id,db);
  if(existing.version!==input.expectedVersion) throw expectedHttpError('state_conflict');
  const now = new Date().toISOString();
  await runTenantTransaction(db,scope,[
    db.prepare(`UPDATE hr_bot_logs SET review_state=?,review_note=?,reviewed_by=?,reviewed_at=?,version=version+1 WHERE account_group_id=? AND id=? AND version=?`).bind(input.reviewState,input.reviewNote,scope.actorUsername,now,scope.accountGroupId,input.id,input.expectedVersion),
    db.prepare(`INSERT INTO hr_bot_review_events(account_group_id,id,log_id,review_state,review_note,actor_username,created_at) VALUES(?,?,?,?,?,?,?)`).bind(scope.accountGroupId,crypto.randomUUID(),input.id,input.reviewState,input.reviewNote,scope.actorUsername,now),
    ],{requiredChanges:[0,1]});
  return getMonitorRecord(session,input.id,db);
}
