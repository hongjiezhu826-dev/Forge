import type { TenantScope } from '../accountGroupTypes';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { tenantTransactionCheck } from '../tenantTransactions';
import { object, parse } from './repository/core';
import { hasRecruitmentWorkbenchAccessWithDb, recruitmentWorkbenchAccessGuard } from './policy';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';

type Source = {id:string;name:string;phone:string;email:string;profile_payload:string;version:number};

/** The issuer selects the source inside Forge. The public form never accepts a dossier ID. */
export async function prepareIntakeCandidateReference(db:D1Database, scope:TenantScope, candidateId:string) {
  const group = scope.accountGroupId;
  const authorization = await recruitmentAuthorizationSnapshot(db, scope);
  if (!await hasRecruitmentWorkbenchAccessWithDb(db,scope)) throw expectedHttpError('access_denied');
  const candidate = await db.prepare(`SELECT id,name,phone,email,profile_payload,version FROM recruitment_candidates
    WHERE account_group_id=? AND id=? AND deleted_at='' AND status='active'`).bind(group,candidateId).first<Source>();
  if (!candidate) throw expectedHttpError('resource_not_found');
  const access = recruitmentWorkbenchAccessGuard(scope);
  const checks = [recruitmentAuthorizationCheck(db,scope,authorization), tenantTransactionCheck(db,access.sql,...access.bindings), tenantTransactionCheck(db,
    "EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND version=? AND status='active' AND deleted_at='')",
    group,candidateId,candidate.version)];
  const profile = object(parse(candidate.profile_payload));
  const entries = Array.isArray(profile.externalRegistrationHistory) ? profile.externalRegistrationHistory : [];
  const last = object(entries.length ? object(entries.at(-1)).registration : profile.externalRegistration);
  const prefill = {
    name: typeof last.name === 'string' ? last.name : candidate.name,
    email: typeof last.email === 'string' ? last.email : candidate.email,
    phone: typeof last.phone === 'string' ? last.phone : candidate.phone,
  };
  return {candidate, prefill, checks};
}
