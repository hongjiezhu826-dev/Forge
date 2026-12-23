import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError,expectedHttpError } from "../lib/server/httpErrors";
import type { TenantScope } from "./accountGroupTypes";
import { tenantMutationGuard } from "./tenantScope";

const tenantSystemJobs = ['feishu-directory-sync','recruitment-maintenance','hr-bot-monitor','role-standards-backfill','talent-development-backfill'] as const;
/** Internal SQL predicates only. A failed check aborts the entire D1 batch. */
export function tenantTransactionCheck(database: D1Database, predicate: string, ...bindings: unknown[]) {
  return database.prepare(`SELECT json(CASE WHEN (${predicate}) THEN 'true' ELSE 'TENANT_WRITE_CONFLICT' END) AS checked`).bind(...bindings);
}

export function tenantRequireChanges(database: D1Database, expected = 1) {
  return tenantTransactionCheck(database, "changes()=?", expected);
}

/** Callers write explicit tenant predicates; this function does not rewrite or infer SQL. */
export async function runTenantTransaction(
  database: D1Database,
  scope: TenantScope | { accountGroupId: string; systemJob: typeof tenantSystemJobs[number] },
  statements: D1PreparedStatement[],
  options: { requiredChanges?: readonly number[]; checks?: readonly D1PreparedStatement[] } = {},
) {
  let guard;
  if ('actorUserId' in scope) {
    await revalidateTenantScope(database, scope);
    guard = tenantMutationGuard(scope);
  } else {
    if (!tenantSystemJobs.includes(scope.systemJob)) {
      throw expectedHttpError('access_denied');
    }
    guard = { sql: `EXISTS(SELECT 1 FROM account_groups g WHERE g.id=? AND g.status='active'
          AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id))`,
      bindings: [scope.accountGroupId] };
  }
  const required = new Set(options.requiredChanges ?? []);
  if ([...required].some((index) => !Number.isInteger(index) || index < 0 || index >= statements.length)) {
    throw new TypeError("Invalid required transaction statement index");
  }
  const batch = [tenantTransactionCheck(database, guard.sql, ...guard.bindings), ...(options.checks ?? [])];
  const resultIndexes: number[] = [];
  for (const [index, statement] of statements.entries()) {
    resultIndexes.push(batch.length);
    batch.push(statement);
    if (required.has(index)) batch.push(tenantRequireChanges(database));
  }
  try {
    const results = await database.batch(batch);
    return resultIndexes.map((index) => results[index]);
  } catch (cause) {
    if ('systemJob' in scope && cause instanceof Error && /malformed JSON/i.test(cause.message)
      && !await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) {
      throw expectedHttpError("access_denied");
    }
    if(cause instanceof Error && /PROJECT_ARCHIVED_READ_ONLY/.test(cause.message))throw new DomainError({code:'PROJECT_ARCHIVED_READ_ONLY',status:403,publicMessage:'项目已归档，请重新激活后再修改。',reasonCode:'project_archived_read_only'});
    if(cause instanceof Error && /PROJECT_AI_STILL_RUNNING/.test(cause.message))throw new DomainError({code:'PROJECT_AI_STILL_RUNNING',status:409,publicMessage:'项目仍有 AI 任务运行，请完成或取消后再归档。',reasonCode:'project_ai_still_running'});
    if (cause instanceof Error && /malformed JSON/i.test(cause.message)) throw expectedHttpError("state_conflict");
    throw cause;
  }
}
