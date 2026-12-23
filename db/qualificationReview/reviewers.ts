import { buildAutomaticReviewerPool } from "../../app/qualification/reviewerPoolGroups.mjs";
import type { QualificationReviewerPoolMember } from "../../app/qualification/reviewWorkflowTypes";
import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";

import type { AccountRow } from "./types";

// 部门经理沿用现有候选资格。Owner 的资格由企业内当前有效的经理范围确定。
const reviewerDirectory = `WITH review_tenant AS (SELECT ? AS id),
  reviewer_scopes AS (
    SELECT s.user_id,c.id AS center_id,c.label AS center_name,s.department_id,d.label AS department_name
    FROM employee_manager_scopes s
    JOIN forge_organization_options c ON c.account_group_id=s.account_group_id AND c.id=s.center_id
      AND c.kind='center' AND c.status='active'
    LEFT JOIN forge_organization_options d ON d.account_group_id=s.account_group_id AND d.id=s.department_id
      AND d.center_id=c.id AND d.kind='department' AND d.status='active'
    WHERE s.account_group_id=(SELECT id FROM review_tenant) AND s.status='active'
      AND (s.department_id='' OR d.id IS NOT NULL)
  ),
  reviewer_accounts AS (
    SELECT u.id,u.username,u.display_name,u.status,
      CASE WHEN u.platform_role='platform_owner' THEN 'owner' ELSE m.role END AS role
    FROM forge_users u
    LEFT JOIN account_group_memberships m ON m.account_group_id=(SELECT id FROM review_tenant)
      AND m.user_id=u.id AND m.status='active'
    WHERE u.status='active'
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
  ),
  eligible_reviewers AS (
    SELECT a.* FROM reviewer_accounts a WHERE a.role='department_manager'
      OR (a.role='owner' AND EXISTS(SELECT 1 FROM reviewer_scopes s WHERE s.user_id=a.id))
  )`;

export async function listQualificationReviewers(database: D1Database, scope: TenantScope) {
  const { results } = await database.prepare(`${reviewerDirectory}
    SELECT a.id AS reviewer_user_id,a.username AS reviewer_username,a.display_name,
      a.status AS account_status,a.role AS account_role,
      p.id AS pool_id,p.expertise_tags,p.capacity,p.notes,p.maintained_by,p.created_at,p.updated_at,
      s.center_id,s.center_name,s.department_id,s.department_name
    FROM eligible_reviewers a
    LEFT JOIN reviewer_scopes s ON s.user_id=a.id
    LEFT JOIN qualification_reviewer_pool p ON p.reviewer_user_id=a.id
      AND p.account_group_id=(SELECT id FROM review_tenant)`)
    .bind(scope.accountGroupId).all<Record<string, unknown>>();
  return buildAutomaticReviewerPool(results) as QualificationReviewerPoolMember[];
}

export function findQualificationReviewer(database: D1Database, scope: TenantScope, userId: string) {
  return database.prepare(`${reviewerDirectory} SELECT * FROM eligible_reviewers WHERE id=?`)
    .bind(scope.accountGroupId, userId).first<AccountRow>();
}

export function qualificationReviewerCheck(database: D1Database, scope: TenantScope, userId: string) {
  return tenantTransactionCheck(database,
    `EXISTS(${reviewerDirectory} SELECT 1 FROM eligible_reviewers WHERE id=?)`, scope.accountGroupId, userId);
}
