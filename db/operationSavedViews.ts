import { env } from "cloudflare:workers";
import { hasOwnerPermissions, type UserRole } from "../app/auth/roles";
import type { AccountGroupContext } from "./accountGroupTypes";
import { projectScope } from "./projectTenancy";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { operationAccessDenied } from "./operationErrors";

const clip = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
export async function createSavedView(username: string, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, accountGroup);
  if (scope.effectiveRole === "visitor") throw operationAccessDenied();
  const query = JSON.stringify(input.query ?? {});
  if (query.length > 350_000) throw expectedHttpError("payload_too_large");
  const now = new Date().toISOString();
  const view = { id: crypto.randomUUID(), username: scope.actorUsername, name: clip(input.name, 120) || "未命名视图",
    scope: clip(input.scope, 50) || "inbox", query: input.query ?? {}, shared: input.shared === true ? 1 : 0, createdAt: now, updatedAt: now };
  await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_saved_views(account_group_id,id,username,name,scope,query,shared,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId, view.id, view.username, view.name, view.scope, query, view.shared, now, now)], { requiredChanges: [0] });
  return view;
}

export async function deleteSavedView(username: string, role: UserRole, idValue: unknown, accountGroup?: AccountGroupContext) {
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw unexpectedDomainError();
  const scope = await projectScope(db, username, accountGroup, role);
  if (role === "visitor") throw operationAccessDenied();
  const id = clip(idValue, 80), privileged = hasOwnerPermissions(role) ? 1 : 0;
  const predicate = "account_group_id=? AND id=? AND (?=1 OR lower(username)=lower(?))";
  const bindings = [scope.accountGroupId, id, privileged, scope.actorUsername];
  if (!await db.prepare(`SELECT 1 FROM forge_saved_views WHERE ${predicate}`).bind(...bindings).first()) throw operationAccessDenied();
  await runTenantTransaction(db, scope, [db.prepare(`DELETE FROM forge_saved_views WHERE ${predicate}`).bind(...bindings)],
    { checks: [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_saved_views WHERE ${predicate})`, ...bindings)], requiredChanges: [0] });
  return true;
}
