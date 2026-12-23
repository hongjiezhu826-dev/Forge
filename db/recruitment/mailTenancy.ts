import { requireTenantScope, revalidateTenantScope } from "../../app/auth/accountGroupContext";
import type { TenantScope } from "../accountGroupTypes";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { hasRecruitmentWorkbenchAccess, recruitmentWorkbenchAccessGuard } from "./policy";
import { canonicalUserRole } from "../../app/auth/roles";

export async function mailAccess(db: D1Database, username: string, context?: TenantScope | null) {
  const scope = await revalidateTenantScope(db,requireTenantScope({accountGroup:context}));
  if (scope.actorUsername.toLowerCase() !== username.toLowerCase()
    || !hasRecruitmentWorkbenchAccess(scope.effectiveRole)) throw expectedHttpError("access_denied");
  return scope;
}

export async function mailConnectionId(db: D1Database, scope: TenantScope) {
  const row = await db.prepare("SELECT id FROM recruitment_mail_connections WHERE account_group_id=? AND lower(owner_username)=lower(?)")
    .bind(scope.accountGroupId, scope.actorUsername).first<{ id: string }>();
  return row?.id ?? null;
}

export function canReviewCompanyMail(scope: TenantScope) {
  return canonicalUserRole(scope.effectiveRole) === "owner";
}

/** Inbox processing is tenant-scoped. Personal mailbox settings use mailConnectionId. */
export function reviewableInboxRow<T>(db: D1Database, scope: TenantScope, inboxId: string, sourceOnly = false) {
  return db.prepare(`SELECT i.*,c.owner_username AS mailbox_owner_username,lower(c.owner_username)=lower(?3) AS source_owned
    FROM recruitment_mail_inbox i JOIN recruitment_mail_connections c ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
    WHERE i.account_group_id=?1 AND i.id=?2 AND (lower(c.owner_username)=lower(?3) OR ?4=1)`)
    .bind(scope.accountGroupId,inboxId,scope.actorUsername,Number(!sourceOnly && canReviewCompanyMail(scope)))
    .first<T & {mailbox_owner_username:string;source_owned:number}>();
}

export function mailInboxReadPredicate(scope: TenantScope) {
  const overview = canReviewCompanyMail(scope) || scope.effectiveRole === 'hrvp';
  return { overview, sql: 'i.account_group_id=? AND (?=1 OR lower(c.owner_username)=lower(?))',
    bindings: [scope.accountGroupId, overview ? 1 : 0, scope.actorUsername] };
}

export function mailConnectionCheck(db: D1Database, scope: TenantScope, row: {
  id: string; owner_username: string; provider: string; app_id: string; app_secret_cipher: string; folder_id: string; mailbox_id: string; status: string; execution_scope: string;
}) {
  const access = recruitmentWorkbenchAccessGuard(scope);
  return tenantTransactionCheck(db, `(${access.sql}) AND EXISTS(SELECT 1 FROM recruitment_mail_connections WHERE account_group_id=? AND id=?
    AND lower(owner_username)=lower(?) AND provider=? AND app_id=? AND app_secret_cipher=? AND folder_id=? AND mailbox_id=? AND status=? AND execution_scope=?)`,
    ...access.bindings, scope.accountGroupId, row.id, scope.actorUsername, row.provider, row.app_id, row.app_secret_cipher, row.folder_id, row.mailbox_id, row.status, row.execution_scope);
}

function capturedMailScope(serialized: string) {
  try { return requireTenantScope({accountGroup: JSON.parse(serialized)}); }
  catch { throw expectedHttpError("access_denied"); }
}

type MailAuthorizationRow = {id:string; account_group_id:string; owner_username:string; execution_scope:string};

export async function validateInteractiveMailAuthorization(db:D1Database, scope:TenantScope, row:MailAuthorizationRow) {
  const captured = capturedMailScope(row.execution_scope);
  if (row.account_group_id !== scope.accountGroupId || row.owner_username.toLowerCase() !== scope.actorUsername.toLowerCase()
    || captured.accountGroupId !== scope.accountGroupId || captured.actorUserId !== scope.actorUserId) throw expectedHttpError("access_denied");
  const current = JSON.stringify(scope);
  if (row.execution_scope !== current) {
    const access = recruitmentWorkbenchAccessGuard(scope);
    await runTenantTransaction(db,scope,[db.prepare(`UPDATE recruitment_mail_connections SET execution_scope=?
      WHERE account_group_id=? AND id=? AND lower(owner_username)=lower(?) AND execution_scope IN (?,?)`)
      .bind(current,scope.accountGroupId,row.id,scope.actorUsername,row.execution_scope,current)],
      {requiredChanges:[0],checks:[tenantTransactionCheck(db,access.sql,...access.bindings)]});
    row.execution_scope = current;
  }
}

export async function validateBackgroundMailAuthorization(db:D1Database, row:MailAuthorizationRow & {owner_user_id:string|null}) {
  const captured = capturedMailScope(row.execution_scope);
  if (captured.accountGroupId !== row.account_group_id || typeof captured.actorUsername !== "string" || captured.actorUsername.toLowerCase() !== row.owner_username.toLowerCase()
    || (row.owner_user_id !== null && captured.actorUserId !== row.owner_user_id))
    throw expectedHttpError("access_denied");
  try {
    return await mailAccess(db,captured.actorUsername,captured);
  } catch (error) {
    if (error instanceof DomainError && (error.status === 401 || error.status === 403)) {
      throw new DomainError({code:"MAIL_CONNECTION_REAUTH_REQUIRED",status:409,
        publicMessage:"招聘邮箱授权已失效，请在设置中重新连接飞书邮箱",reasonCode:"mail_connection_reauth_required"});
    }
    throw error;
  }
}

export function mailInboxCheck(db: D1Database, scope: TenantScope, row: {
  id: string; connection_id: string; updated_at: string; status: string; object_key: string; linked_job_ids: string; talent_record_id: string;
}, sourceOnly = false) {
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM recruitment_mail_inbox i JOIN recruitment_mail_connections c
    ON c.account_group_id=i.account_group_id AND c.id=i.connection_id
    WHERE i.account_group_id=? AND i.id=? AND i.connection_id=? AND i.updated_at=? AND i.status=? AND i.object_key=?
      AND i.linked_job_ids=? AND i.talent_record_id=? AND (lower(c.owner_username)=lower(?) OR ?=1))`,
    scope.accountGroupId, row.id, row.connection_id, row.updated_at, row.status, row.object_key, row.linked_job_ids, row.talent_record_id, scope.actorUsername, Number(!sourceOnly && canReviewCompanyMail(scope)));
}

export function mailJobCheck(db: D1Database, scope: TenantScope, ids: string[]) {
  return tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM json_each(?1) j WHERE
    NOT EXISTS(SELECT 1 FROM recruitment_library_records l WHERE l.account_group_id=?2 AND l.id=j.value AND l.kind='job' AND l.status<>'archived')
    AND NOT EXISTS(SELECT 1 FROM recruitment_openings o JOIN recruitment_requisitions r ON r.account_group_id=o.account_group_id AND r.id=o.requisition_id
      WHERE o.account_group_id=?2 AND o.id=j.value AND o.status NOT IN ('archived','closed') AND r.deleted_at='')
    AND NOT EXISTS(SELECT 1 FROM recruitment_positions p WHERE p.account_group_id=?2 AND p.id=j.value AND p.deleted_at='' AND p.status IN ('active','paused')
        AND ?3=1))`, JSON.stringify(ids), scope.accountGroupId, 1);
}

/** Prepared statements already have explicit tenant predicates; no SQL is rewritten here. */
export async function commitMailChange(db: D1Database, scope: TenantScope, action: string, id: string,
  statements: D1PreparedStatement[], checks: D1PreparedStatement[] = [], requiredChanges = statements.map((_, index) => index)) {
  const audit = db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
    VALUES(?,?,?,?,'mail',?,'{}','{}','{}',?)`).bind(scope.accountGroupId, crypto.randomUUID(), scope.actorUsername, action, id, new Date().toISOString());
  const access = recruitmentWorkbenchAccessGuard(scope);
  return runTenantTransaction(db, scope, [...statements, audit], { checks: [tenantTransactionCheck(db, access.sql, ...access.bindings), ...checks], requiredChanges: [...requiredChanges, statements.length] });
}
