import { directoryGeneration, freshDirectoryGeneration } from '../core/feishuDirectorySql';
import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import type { FeishuConfig, FeishuPersonId } from '../../lib/server/feishuClient';
import { feishuPersonIdPatterns } from '../../lib/server/feishuClient';
import { expectedHttpError } from '../../lib/server/httpErrors';
import type { TenantScope } from '../accountGroupTypes';
import { tenantTransactionCheck } from '../tenantTransactions';
import { canExecuteApplication, resolveRecruitmentScope } from './policy';

export const interviewDirectoryPrefix = 'feishu:';
const directoryId = /^[a-f0-9]{64}$/;

export type InterviewDirectoryChoice = { id: string; displayName: string };
type DirectoryPerson = {
  id: string;
  name: string;
  union_id: string;
  tenant_user_id: string;
  hr_app: string;
  web_app: string;
  tenant_key: string;
  hr_open_id: string;
};

const fresh = `${freshDirectoryGeneration}
  AND s.staff_observed_at=s.observed_at`;
const directoryFrom = `FROM probation_org_people p
  JOIN probation_org_state s ON ${directoryGeneration}
  JOIN account_groups g ON g.id=p.account_group_id AND g.status='active'
  WHERE p.account_group_id=? AND ${fresh} AND p.staff_status NOT IN ('blocked','review')
    AND p.name<>'' AND p.union_id<>'' AND NOT EXISTS(
      SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=p.account_group_id
    )`;

function alias(value: string) {
  return value.startsWith(interviewDirectoryPrefix) ? value.slice(interviewDirectoryPrefix.length) : '';
}

export function isDirectoryInterviewer(value: string) {
  return directoryId.test(alias(value));
}

async function applicationAccess(db: D1Database, scope: TenantScope, applicationId: string) {
  const current = await revalidateTenantScope(db, scope);
  if (current.effectiveRole === 'visitor' || current.effectiveRole === 'department_manager') throw expectedHttpError('access_denied');
  const target = await db.prepare(`SELECT a.id,r.id AS requisition_id,r.business_unit,r.department,r.created_by,r.hrbp_username,r.status
    FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
    WHERE a.account_group_id=? AND a.id=? AND a.deleted_at='' AND r.deleted_at=''`)
    .bind(current.accountGroupId, applicationId).first<{
      id: string; requisition_id: string; business_unit: string; department: string; created_by: string; hrbp_username: string; status: string;
    }>();
  if (!target) throw expectedHttpError('resource_not_found');
  const recruitmentScope = await resolveRecruitmentScope(db, {
    username: current.actorUsername, userId: current.actorUserId, role: current.effectiveRole, accountGroup: current,
  });
  if (recruitmentScope.readOnly || !canExecuteApplication(recruitmentScope, {
    id: target.id,
    requisition: { id: target.requisition_id, businessUnit: target.business_unit, department: target.department,
      createdBy: target.created_by, hrbpUsername: target.hrbp_username, status: target.status },
  })) throw expectedHttpError('resource_not_found');
  return current;
}

export async function listInterviewDirectoryChoices(
  db: D1Database,
  scope: TenantScope,
  config: FeishuConfig | null,
  applicationId: string,
) {
  const current = await applicationAccess(db, scope, applicationId);
  if (!config || config.groupId !== current.accountGroupId) return { directoryReady: false, interviewers: [] as InterviewDirectoryChoice[] };
  const [state, people] = await Promise.all([
    db.prepare(`SELECT 1 FROM probation_org_state s WHERE s.account_group_id=? AND s.web_app=? AND s.tenant_key=? AND ${fresh}`)
      .bind(current.accountGroupId, config.appId, config.tenantKey).first(),
    db.prepare(`SELECT p.id,p.name,(SELECT u.username FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id AND u.status='active'
      JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=b.account_group_id AND m.status='active' AND m.role<>'visitor'
      WHERE b.account_group_id=p.account_group_id AND b.app_id=p.web_app AND b.tenant_key=p.tenant_key AND b.enabled=1
      AND b.verified_binding_id=b.id AND b.verified_union_id=p.union_id AND (b.verified_user_id='' OR p.tenant_user_id='' OR b.verified_user_id=p.tenant_user_id)
      LIMIT 1) AS username ${directoryFrom} AND p.web_app=? AND p.tenant_key=? ORDER BY p.name,p.id`)
      .bind(current.accountGroupId, config.appId, config.tenantKey).all<{id:string;name:string;username:string|null}>(),
  ]);
  return { directoryReady: Boolean(state), interviewers: people.results.map(person => ({
    id: person.username || interviewDirectoryPrefix + person.id,
    displayName: person.name,
  })) };
}

export async function directoryInterviewerNames(db: D1Database, group: string, refs: readonly string[]) {
  const ids = [...new Set(refs.map(alias).filter(id => directoryId.test(id)))];
  if (!ids.length) return new Map<string, string>();
  const values = ids.map(() => '?').join(',');
  const rows = (await db.prepare(`SELECT p.id,p.name ${directoryFrom} AND p.id IN (${values})`)
    .bind(group, ...ids).all<Pick<DirectoryPerson, 'id' | 'name'>>()).results;
  if (rows.length !== ids.length) throw expectedHttpError('state_conflict');
  return new Map(rows.map(row => [interviewDirectoryPrefix + row.id, row.name]));
}

export function directoryInterviewerCheck(db: D1Database, group: string, ref: string) {
  const id = alias(ref);
  if (!directoryId.test(id)) throw expectedHttpError('invalid_request');
  return tenantTransactionCheck(db, `EXISTS(SELECT 1 ${directoryFrom} AND p.id=?)`, group, id);
}

/** The directory's tenant-wide Union ID remains stable between the HR and notification apps. */
export async function interviewDirectoryAddresses(db: D1Database, config: FeishuConfig, refs: readonly string[]) {
  const ids = [...new Set(refs.map(alias).filter(id => directoryId.test(id)))];
  if (!ids.length) return [] as Array<{ ref: string; address: FeishuPersonId; displayName: string }>;
  const values = ids.map(() => '?').join(',');
  const rows = (await db.prepare(`SELECT p.id,p.name,p.union_id ${directoryFrom}
    AND p.web_app=? AND p.tenant_key=? AND p.id IN (${values})`)
    .bind(config.groupId, config.appId, config.tenantKey, ...ids).all<Pick<DirectoryPerson, 'id' | 'name' | 'union_id'>>()).results;
  return rows.filter(row => feishuPersonIdPatterns.union_id.test(row.union_id)).map(row => ({
    ref: interviewDirectoryPrefix + row.id,
    address: { type: 'union_id' as const, id: row.union_id },
    displayName: row.name,
  }));
}

// A website session may claim a directory assignment only through its verified Feishu identity.
export const verifiedInterviewerIds = `SELECT p.id ${directoryFrom} AND EXISTS (
  SELECT 1 FROM feishu_bindings b JOIN forge_users u ON u.id=b.user_id AND u.status='active'
  JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=u.id AND m.status='active' AND m.role<>'visitor'
  WHERE b.account_group_id=p.account_group_id AND b.user_id=? AND b.enabled=1 AND b.verified_binding_id=b.id
    AND b.tenant_key=p.tenant_key AND b.app_id IN (p.hr_app,p.web_app)
    AND b.verified_union_id=p.union_id AND (b.app_id<>p.hr_app OR b.open_id=p.hr_open_id)
    AND (p.tenant_user_id='' OR b.verified_user_id='' OR b.verified_user_id=p.tenant_user_id)
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
)`;

export async function interviewerAliases(db:D1Database, groupId:string, actorUserId:string) {
  const {results}=await db.prepare(verifiedInterviewerIds).bind(groupId,actorUserId).all<{id:string}>();
  return results.map(person=>interviewDirectoryPrefix+person.id);
}

export function interviewerAliasCheck(db:D1Database, groupId:string, actorUserId:string, ref:string) {
  return tenantTransactionCheck(db,`EXISTS(${verifiedInterviewerIds} AND p.id=?)`,groupId,actorUserId,alias(ref));
}
