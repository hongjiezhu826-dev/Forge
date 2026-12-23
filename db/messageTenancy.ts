import { hasOwnerPermissions } from "../app/auth/roles";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";
import { findTenantContact, tenantContactCheck, type TenantContact } from "./tenantDirectory";
import { tenantTransactionCheck } from "./tenantTransactions";
import { storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck } from "./fileCompensations";

export async function messageScope(database: D1Database, username: string, accountGroup?: AccountGroupContext) {
  const scope = await revalidateTenantScope(database, requireTenantScope({ accountGroup }));
  if (scope.actorUsername.toLowerCase() !== username.toLowerCase()) throw expectedHttpError("access_denied");
  return scope;
}

export async function messageRecipient(database: D1Database, scope: TenantScope, username: string, messageType = "text") {
  const contact = await findTenantContact(database, scope, username);
  if (!contact) throw expectedHttpError("resource_not_found");
  if (contact.username.toLowerCase() === scope.actorUsername.toLowerCase()) throw expectedHttpError("invalid_request");
  if (scope.effectiveRole === "visitor" && (!hasOwnerPermissions(contact.role) || messageType === "recruitment_card")) throw expectedHttpError("access_denied");
  return { contact, check: tenantContactCheck(database, scope, contact) };
}

export async function prepareProjectMessageCard(database: D1Database, scope: TenantScope, recipient: TenantContact, projectId: string) {
  if (scope.effectiveRole === "visitor" || recipient.role === "visitor") throw expectedHttpError("access_denied");
  const query = `SELECT project.name,COALESCE(receiver.project_role,'viewer') AS project_role,COALESCE(receiver.status,'active') AS status
    FROM project_hubs project
    LEFT JOIN project_members receiver ON receiver.account_group_id=project.account_group_id AND receiver.project_id=project.id AND lower(receiver.username)=lower(?)
    WHERE project.account_group_id=? AND project.id=? AND project.deleted_at=''
      AND (?=1 OR receiver.status IN ('active','invited'))
      AND (?=1 OR EXISTS(SELECT 1 FROM project_members sender WHERE sender.account_group_id=project.account_group_id
        AND sender.project_id=project.id AND lower(sender.username)=lower(?) AND sender.status='active'
        AND (COALESCE(receiver.status,'active')<>'invited' OR (sender.project_role IN ('sponsor','pm','pmo') AND (?<>'admin' OR sender.project_role='pm')))))`;
  const bindings = [recipient.username, scope.accountGroupId, projectId, hasOwnerPermissions(recipient.role) ? 1 : 0,
    hasOwnerPermissions(scope.effectiveRole) ? 1 : 0, scope.actorUsername, scope.effectiveRole];
  const row = await database.prepare(query).bind(...bindings).first<{ name: string; project_role: string; status: string }>();
  if (!row) {
    const exists = await database.prepare("SELECT id FROM project_hubs WHERE account_group_id=? AND id=? AND deleted_at=''")
      .bind(scope.accountGroupId, projectId).first();
    throw expectedHttpError(exists ? "access_denied" : "resource_not_found");
  }
  return { metadata: { projectName: row.name, projectRole: row.project_role, invitationStatus: row.status },
    checks: [tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM (${query}) current WHERE current.name=? AND current.project_role=? AND current.status=?)`,
      ...bindings, row.name, row.project_role, row.status)] };
}

export async function messageReferenceChecks(database: D1Database, scope: TenantScope, input: {
  messageType: string; referenceId: string; metadata: Record<string, string>;
}) {
  if (!input.referenceId) {
    if (input.messageType !== "text") throw expectedHttpError("invalid_request");
    return [];
  }
  if (input.messageType === "file") {
    const file = await database.prepare(`SELECT object_key FROM message_attachments
      WHERE account_group_id=? AND id=? AND lower(uploaded_by)=lower(?)`)
      .bind(scope.accountGroupId, input.referenceId, scope.actorUsername).first<{ object_key: string }>();
    if (!file || !storedObjectBelongsToGroup(scope.accountGroupId, file.object_key)
      || !(file.object_key.startsWith(`account-groups/${scope.accountGroupId}/messages/`)
        || (scope.accountGroupId === "ag_example" && file.object_key.startsWith("messages/")))) throw expectedHttpError("resource_not_found");
    return [tenantTransactionCheck(database,
      "EXISTS(SELECT 1 FROM message_attachments WHERE account_group_id=? AND id=? AND object_key=? AND lower(uploaded_by)=lower(?))",
      scope.accountGroupId, input.referenceId, file.object_key, scope.actorUsername), tenantObjectKeyReferenceCheck(database, scope, file.object_key)];
  }
  const table = input.messageType === "project_card" ? "project_hubs"
    : input.messageType === "recruitment_card" ? (input.metadata.referenceKind === "candidate" ? "recruitment_candidates" : input.metadata.referenceKind === "job" ? "recruitment_openings" : null)
      : input.metadata.kind === "work-item" ? "forge_action_items" : input.metadata.kind === "approval" ? "forge_approvals" : null;
  if (!table) throw expectedHttpError("invalid_request");
  // Closed table mapping: never accept table names or enterprise IDs from a message payload.
  const predicate = `EXISTS(SELECT 1 FROM ${table} WHERE account_group_id=? AND id=?)`;
  const found = await database.prepare(`SELECT ${predicate} AS present`).bind(scope.accountGroupId, input.referenceId).first<{ present: number }>();
  if (!found?.present) throw expectedHttpError("resource_not_found");
  return [tenantTransactionCheck(database, predicate, scope.accountGroupId, input.referenceId)];
}
