import type {TenantScope} from '../accountGroupTypes';
import {DomainError,expectedHttpError} from '../../lib/server/httpErrors';
import {tenantMutationGuard} from '../tenantScope';

/** Apply before pagination and before generic personal/Owner fallbacks. */
export function performanceWorkItemGate(scope:TenantScope){
  void scope;
  return {sql:"a.source_type<>'performance'",bindings:[]};
}

/** Final read handoff: never silently trim an eligible page after a source changes.
 * Call only after every other await; consumers return synchronously after this check.
 */
export async function assertPerformanceWorkItemHandoff(db:D1Database,scope:TenantScope,ids:readonly string[]){
  const exact=[...new Set(ids)];
  if(!exact.length)return;
  const access=performanceWorkItemGate(scope),guard=tenantMutationGuard(scope);
  const rows=(await db.prepare(`SELECT a.id FROM forge_action_items a WHERE a.account_group_id=?
    AND a.id IN(SELECT value FROM json_each(?)) AND a.deleted_at='' AND (${access.sql}) AND (${guard.sql})`)
    .bind(scope.accountGroupId,JSON.stringify(exact),...access.bindings,...guard.bindings).all<{id:string}>()).results;
  const current=new Set(rows.map(row=>row.id));
  if(exact.some(id=>!current.has(id)))throw expectedHttpError('state_conflict');
}

/** Historical appraisal tasks cannot reopen a removed module through the shared inbox. */
export async function completePerformanceInboxAction(db:D1Database,scope:TenantScope,input:Record<string,unknown>,row:{id:string;title:string;assigned_to:string;due_at:string}):Promise<never>{
  void db;void scope;void input;void row;
  throw new DomainError({code:'MODULE_REMOVED',status:410,publicMessage:'该模块已移除。',reasonCode:'module_removed'});
}
