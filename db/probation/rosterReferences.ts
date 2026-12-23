/** A durable directory alias is live only with the exact enabled primary binding that certified it. */
export const liveOrgBinding = `f.account_group_id=a.account_group_id AND f.user_id=a.user_id AND f.id=a.binding_id
  AND f.enabled=1 AND f.tenant_key=a.tenant_key AND f.verified_binding_id=f.id AND f.verified_union_id=a.union_id
  AND (a.tenant_user_id='' OR f.verified_user_id=a.tenant_user_id)
  AND ((a.web_open_id='' AND f.app_id=a.hr_app AND f.open_id=a.hr_open_id)
       OR (a.web_open_id<>'' AND f.app_id=a.web_app AND f.open_id=a.web_open_id))`;

// Both sides of the Feishu identity were verified by the roster sync. A name alone is never an identity.
export const rosterMatchesEmployee = `e.deleted_at='' AND e.status='active' AND e.employment_status='probation'
    AND (EXISTS(SELECT 1 FROM probation_roster_links link WHERE link.account_group_id=e.account_group_id AND link.employee_id=e.id AND link.source_id=r.source_id)
      OR (e.employee_no<>'' AND e.employee_no=r.employee_no AND (e.name=r.name OR EXISTS(SELECT 1 FROM json_each(r.aliases_json) n WHERE n.value=e.name))))
    AND r.conflict=0 AND r.observed_at BETWEEN (unixepoch()-36*3600)*1000 AND (unixepoch()+60)*1000
    AND r.web_app<>'' AND r.hr_app<>'' AND r.web_app<>r.hr_app AND r.tenant_key<>''
    AND substr(r.web_open_id,1,3)='ou_' AND substr(r.hr_open_id,1,3)='ou_' AND substr(r.union_id,1,3)='on_'
    AND NOT EXISTS(SELECT 1 FROM probation_roster_links l WHERE l.account_group_id=e.account_group_id
      AND ((l.employee_id=e.id AND l.source_id<>r.source_id) OR (l.source_id=r.source_id AND l.employee_id<>e.id)))`;
export const rosterMatchesBinding = `((f.app_id=r.web_app AND f.open_id=r.web_open_id) OR (f.app_id=r.hr_app AND f.open_id=r.hr_open_id))
      AND ((f.verified_binding_id='' AND f.verified_union_id='' AND f.verified_user_id='') OR
        (f.verified_binding_id=f.id AND f.verified_union_id IN ('',r.union_id)))`;
export const sourceRows = `WITH input(g,e) AS (VALUES(?,?)), roster_rows AS (
  SELECT r.* FROM input JOIN employee_records e ON e.account_group_id=input.g AND e.id=input.e
  JOIN probation_roster_candidates r ON r.account_group_id=e.account_group_id WHERE ${rosterMatchesEmployee}
), src AS (SELECT * FROM roster_rows WHERE (SELECT count(*) FROM roster_rows)=1)`;

export const selfRosterBindings = (group:string,employeeId:string) => [group,employeeId];
const referenceRows=`
  SELECT b.user_id ref FROM employee_account_bindings b JOIN input ON b.account_group_id=input.g AND b.employee_id=input.e
  UNION SELECT f.user_id FROM src r JOIN feishu_bindings f ON f.account_group_id=r.account_group_id AND f.tenant_key=r.tenant_key AND f.enabled=1
    WHERE ${rosterMatchesBinding}
  UNION SELECT 'feishu:'||p.id FROM src r JOIN probation_org_people p ON p.account_group_id=r.account_group_id
    AND p.tenant_key=r.tenant_key AND p.hr_app=r.hr_app AND p.web_app=r.web_app AND p.hr_open_id=r.hr_open_id AND p.union_id=r.union_id
  UNION SELECT 'feishu:'||a.person_id FROM src r JOIN probation_org_accounts a ON a.account_group_id=r.account_group_id
    AND a.tenant_key=r.tenant_key AND a.hr_app=r.hr_app AND a.web_app=r.web_app AND a.hr_open_id=r.hr_open_id AND a.union_id=r.union_id
    JOIN feishu_bindings f ON ${liveOrgBinding}`;

export function selfRosterReferencesFor(...columns:["?","?"]|["candidate.account_group_id","candidate.id"]) {
  const scope = columns[0]==="?" ? sourceRows : sourceRows.replace("VALUES(?,?)",`VALUES(${columns.join(",")})`);
  return scope + referenceRows;
}
export const selfRosterReferencesSql=selfRosterReferencesFor("?","?");
