import type { TenantScope } from './accountGroupTypes';
import type { ProjectActor } from './projectTenancy';
import { projectAccessPredicate, projectScope } from './projectTenancy';
import { deliverableReadQuery } from './projectDeliverables';
import { expectedHttpError } from '../lib/server/httpErrors';
import { tenantTransactionCheck } from './tenantTransactions';
import { hasOwnerPermissions } from '../app/auth/roles';

export type LensActor = ProjectActor & {userId?: string};
export async function lensScope(db: D1Database, actor: LensActor) {
  return projectScope(db, actor.username, actor.accountGroup, actor.role);
}

export function readableDeliverablePredicate(scope: TenantScope, id: string) {
  const query = deliverableReadQuery(scope);
  const prefix=`account-groups/${scope.accountGroupId}/`;
  return {sql:`EXISTS(SELECT 1 FROM (${query.sql} AND d.id=? AND substr(d.source_object_key,1,?)=?) visible)`,
    bindings:[...query.bindings,id,prefix.length,prefix]};
}

export function decisionPredicate(scope: TenantScope, id: string) {
  const read = readableDeliverablePredicate(scope,id);
  return {sql:`${read.sql} AND EXISTS(SELECT 1 FROM project_deliverables d JOIN project_hubs p
    ON p.account_group_id=d.account_group_id AND p.id=d.project_id
    WHERE d.account_group_id=? AND d.id=? AND p.lifecycle<>'archived' AND p.status NOT IN ('archived','completed') AND (?=1 OR EXISTS(
      SELECT 1 FROM project_members m WHERE m.account_group_id=d.account_group_id AND m.project_id=d.project_id
      AND lower(m.username)=lower(?) AND m.status='active' AND m.project_role IN ('pm','pmo')
      AND (?<>'admin' OR m.project_role='pm'))))`,
    bindings:[...read.bindings,scope.accountGroupId,id,hasOwnerPermissions(scope.effectiveRole)?1:0,scope.actorUsername,scope.effectiveRole]};
}

export function lensProjectPredicate(scope: TenantScope, projectId: string, management = false, write = false) {
  const access = projectAccessPredicate(scope,management);
  return {sql:`EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=? AND p.id=? AND p.deleted_at=''
    ${write ? "AND p.lifecycle<>'archived' AND p.status NOT IN ('archived','completed')" : ''} AND ${access.sql})`,
    bindings:[scope.accountGroupId,projectId,...access.bindings]};
}

export async function requirePredicate(db: D1Database, predicate: {sql: string; bindings: unknown[]}, action = false) {
  if (!await db.prepare(`SELECT 1 WHERE ${predicate.sql}`).bind(...predicate.bindings).first()) {
    throw expectedHttpError(action?'access_denied':'resource_not_found');
  }
}
export function predicateCheck(db: D1Database, predicate: {sql: string; bindings: unknown[]}) {
  return tenantTransactionCheck(db,predicate.sql,...predicate.bindings);
}
export function boundedString(value: unknown, max: number, optional = false) {
  if (typeof value !== 'string' || value.length>max || (!optional&&!value.trim()) || /[\u0000]/u.test(value)) throw expectedHttpError('invalid_request');
  return value.trim();
}
export async function lensDigest(value: unknown) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(n=>n.toString(16).padStart(2,'0')).join('');
}
