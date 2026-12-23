import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";

import { qualificationReviewError } from "./errors";
import type { CaseRow } from "./types";

// 任务分配和终审共用企业当前的组织关系。
function decisionCandidatesSql(target: "?,?,?" | "c.account_group_id,c.center_id,c.department_id") {
  return `WITH target(group_id,center_id,department_id) AS (VALUES(${target})),
  accounts AS (
    SELECT u.id,u.username,CASE WHEN u.platform_role='platform_owner' THEN 'owner' ELSE m.role END AS role
    FROM target JOIN forge_users u ON u.status='active'
    LEFT JOIN account_group_memberships m ON m.account_group_id=target.group_id AND m.user_id=u.id AND m.status='active'
    LEFT JOIN employee_account_bindings b ON b.account_group_id=target.group_id AND b.user_id=u.id
    LEFT JOIN employee_records staff ON staff.account_group_id=b.account_group_id AND staff.id=b.employee_id
    WHERE (u.platform_role='platform_owner' OR m.user_id IS NOT NULL)
      AND (b.employee_id IS NULL OR (staff.status='active' AND staff.deleted_at='' AND staff.employment_status IN ('active','probation')))
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
  ), candidates AS (
    SELECT a.id,a.username,CASE WHEN s.department_id='' THEN 2 ELSE 1 END AS priority
    FROM target JOIN accounts a ON a.role IN ('department_manager','owner')
    JOIN employee_manager_scopes s ON s.account_group_id=target.group_id AND s.user_id=a.id
      AND s.status='active' AND s.center_id=target.center_id AND s.department_id IN ('',target.department_id)
    JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id AND c.kind='center' AND c.status='active'
    WHERE s.department_id='' OR EXISTS(SELECT 1 FROM forge_organization_options d WHERE d.account_group_id=c.account_group_id
      AND d.id=s.department_id AND d.center_id=c.id AND d.kind='department' AND d.status='active')
    UNION ALL
    SELECT id,username,CASE WHEN role='hrvp' THEN 3 ELSE 4 END FROM accounts WHERE role IN ('hrvp','owner','site_admin')
  )
  SELECT DISTINCT id,username,CASE priority WHEN 1 THEN 'department_manager' WHEN 2 THEN 'center_leader_fallback'
    WHEN 3 THEN 'hrvp_fallback' ELSE 'owner_fallback' END AS authority
  FROM candidates WHERE priority=(SELECT MIN(priority) FROM candidates) ORDER BY id`;
}

export const scopedDecisionAccess = `c.status='recommended' AND EXISTS(SELECT 1 FROM (
  ${decisionCandidatesSql("c.account_group_id,c.center_id,c.department_id")}
) WHERE id=? AND authority IN ('department_manager','center_leader_fallback'))`;

export async function decisionRecipients(database: D1Database, scope: TenantScope, row: CaseRow) {
  const bindings = [scope.accountGroupId, String(row.center_id), String(row.department_id)];
  const sql = decisionCandidatesSql("?,?,?");
  const { results } = await database.prepare(sql).bind(...bindings)
    .all<{ id: string; username: string; authority: string }>();
  if (!results.length) throw qualificationReviewError("当前企业没有可确认本次任职资格结果的在职账号。", 409);
  const snapshot = JSON.stringify(results.map(person => [person.id, person.username, person.authority]));
  const check = tenantTransactionCheck(database,
    '(SELECT json_group_array(json_array(id,username,authority)) FROM (' + sql + '))=?', ...bindings, snapshot);
  return { recipients: results, authority: results[0].authority, check };
}
