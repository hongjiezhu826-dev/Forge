import type { CaseSummary } from "../../lib/probation/types";
import { rosterDirectory, type RosterApps } from "./rosterDirectory";
import { rosterMatchesBinding, sourceRows } from "./rosterReferences";
import type { GoalVersion } from "../../lib/probation/types";
import type { FeishuConfig } from "../../lib/server/feishuClient";

type Status = NonNullable<CaseSummary["goalDelivery"]>;
export type RecipientCase = {id:string; employeeId:string; employeeUserId:string; managerId:string; hrId:string};

// The sync records both open IDs only after both apps confirm the same active directory person.
const workRecipient = sourceRows + ` SELECT r.* FROM src r WHERE r.web_app=? AND r.tenant_key=?
  AND NOT EXISTS(SELECT 1 FROM probation_roster_candidates other WHERE (other.account_group_id<>? OR other.source_id<>r.source_id)
    AND ((other.account_group_id=? AND other.employee_no=r.employee_no) OR (other.web_app=r.web_app AND other.web_open_id=r.web_open_id)
      OR (other.tenant_key=r.tenant_key AND ((other.hr_app=r.hr_app AND other.hr_open_id=r.hr_open_id) OR other.union_id=r.union_id))))`;
export const trustedRecipient = workRecipient + " AND r.hr_app=?";
export function recipientSourceArgs(group:string,employeeId:string,apps:RosterApps) {
  return [group,employeeId,apps.webApp,apps.tenant,group,group,apps.hrApp];
}
/** Both app-specific addresses identify the recipient. The historical accounts' roles never authorize signing. */
export const samePersonAliases = trustedRecipient + ` AND EXISTS(SELECT 1 FROM feishu_bindings hf JOIN forge_users hu ON hu.id=hf.user_id
  JOIN account_group_memberships hm ON hm.account_group_id=hf.account_group_id AND hm.user_id=hf.user_id
  JOIN feishu_bindings wf ON wf.account_group_id=hf.account_group_id AND wf.tenant_key=hf.tenant_key AND wf.user_id<>hf.user_id
  WHERE hf.account_group_id=r.account_group_id AND hf.tenant_key=r.tenant_key AND hf.app_id=r.hr_app AND hf.open_id=r.hr_open_id
    AND hf.enabled=1 AND hf.verified_binding_id=hf.id AND hf.verified_union_id=r.union_id
    AND hu.platform_role='standard' AND hu.status='active' AND hm.status='active' AND hm.role<>'visitor'
    AND hf.user_id<>? AND wf.enabled=1 AND wf.app_id=r.web_app AND wf.open_id=r.web_open_id
    AND ((wf.verified_binding_id='' AND wf.verified_union_id='') OR (wf.verified_binding_id=wf.id AND wf.verified_union_id IN ('',r.union_id)))
    AND NOT EXISTS(SELECT 1 FROM feishu_bindings x WHERE
      ((x.app_id=r.web_app AND x.open_id=r.web_open_id) OR (x.app_id=r.hr_app AND x.open_id=r.hr_open_id)
        OR (x.tenant_key=r.tenant_key AND x.app_id IN (r.web_app,r.hr_app) AND x.verified_binding_id=x.id AND x.verified_union_id=r.union_id))
      AND x.id NOT IN (wf.id,hf.id))
    AND NOT EXISTS(SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=r.account_group_id AND b.user_id=hf.user_id AND b.employee_id<>?))`;

/** The issuer freezes the address on the goal version. Every card and SSO callback joins it back to a live, unique roster row. */
export function probationGoalRecipientProof(group:string,caseId:string,version:number,app:Pick<FeishuConfig,"appId"|"tenantKey">) {
  const source=workRecipient.replace("VALUES(?,?)","VALUES(?,(SELECT employee_id FROM probation_cases WHERE account_group_id=? AND id=?))");
  const sql=`WITH proof AS MATERIALIZED (${source}) SELECT c.id case_id,e.id employee_id,c.employee_user_id user_id,u.username,
    r.source_id,r.hr_open_id,r.web_open_id,r.union_id,r.web_app,r.hr_app,r.tenant_key,
    coalesce(json_extract(v.value,'$.feishuRecipient.bindingId'),f.id) binding_id
    FROM probation_cases c JOIN employee_records e ON e.account_group_id=c.account_group_id AND e.id=c.employee_id
    JOIN employee_account_bindings b ON b.account_group_id=c.account_group_id AND b.employee_id=e.id AND b.user_id=c.employee_user_id AND b.version=c.binding_version
    JOIN forge_users u ON u.id=b.user_id JOIN account_group_memberships m ON m.account_group_id=c.account_group_id AND m.user_id=u.id
    JOIN account_groups g ON g.id=c.account_group_id AND g.status='active' JOIN json_each(c.record_json,'$.versions') v JOIN proof r
    LEFT JOIN feishu_bindings f ON f.account_group_id=c.account_group_id AND f.user_id=u.id AND f.enabled=1 AND f.tenant_key=r.tenant_key
      AND ((f.app_id=r.web_app AND f.open_id=r.web_open_id) OR (f.app_id=r.hr_app AND f.open_id=r.hr_open_id)) AND f.verified_binding_id=f.id AND f.verified_union_id=r.union_id
    WHERE c.account_group_id=? AND c.id=? AND c.deleted_at IS NULL AND e.status='active' AND e.deleted_at=''
      AND e.employment_status IN ('probation','active') AND u.status='active' AND u.platform_role='standard' AND m.status='active'
      AND m.role NOT IN ('owner','site_admin','hrvp','visitor') AND u.id NOT IN (c.manager_id,json_extract(c.record_json,'$.hr.id'))
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements x WHERE x.user_id=u.id AND x.resolved_at='')
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)
      AND NOT EXISTS(SELECT 1 FROM employee_account_bindings other JOIN feishu_bindings f
        ON f.account_group_id=other.account_group_id AND f.user_id=other.user_id
        WHERE other.account_group_id=c.account_group_id AND other.employee_id<>e.id AND f.tenant_key=r.tenant_key AND ${rosterMatchesBinding})
      AND json_extract(v.value,'$.number')=? AND json_extract(v.value,'$.offeredTo.id')=u.id AND json_type(v.value,'$.manager')='object'
      AND json_extract(v.value,'$.status') IN ('offered','active','returned','superseded') AND (
        (json_type(v.value,'$.feishuRecipient')='object' AND json_extract(v.value,'$.feishuRecipient.sourceId')=r.source_id
         AND json_extract(v.value,'$.feishuRecipient.tenantKey')=r.tenant_key AND json_extract(v.value,'$.feishuRecipient.webApp')=r.web_app
         AND json_extract(v.value,'$.feishuRecipient.hrApp')=r.hr_app AND json_extract(v.value,'$.feishuRecipient.webOpenId')=r.web_open_id
         AND json_extract(v.value,'$.feishuRecipient.hrOpenId')=r.hr_open_id AND json_extract(v.value,'$.feishuRecipient.unionId')=r.union_id
         AND (f.id IS NOT NULL OR (u.id LIKE 'pbs-%' AND m.role='member' AND NOT EXISTS(SELECT 1 FROM feishu_bindings own WHERE own.account_group_id=g.id AND own.user_id=u.id))))
        OR (json_type(v.value,'$.feishuRecipient') IS NULL AND f.id IS NOT NULL))`;
  return {sql,bindings:[group,group,caseId,app.appId,app.tenantKey,group,group,group,caseId,version]};
}

export function snapshotGoalRecipient(source:{source_id:string;tenant_key:string;web_app:string;hr_app:string;web_open_id:string;hr_open_id:string;union_id:string}):NonNullable<GoalVersion["feishuRecipient"]> {
  return {sourceId:source.source_id,tenantKey:source.tenant_key,webApp:source.web_app,hrApp:source.hr_app,
    webOpenId:source.web_open_id,hrOpenId:source.hr_open_id,unionId:source.union_id,bindingId:"goal-"+crypto.randomUUID()};
}

const statusQuery = `WITH proof AS MATERIALIZED (${trustedRecipient}), target(g,e,manager,hr) AS (VALUES(?,?,?,?)),
  owners AS (
    SELECT f.user_id,f.account_group_id,f.enabled,u.status,u.platform_role,m.status AS membership,m.role,
      (f.tenant_key=r.tenant_key AND ((f.app_id=r.web_app AND f.open_id=r.web_open_id) OR (f.app_id=r.hr_app AND f.open_id=r.hr_open_id))
        AND (f.verified_binding_id<>f.id OR f.verified_union_id IN ('',r.union_id))) AS consistent
    FROM proof r JOIN feishu_bindings f ON (f.app_id=r.web_app AND f.open_id=r.web_open_id)
      OR (f.app_id=r.hr_app AND f.open_id=r.hr_open_id) OR (f.tenant_key=r.tenant_key AND f.app_id IN (r.web_app,r.hr_app)
        AND f.verified_binding_id=f.id AND f.verified_union_id=r.union_id)
    JOIN forge_users u ON u.id=f.user_id LEFT JOIN account_group_memberships m ON m.account_group_id=f.account_group_id AND m.user_id=f.user_id
  ), master AS (SELECT b.user_id FROM employee_account_bindings b,target WHERE b.account_group_id=target.g AND b.employee_id=target.e)
  SELECT CASE WHEN EXISTS(${samePersonAliases}) THEN 'roster-ready' WHEN EXISTS(SELECT 1 FROM proof) THEN CASE WHEN
    (SELECT count(DISTINCT user_id) FROM owners)>1 OR EXISTS(SELECT 1 FROM owners o,target t WHERE NOT o.consistent OR o.enabled=0
      OR o.account_group_id<>t.g OR o.status<>'active' OR o.platform_role<>'standard' OR o.membership IS NOT 'active' OR o.role='visitor'
      OR o.user_id IN (t.manager,t.hr) OR EXISTS(SELECT 1 FROM master WHERE user_id<>o.user_id) OR EXISTS(
        SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=t.g AND b.user_id=o.user_id AND b.employee_id<>t.e))
    OR EXISTS(SELECT 1 FROM master m,target t WHERE m.user_id IN (t.manager,t.hr) OR EXISTS(SELECT 1 FROM feishu_bindings f
      WHERE f.account_group_id=t.g AND f.user_id=m.user_id AND NOT EXISTS(SELECT 1 FROM owners o WHERE o.user_id=m.user_id)))
    THEN 'needs-review' ELSE 'roster-ready' END
    WHEN EXISTS(SELECT 1 FROM employee_records e JOIN target t ON e.account_group_id=t.g AND e.id=t.e
      JOIN probation_roster_candidates r ON r.account_group_id=e.account_group_id AND
      ((e.employee_no<>'' AND r.employee_no=e.employee_no) OR EXISTS(SELECT 1 FROM probation_roster_links l
        WHERE l.account_group_id=t.g AND l.employee_id=t.e AND l.source_id=r.source_id))
      WHERE r.observed_at BETWEEN (unixepoch()-36*3600)*1000 AND (unixepoch()+60)*1000
      GROUP BY e.id HAVING count(*)>1 OR max(r.conflict)>0 OR max(r.web_app=? AND r.hr_app=? AND r.tenant_key=?
        AND r.web_open_id<>'' AND r.hr_open_id<>'' AND r.union_id<>'')) THEN 'needs-review' ELSE 'unavailable' END AS status`;

export async function goalDeliveryStatuses(db:D1Database, group:string, cases:RecipientCase[]) {
  const states=new Map<string,Status>();
  const unbound=cases.filter(row=>!row.employeeUserId);
  for (const row of cases) states.set(row.id,row.employeeUserId?"linked":"unavailable");
  const apps=rosterDirectory({accountGroupId:group}).apps;
  if (apps) {
    for (let offset=0;offset<unbound.length;offset+=40) {
      const page=unbound.slice(offset,offset+40);
      const results=await db.batch<{status:Status}>(page.map(row=>db.prepare(statusQuery)
        .bind(...recipientSourceArgs(group,row.employeeId,apps),group,row.employeeId,row.managerId,row.hrId,
          ...recipientSourceArgs(group,row.employeeId,apps),row.managerId,row.employeeId,apps.webApp,apps.hrApp,apps.tenant)));
      results.forEach((result,index)=>states.set(page[index].id,result.results[0].status));
    }
  }
  return states;
}

export async function setGoalDelivery(db:D1Database,group:string,record:CaseSummary) {
  if (record.employeeUserId) { record.goalDelivery="linked"; return; }
  const states=await goalDeliveryStatuses(db,group,[{...record,managerId:record.manager.id,hrId:record.hr.id}]);
  record.goalDelivery=states.get(record.id);
}
