import { env } from "cloudflare:workers";
import { hasOwnerPermissions } from "../app/auth/roles";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { knowledgeReadPredicate, knowledgeScope, type KnowledgeActor } from "./knowledgeTenancy";
import { projectScope } from "./projectTenancy";
import { tenantMutationGuard } from "./tenantScope";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";

type CommentRow = {
  id: string;
  knowledge_id: string;
  username: string;
  display_name: string;
  content: string;
  status: string;
  created_at: string;
  updated_at: string;
};

export type KnowledgeComment = {
  id: string;
  knowledgeId: string;
  username: string;
  displayName: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};


const database = () => (env as { DB?: D1Database }).DB ?? null;
function fromRow(row: CommentRow): KnowledgeComment {
  return {
    id: row.id,
    knowledgeId: row.knowledge_id,
    username: row.username,
    displayName: row.display_name,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}


function caseAccess(scope: TenantScope) {
  const read = knowledgeReadPredicate(scope, hasOwnerPermissions(scope.effectiveRole));
  return { sql: `${read.sql} AND k.kind='case' AND k.visibility<>'personal'`, bindings: read.bindings };
}

export async function listKnowledgeComments(knowledgeId: string, actor?: KnowledgeActor) {
  const db = database();
  if (!db) return [] as KnowledgeComment[];
  const scope = await knowledgeScope(db, actor);
  const access = caseAccess(scope);
  const guard = tenantMutationGuard(scope);
  const result = await db.prepare(`SELECT c.* FROM knowledge_comments c JOIN knowledge_items k ON k.account_group_id=c.account_group_id AND k.id=c.knowledge_id
    WHERE c.knowledge_id=? AND c.status='active' AND ${access.sql} AND ${guard.sql} ORDER BY c.created_at LIMIT 300`)
    .bind(knowledgeId, ...access.bindings, ...guard.bindings).all<CommentRow>();
  return (result.results ?? []).map(fromRow);
}

export async function createKnowledgeComment(input: { knowledgeId: string; username: string; displayName: string; content: string; accountGroup?: AccountGroupContext }) {
  const db = database();
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, input.username, input.accountGroup);
  const content = input.content.trim();
  if (!content || content.length > 1000) throw expectedHttpError("invalid_request");
  const access = caseAccess(scope);
  const predicate = `EXISTS(SELECT 1 FROM knowledge_items k WHERE k.id=? AND ${access.sql})`;
  if (!await db.prepare(`SELECT 1 WHERE ${predicate}`).bind(input.knowledgeId, ...access.bindings).first()) throw expectedHttpError("resource_not_found");
  const name = await db.prepare("SELECT display_name FROM forge_users WHERE id=?").bind(scope.actorUserId).first<{ display_name: string }>();
  const now = new Date().toISOString();
  const comment: KnowledgeComment = { id: crypto.randomUUID(), knowledgeId: input.knowledgeId, username: scope.actorUsername,
    displayName: name?.display_name || scope.actorUsername, content, createdAt: now, updatedAt: now };
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO knowledge_comments(account_group_id,id,knowledge_id,username,display_name,content,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,'active',?,?)`).bind(scope.accountGroupId, comment.id, comment.knowledgeId, comment.username, comment.displayName, content, now, now)],
  { requiredChanges: [0], checks: [tenantTransactionCheck(db, predicate, input.knowledgeId, ...access.bindings)] });
  return comment;
}

export async function deleteKnowledgeComment(input: { id: string; knowledgeId?: string; username: string; isOwner: boolean; accountGroup?: AccountGroupContext }) {
  const db = database();
  if (!db) return false;
  const scope = await projectScope(db, input.username, input.accountGroup);
  const access = caseAccess(scope);
  const [result] = await runTenantTransaction(db, scope, [db.prepare(`UPDATE knowledge_comments AS c SET status='hidden',updated_at=?
    WHERE c.account_group_id=? AND c.id=? AND c.knowledge_id=? AND c.status='active'
      AND (lower(c.username)=lower(?) OR ?=1)
      AND EXISTS(SELECT 1 FROM knowledge_items k WHERE k.account_group_id=c.account_group_id AND k.id=c.knowledge_id AND ${access.sql})`)
    .bind(new Date().toISOString(), scope.accountGroupId, input.id, input.knowledgeId || "", scope.actorUsername, hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, ...access.bindings)]);
  return Number(result.meta.changes ?? 0) > 0;
}
