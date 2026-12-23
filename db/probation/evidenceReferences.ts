import type {TenantScope} from '../accountGroupTypes';
import {expectedHttpError} from '../../lib/server/httpErrors';
import {evidenceReference,type ProbationEvidence} from '../../lib/probation/evidenceReference';
import {probationAccess} from './access';
import {MODULE_AVAILABILITY} from '../../app/auth/moduleAvailability';

function acceptedQuery(scope:TenantScope,employeeIds:string[]) {
  const access=probationAccess(scope,'read');
  return {sql:`WITH visible_cases AS MATERIALIZED (
      SELECT c.employee_id,c.id,c.record_json FROM probation_cases c WHERE c.employee_id IN (SELECT value FROM json_each(?)) AND (${access.sql})
    ) SELECT c.employee_id employeeId,c.id caseId,json_extract(v.value,'$.number') goalVersion,
      json_extract(g.value,'$.id') goalId,json_extract(k.value,'$.id') checkinId,json_extract(g.value,'$.title') title,
      json_extract(k.value,'$.reviewed.at') acceptedAt
    FROM visible_cases c, json_each(c.record_json,'$.checkins') k, json_each(c.record_json,'$.versions') v, json_each(v.value,'$.items') g
    WHERE c.id=json_extract(c.record_json,'$.id') AND c.employee_id=json_extract(c.record_json,'$.employeeId')
      AND json_extract(k.value,'$.status')='accepted' AND json_extract(k.value,'$.reviewed.userId')<>''
      AND julianday(json_extract(k.value,'$.reviewed.at')) IS NOT NULL
      AND json_extract(v.value,'$.number')=json_extract(k.value,'$.version') AND json_extract(v.value,'$.status') IN ('active','superseded')
      AND json_extract(v.value,'$.manager.userId')<>'' AND json_extract(v.value,'$.employee.userId')<>''
      AND json_extract(g.value,'$.id')=json_extract(k.value,'$.goalId') AND json_extract(g.value,'$.title')<>''
      AND 1=(SELECT count(*) FROM json_each(c.record_json,'$.checkins') other WHERE json_extract(other.value,'$.id')=json_extract(k.value,'$.id'))
    GROUP BY employeeId,caseId,goalVersion,goalId,checkinId HAVING COUNT(*)=1`,
    bindings:[JSON.stringify(employeeIds),...access.bindings]};
}
export async function acceptedProbationEvidence(db:D1Database,scope:TenantScope,employeeIds:string[]) {
  if(!employeeIds.length || MODULE_AVAILABILITY.probation!=='available') return [];
  const q=acceptedQuery(scope,employeeIds);
  return (await db.prepare(q.sql+' ORDER BY acceptedAt DESC,caseId,checkinId').bind(...q.bindings).all<ProbationEvidence & {employeeId:string}>()).results;
}
export async function prepareProbationEvidence(db:D1Database,scope:TenantScope,employeeId:string,value:unknown) {
  if(MODULE_AVAILABILITY.probation!=='available') throw expectedHttpError('access_denied');
  const ref=evidenceReference(value);
  if(!ref) throw expectedHttpError('invalid_request');
  const q=acceptedQuery(scope,[employeeId]);
  const sql=q.sql+' AND caseId=? AND goalVersion=? AND goalId=? AND checkinId=?';
  const bindings=[...q.bindings,ref.caseId,ref.goalVersion,ref.goalId,ref.checkinId];
  if(!await db.prepare(sql).bind(...bindings).first()) throw expectedHttpError('state_conflict');
  // Materialize the permission and evidence query before the transaction assertion.
  // Nesting it in CASE/EXISTS exceeds D1's maximum expression depth.
  const check=db.prepare(`WITH matched AS MATERIALIZED (${sql})
    SELECT json(CASE WHEN count(*)=1 THEN 'true' ELSE 'TENANT_WRITE_CONFLICT' END) FROM matched`).bind(...bindings);
  return {ref,check};
}
