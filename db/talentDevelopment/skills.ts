import { tenantTransactionCheck } from "../tenantTransactions";

export const skillAssessmentAxisCategory = "assessment-axis";

type RoleSkillInput = { id: string; name: string; requiredLevel: string; category?: string; linkedCriterionId?: string };
type RoleSkill = RoleSkillInput & { status: "active" | "archived"; needsReviewAfterStandardUpdate: number };
type AssessmentInput = {
  employeeId: string; roleSkillId: string; assessedLevel: string; standardVersionAtAssess: string; evidenceNote: string;
};

export async function roleSkillsForPosition(db: D1Database, group: string, orgPositionId: string) {
  const { results } = await db.prepare(`SELECT id,name,required_level requiredLevel,category,
    linked_criterion_id linkedCriterionId,needs_review_after_standard_update needsReviewAfterStandardUpdate,status
    FROM role_skills WHERE account_group_id=? AND org_position_id=? ORDER BY rowid`)
    .bind(group, orgPositionId).all<RoleSkill>();
  return results;
}

export async function employeeSkillAssessments(db: D1Database, group: string, employeeId: string) {
  const { results } = await db.prepare(`SELECT id,employee_id employeeId,role_skill_id roleSkillId,
    assessed_level assessedLevel,standard_version_at_assess standardVersionAtAssess,evidence_note evidenceNote,
    assessed_by assessedBy,assessed_at assessedAt FROM employee_skill_assessments
    WHERE account_group_id=? AND employee_id=? ORDER BY assessed_at DESC,rowid DESC`)
    .bind(group, employeeId).all<AssessmentInput & { id: string; assessedBy: string; assessedAt: string }>();
  return results;
}

export function prepareRoleSkillWrites(
  db: D1Database, group: string, orgPositionId: string, requirements: RoleSkillInput[], updatedAt: string,
) {
  const rows = JSON.stringify(requirements);
  return [
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM role_skills s JOIN json_each(?) r ON s.id=r.value->>'id'
      WHERE s.account_group_id=? AND s.org_position_id<>?)`, rows, group, orgPositionId),
    db.prepare(`UPDATE role_skills SET status='archived',updated_at=? WHERE account_group_id=? AND org_position_id=?
      AND status='active' AND category<>? AND id NOT IN (SELECT value->>'id' FROM json_each(?))`)
      .bind(updatedAt, group, orgPositionId, skillAssessmentAxisCategory, rows),
    db.prepare(`INSERT INTO role_skills(account_group_id,id,org_position_id,name,category,required_level,linked_criterion_id,updated_at)
      SELECT ?1,value->>'id',?2,value->>'name',coalesce(value->>'category','core'),
        value->>'requiredLevel',coalesce(value->>'linkedCriterionId',''),?4 FROM json_each(?3) WHERE 1
      ON CONFLICT(account_group_id,id) DO UPDATE SET name=excluded.name,required_level=excluded.required_level,
        category=coalesce((SELECT value->>'category' FROM json_each(?3) WHERE value->>'id'=excluded.id),role_skills.category),
        linked_criterion_id=coalesce((SELECT value->>'linkedCriterionId' FROM json_each(?3) WHERE value->>'id'=excluded.id),role_skills.linked_criterion_id),
        status='active',updated_at=excluded.updated_at`).bind(group, orgPositionId, rows, updatedAt),
  ];
}

export function prepareSkillAssessmentWrites(
  db: D1Database, group: string, assessments: AssessmentInput[], actor: string, assessedAt: string,
) {
  if (!assessments.length) return [];
  const rows = JSON.stringify(assessments.map(a => ({ ...a, id: crypto.randomUUID() })));
  return [
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM json_each(?) a WHERE NOT EXISTS(
      SELECT 1 FROM employee_records e WHERE e.account_group_id=? AND e.id=a.value->>'employeeId'))`, rows, group),
    db.prepare(`INSERT INTO employee_skill_assessments(account_group_id,id,employee_id,role_skill_id,assessed_level,
      standard_version_at_assess,evidence_note,assessed_by,assessed_at)
      SELECT ?,value->>'id',value->>'employeeId',value->>'roleSkillId',value->>'assessedLevel',
        value->>'standardVersionAtAssess',value->>'evidenceNote',?,? FROM json_each(?)`).bind(group, actor, assessedAt, rows),
  ];
}

// Compare to the published state before the batch writes any new versions or retires their predecessors.
export function markSkillsForStandardUpgrade(db: D1Database, group: string, standards: string) {
  return db.prepare(`UPDATE role_skills AS k SET needs_review_after_standard_update=1
    WHERE k.account_group_id=? AND k.status='active' AND k.needs_review_after_standard_update=0
      AND EXISTS(SELECT 1 FROM json_each(?) n WHERE n.value->>'status'='published'
        AND n.value->>'positionId'=k.org_position_id
        AND NOT EXISTS(SELECT 1 FROM role_standards same WHERE same.account_group_id=k.account_group_id
          AND same.id=n.value->>'id' AND same.status='published' AND same.version=n.value->>'version')
        AND EXISTS(SELECT 1 FROM role_standards old WHERE old.account_group_id=k.account_group_id
          AND old.org_position_id=k.org_position_id AND old.status='published' AND old.version<>n.value->>'version'))`)
    .bind(group, standards);
}
