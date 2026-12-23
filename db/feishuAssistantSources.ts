import type { FeishuActorContext } from '../lib/feishu/contracts';
import type { AssistantContext, AssistantQuery, AssistantSource, AssistantSourceRef } from '../lib/feishu/assistantContracts';
import { revalidateFeishuActorScope } from './feishuActorScope';
import { knowledgeReadPredicate } from './knowledgeTenancy';
import { projectAccessPredicate } from './projectTenancy';

export function assistantActorConfig(actor: FeishuActorContext) {
  return { appId: actor.appId, tenantKey: actor.tenantKey, groupId: actor.scope.accountGroupId, appSecret: '', origin: '' };
}
export async function currentAssistantActor(db: D1Database, actor: FeishuActorContext) {
  const current = await revalidateFeishuActorScope(db, assistantActorConfig(actor), actor);
  if (!current) throw new Error('FEISHU_ASSISTANT_ACTOR_REVOKED');
  return current;
}
export function validateAssistantQuery(query: AssistantQuery) {
  if (!query || typeof query.text !== 'string' || !query.text.trim() || query.text.length > 2000
    || (query.projectId !== undefined && (typeof query.projectId !== 'string' || !query.projectId || query.projectId.length > 200))) {
    throw new Error('FEISHU_ASSISTANT_QUERY_INVALID');
  }
}
// A positive source allowlist prevents new sensitive domain task types entering the assistant.
const ordinary = `a.item_type='task' AND a.source_type IN ('manual','project','project-plan','review-meeting') AND a.deleted_at=''
  AND NOT EXISTS(SELECT 1 FROM performance_action_links l WHERE l.account_group_id=a.account_group_id AND l.action_item_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM project_deliverables d WHERE d.account_group_id=a.account_group_id AND d.task_id=a.id)`;
function predicate(actor: FeishuActorContext, kind: AssistantSource['kind']) {
  const scope = actor.scope, project = projectAccessPredicate(scope);
  if (kind === 'task') return { sql: `a.account_group_id=? AND lower(a.assigned_to)=lower(?) AND ${ordinary}
    AND (a.project_id='' OR EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=a.account_group_id AND p.id=a.project_id AND p.deleted_at='' AND ${project.sql}))`,
  bindings: [scope.accountGroupId, scope.actorUsername, ...project.bindings] };
  if (kind === 'project') return { sql: `p.account_group_id=? AND p.deleted_at='' AND ${project.sql}`, bindings: [scope.accountGroupId, ...project.bindings] };
  const knowledge = knowledgeReadPredicate(scope);
  return { sql: `${knowledge.sql} AND k.status='approved' AND k.kind IN ('background','method')
    AND (k.visibility<>'personal' OR lower(k.owner_username)=lower(?))`, bindings: [...knowledge.bindings, scope.actorUsername] };
}
const tables = { task: 'forge_action_items a', project: 'project_hubs p', knowledge: 'knowledge_items k' };
const aliases = { task: 'a', project: 'p', knowledge: 'k' };
const projections = { task: 'a.id,a.title,a.status,a.due_at,a.version,a.updated_at', project: 'p.id,p.name AS title,p.status,p.version,p.updated_at',
  knowledge: 'k.id,k.title,k.summary,k.reuse_rule,k.boundary,k.seed_version AS version,k.updated_at' };
type Row = { id: string; title: string; status?: string; due_at?: string; version: string | number; updated_at: string; summary?: string; reuse_rule?: string; boundary?: string };
function source(row: Row, kind: Exclude<AssistantSource['kind'],'task-count'>, observedAt: string): AssistantSource {
  const excerpt = kind === 'knowledge' ? [row.summary, row.reuse_rule, row.boundary].filter(Boolean).join('\n')
    : [row.title, `状态：${row.status}`, ...(row.due_at ? [`期限：${row.due_at}`] : [])].join('\n');
  return { id: `${kind}:${row.id}`, kind, title: row.title, excerpt, observedAt,
    version: JSON.stringify([String(row.version), row.updated_at]),
    path: kind === 'task' ? '/today' : kind === 'project' ? `/projects?id=${encodeURIComponent(row.id)}` : `/knowledge-hub?q=${encodeURIComponent(row.title)}` };
}
export async function assistantSourceGuard(db: D1Database, actor: FeishuActorContext, sources: AssistantSourceRef[]) {
  const clauses: string[] = [], bindings: (string | number)[] = [];
  const grouped: Partial<Record<AssistantSource['kind'], Array<{ id: string; version: string; updatedAt: string }>>> = {};
  for (const entry of sources) {
    if(entry.kind==='task-count'){
      let version:unknown;try{version=JSON.parse(entry.version);}catch{return {sql:'0',bindings:[]};}
      if(entry.id!=='task-count:mine'||!Array.isArray(version)||version.length!==2||!Number.isSafeInteger(version[0])||version[0]<0||version[1]!=='pending')return {sql:'0',bindings:[]};
      const p=predicate(actor,'task');
      clauses.push(`(SELECT count(*) FROM forge_action_items a WHERE ${p.sql} AND a.status IN ('pending','snoozed','rejected'))=?`);
      bindings.push(...p.bindings,version[0]);continue;
    }
    if (!Object.hasOwn(tables, entry.kind) || !entry.id.startsWith(`${entry.kind}:`)) return { sql: '0', bindings: [] };
    let version: unknown;
    try { version = JSON.parse(entry.version); } catch { return { sql: '0', bindings: [] }; }
    if (!Array.isArray(version) || version.length !== 2) return { sql: '0', bindings: [] };
    (grouped[entry.kind] ??= []).push({ id: entry.id.slice(entry.kind.length + 1), version: String(version[0]), updatedAt: String(version[1]) });
  }
  for (const kind of ['task', 'project', 'knowledge'] as const) {
    const group = grouped[kind];
    if (!group?.length) continue;
    const p = predicate(actor, kind), alias = aliases[kind];
    clauses.push(`NOT EXISTS(SELECT 1 FROM json_each(?) evidence WHERE NOT EXISTS(SELECT 1 FROM ${tables[kind]}
      WHERE ${p.sql} AND ${alias}.id=json_extract(evidence.value,'$.id')
        AND CAST(${alias}.${kind === 'knowledge' ? 'seed_version' : 'version'} AS TEXT)=json_extract(evidence.value,'$.version')
        AND ${alias}.updated_at=json_extract(evidence.value,'$.updatedAt')))`);
    bindings.push(JSON.stringify(group), ...p.bindings);
  }
  return { sql: clauses.length ? clauses.join(' AND ') : '1', bindings };
}
export async function revalidateAssistantSources(db: D1Database, actor: FeishuActorContext, sources: AssistantSourceRef[]): Promise<boolean> {
  try {
    await currentAssistantActor(db, actor);
    const guard = await assistantSourceGuard(db, actor, sources);
    return Boolean(await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first());
  } catch { return false; }
}
export async function collectAssistantSources(db: D1Database, actor: FeishuActorContext, query: AssistantQuery): Promise<AssistantContext> {
  validateAssistantQuery(query);
  actor = await currentAssistantActor(db, actor);
  const statistics=/(多少|几[个项条]|数量|总数|统计|计数|占比|平均|how many|\bcount\b|\btotal\b|\baverage\b)/iu.test(query.text);
  if(statistics){
    const normalized=query.text.replace(/[\s，。？！?!.]/gu,'');
    const ownTasks=!query.projectId&&/^(?:请)?(?:帮我)?(?:统计|查询|看看|告诉我)?(?:我|我的|本人|本人的)?(?:当前|现在)?(?:有)?(?:多少|几条|几个)?(?:待办|任务|行动事项)(?:(?:的)?(?:数量|总数)|(?:有)?(?:多少|几条|几个))?$/u.test(normalized);
    if(!ownTasks)return {sources:[],omittedCount:0,answerKind:'unsupported-statistics'};
    const p=predicate(actor,'task');
    const count=await db.prepare(`SELECT count(*) AS n FROM forge_action_items a WHERE ${p.sql} AND a.status IN ('pending','snoozed','rejected')`).bind(...p.bindings).first<number>('n')??0;
    return {answerKind:'task-count',omittedCount:0,sources:[{id:'task-count:mine',kind:'task-count',title:'本人待处理待办总数',excerpt:`${count}`,path:'/today',version:JSON.stringify([count,'pending']),observedAt:new Date().toISOString()}]};
  }
  // Sensitive HR queries require their dedicated protected website workflows.
  if (/(薪酬|工资|薪资|绩效|测评|简历|候选人|招聘|录用|offer)/iu.test(query.text)) return { sources: [], omittedCount: 0 };
  const sources: AssistantSource[] = [];
  let omittedCount = 0, size = 0;
  const observedAt = new Date().toISOString();
  const knowledgeQuery = /(知识|制度|方法|背景|流程|指南)/u.test(query.text);
  const projectQuery = Boolean(query.projectId) || /(项目|进度)/u.test(query.text);
  const taskQuery = /(待办|任务|行动|事项)/u.test(query.text) || (!knowledgeQuery && !projectQuery);
  for (const [kind, limit] of [['task', 20], ['project', 5], ['knowledge', 8]] as const) {
    if ((kind === 'knowledge' && !knowledgeQuery) || (kind === 'project' && !projectQuery) || (kind === 'task' && !taskQuery && !projectQuery)) continue;
    const p = predicate(actor, kind), alias = aliases[kind];
    const filter = query.projectId && kind !== 'knowledge' ? ` AND ${kind === 'task' ? 'a.project_id' : 'p.id'}=?` : '';
    const pending = kind === 'task' ? " AND a.status IN ('pending','snoozed','rejected')" : '';
    const sql = `${p.sql}${filter}${pending}`;
    const args = [...p.bindings, ...(filter ? [query.projectId!] : [])];
    const count = await db.prepare(`SELECT count(*) AS n FROM ${tables[kind]} WHERE ${sql}`).bind(...args).first<number>('n') ?? 0;
    const rows = await db.prepare(`SELECT ${projections[kind]} FROM ${tables[kind]} WHERE ${sql} ORDER BY ${alias}.updated_at DESC,${alias}.id LIMIT ?`).bind(...args, limit).all<Row>();
    omittedCount += Math.max(0, count - rows.results.length);
    for (const row of rows.results) {
      const item = source(row, kind, observedAt);
      if (size + item.excerpt.length > 60000) { omittedCount++; continue; }
      size += item.excerpt.length;
      sources.push(item);
    }
  }
  if (!await revalidateAssistantSources(db, actor, sources)) throw new Error('FEISHU_ASSISTANT_SOURCES_CHANGED');
  return { sources, omittedCount };
}
