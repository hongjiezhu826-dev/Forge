import {getRuntimeEnv} from '../app/runtimeEnv';
import type {FeishuConfig} from '../lib/server/feishuClient';
import {DomainError} from '../lib/server/httpErrors';

export function supplyBotAppId(){
  const appId = getRuntimeEnv('HR_BOT_SUPPLIES_APP_ID')?.trim() ||
    getRuntimeEnv('HR_BOT_PROBATION_APP_ID')?.trim();
  if (!appId || !/^cli_[A-Za-z0-9_-]{1,120}$/.test(appId)) throw new DomainError({
    code: 'HR_SUPPLIES_UNCONFIGURED', status: 503, publicMessage: '机器人领用服务尚未启用。',
    reasonCode: 'hr_supplies_unconfigured',
  });
  return appId;
}

export const supplyBotPrincipalPrefix=(appId = supplyBotAppId())=>`hr-bot:${appId}:`;

// Check the complete tenant roster: even a retired namesake makes a name-only match ambiguous.
export const uniqueSupplyBotEmployeeName=`NOT EXISTS(SELECT 1 FROM employee_records other
 WHERE other.account_group_id=e.account_group_id AND other.name=e.name AND other.id<>e.id)`;
export const supplyBotEmployeeEligibility=`e.status='active' AND e.deleted_at='' AND e.employment_status IN ('active','probation')`;
export const supplyBotClaimant=`${supplyBotEmployeeEligibility} AND ${uniqueSupplyBotEmployeeName}`;
export const uniqueFormalSupplyEmployeeNumber=`e.employment_status='active' AND e.employee_no<>'' AND e.employee_no=?
 AND (SELECT count(*) FROM employee_records numbered WHERE numbered.account_group_id=e.account_group_id
      AND numbered.status='active' AND numbered.deleted_at='' AND numbered.employee_no=e.employee_no)=1`;

/** A reviewed roster link distinguishes namesakes using the current sender and source identity. */
export function supplyBotEmployeeMatch(principalId: string, config: FeishuConfig | null, sourceEmployeeNo?: string, directoryPurchase=false) {
  const appId = supplyBotAppId();
  const prefix = supplyBotPrincipalPrefix(appId);
  const bindings: (string | number)[] = [];
  if (!principalId.startsWith(prefix)) return {sql: supplyBotClaimant, bindings};
  const openId = principalId.slice(prefix.length);
  if (!/^ou_[A-Za-z0-9_-]+$/.test(openId)) return {sql: supplyBotClaimant, bindings};
  if (!config) {
    // Offline lookups cannot verify a roster link's application/tenant scope.
    bindings.push(appId, openId);
    if (sourceEmployeeNo !== undefined) bindings.push(sourceEmployeeNo);
    return {sql: `${supplyBotClaimant} AND NOT EXISTS(
      SELECT 1 FROM probation_roster_links l
      JOIN probation_roster_candidates s ON s.account_group_id=l.account_group_id AND s.source_id=l.source_id
      WHERE l.account_group_id=e.account_group_id AND s.hr_app=?
        AND (l.employee_id=e.id OR s.hr_open_id=? ${sourceEmployeeNo !== undefined ? 'OR s.employee_no=?' : ''})
    )`, bindings};
  }
  const now = Date.now();
  bindings.push(config.groupId, config.appId, appId, config.tenantKey, openId);
  if (sourceEmployeeNo !== undefined) bindings.push(sourceEmployeeNo);
  bindings.push(openId);
  if (sourceEmployeeNo !== undefined) bindings.push(sourceEmployeeNo);
  const noConflictingOwner = `NOT EXISTS(
    SELECT 1 FROM probation_roster_links known_link
    JOIN probation_roster_candidates known_source
      ON known_source.account_group_id=known_link.account_group_id AND known_source.source_id=known_link.source_id
    WHERE known_link.account_group_id=?
      AND known_source.web_app=? AND known_source.hr_app=? AND known_source.tenant_key=?
      AND ((known_link.employee_id<>e.id AND (known_source.hr_open_id=? ${sourceEmployeeNo !== undefined ? 'OR known_source.employee_no=?' : ''}))
        OR (known_link.employee_id=e.id AND ((known_source.hr_open_id<>'' AND known_source.hr_open_id<>?) ${sourceEmployeeNo !== undefined ? 'OR known_source.employee_no<>?' : ''} OR known_source.conflict<>0)))
  )`;
  bindings.push(config.groupId, config.appId, appId, config.tenantKey, openId, now - 36 * 60 * 60 * 1000, now + 60000);
  if (sourceEmployeeNo !== undefined) bindings.push(sourceEmployeeNo);
  const linked = `EXISTS(
    SELECT 1 FROM probation_roster_links l
    JOIN probation_roster_candidates s ON s.account_group_id=l.account_group_id AND s.source_id=l.source_id
    WHERE l.account_group_id=e.account_group_id AND l.employee_id=e.id AND e.employment_status='probation'
      AND s.account_group_id=? AND s.web_app=? AND s.hr_app=? AND s.tenant_key=? AND s.hr_open_id=?
      AND s.conflict=0 AND s.observed_at>=? AND s.observed_at<=?
      AND s.employee_no=e.employee_no AND s.name=e.name
      AND s.center_label=e.center_name AND s.department_label=e.department_name
      AND s.union_id GLOB 'on_*' AND s.web_open_id GLOB 'ou_*'
      ${sourceEmployeeNo !== undefined ? 'AND s.employee_no=?' : ''}
      AND NOT EXISTS(
        SELECT 1 FROM probation_roster_candidates competing
        WHERE competing.account_group_id=s.account_group_id AND competing.hr_app=s.hr_app
          AND competing.tenant_key=s.tenant_key AND competing.source_id<>s.source_id
          AND (competing.hr_open_id=s.hr_open_id OR competing.web_open_id=s.web_open_id
            OR competing.union_id=s.union_id OR competing.employee_no=s.employee_no)
      )
  )`;
  let identity = `${uniqueSupplyBotEmployeeName} OR ${linked}`;
  if (directoryPurchase && sourceEmployeeNo) {
    identity += ` OR (${uniqueFormalSupplyEmployeeNumber})`;
    bindings.push(sourceEmployeeNo);
  }
  return {sql: `${supplyBotEmployeeEligibility} AND ${noConflictingOwner} AND (${identity})`, bindings};
}
