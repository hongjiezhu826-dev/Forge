import { hasCapability } from '../../app/auth/capabilities';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';
import type { TenantScope } from '../accountGroupTypes';
import { tenantTransactionCheck } from '../tenantTransactions';
import { syncRequisitionHandoffsOnHire } from './requisitionHandoffs';

export async function prepareHireReview(db:D1Database, scope:TenantScope, applicationId:string, at:string,
  input:{acknowledgeIncompleteBgCheck?:unknown;bgCheckOverrideReason?:unknown}) {
  const latest = `SELECT json_array(id,status) FROM recruitment_background_checks
    WHERE account_group_id=? AND application_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1`;
  const snapshot = await db.prepare(latest).bind(scope.accountGroupId,applicationId).first<string>('json_array(id,status)');
  const [checkId,status] = snapshot ? JSON.parse(snapshot) as [string,string] : ['',''];
  const checks = [tenantTransactionCheck(db,`(${latest}) IS ?`,scope.accountGroupId,applicationId,snapshot)];
  const statements:D1PreparedStatement[] = [];
  if (status === 'revoked') {
    const reason = typeof input.bgCheckOverrideReason === 'string' ? input.bgCheckOverrideReason.trim() : '';
    if (!reason) throw new DomainError({code:'BG_CHECK_REVOKED_BLOCKED',status:409,publicMessage:'最近一次背调已撤回。请由负责人或人力副总填写特批理由后办理入职。',reasonCode:'bg_check_revoked'});
    if (!hasCapability(scope.effectiveRole,'recruitment.hire.overrideRevokedBgCheck')) throw expectedHttpError('access_denied');
    if (reason.length>2000) throw expectedHttpError('invalid_request');
    statements.push(db.prepare('UPDATE recruitment_applications SET bg_check_override_reason=?,bg_check_override_by=? WHERE account_group_id=? AND id=?')
      .bind(reason,scope.actorUsername,scope.accountGroupId,applicationId),
      db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
        VALUES(?,?,?,'hire_override_revoked_bg_check','application',?,'{}',?,?,?)`).bind(scope.accountGroupId,crypto.randomUUID(),scope.actorUsername,applicationId,
        JSON.stringify({reason,checkId}),JSON.stringify({risk:'high'}),at));
  } else if (status !== 'submitted' && input.acknowledgeIncompleteBgCheck !== true) {
    throw new DomainError({code:'BG_CHECK_INCOMPLETE_CONFIRM_REQUIRED',status:409,publicMessage:'背调尚未完成。请确认已知悉当前状态，再办理入职。',reasonCode:'bg_check_incomplete'});
  }
  return {checks,statements,handoff:syncRequisitionHandoffsOnHire(db,scope.accountGroupId,applicationId)};
}
