import { readStoredStandards } from '../roleStandardStorage';
import { roleSkillsForPosition, skillAssessmentAxisCategory } from '../talentDevelopment/skills';
import type { SkillRequirement } from '../../lib/talent/roleSkills';
import { positionStandardBinding } from '../../lib/recruitment/positionStandardBinding';

/** The caller has authorized this requisition. Only position requirements enter the recruitment snapshot. */
export async function recruitmentRoleStandard(db: D1Database, group: string, requisitionId: string) {
  const row = await db.prepare(`SELECT r.org_position_id requisitionOrg,p.org_position_id positionOrg,
      p.org_standard_unbound unbound,p.profile_payload profile,r.job_profile_payload jobProfile
    FROM recruitment_requisitions r
    LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id
    LEFT JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
    WHERE r.account_group_id=? AND r.id=? AND r.deleted_at=''`).bind(group,requisitionId).first<{
      requisitionOrg: string; positionOrg: string | null; unbound: number | null; profile: string | null; jobProfile: string;
    }>();
  if (!row || row.unbound === 1) return null;
  const profile = positionStandardBinding(JSON.parse(row.profile ?? '{}'));
  const jobProfile = positionStandardBinding(JSON.parse(row.jobProfile));
  if (profile.roleStandardMode === 'custom' || jobProfile.roleStandardMode === 'custom') return null;
  const orgPositionId = row.requisitionOrg || row.positionOrg;
  const id = jobProfile.roleStandardId || profile.roleStandardId || (orgPositionId && await db.prepare(`SELECT id FROM role_standards WHERE account_group_id=? AND org_position_id=? AND status='published'
    ORDER BY updated_at DESC,version DESC,id LIMIT 1`).bind(group,orgPositionId).first<string>('id'));
  if (!id) return null;
  const [standard] = await readStoredStandards(db,group,{id,status:'published'});
  if (!standard) return null;
  const binding = standard.positionId || orgPositionId || '';
  const requestedLevel = jobProfile.targetLevel ?? profile.targetLevel;
  const targetLevel = requestedLevel && standard.levels.some(level => level.level === requestedLevel) ? requestedLevel : undefined;
  const shared = (await roleSkillsForPosition(db,group,binding)).filter(skill => skill.category !== skillAssessmentAxisCategory);
  const skills = shared.length ? shared.filter(skill=>skill.status==='active').map(({id,name,requiredLevel})=>({id,name,requiredLevel}))
    : (await db.prepare(`SELECT json_extract(s.value,'$.id') id,json_extract(s.value,'$.name') name,
      json_extract(s.value,'$.requiredLevel') requiredLevel
    FROM tm_roles r JOIN tm_role_versions v ON v.account_group_id=r.account_group_id AND v.role_id=r.id AND v.version=r.version,
    json_each(v.snapshot_json,'$.roleSkills.requirements') s
    WHERE r.account_group_id=? AND r.org_position_id=? AND json_extract(v.snapshot_json,'$.roleSkills.basis.id')=?
      AND json_extract(v.snapshot_json,'$.roleSkills.basis.version')=? ORDER BY r.id,s.key`).bind(group,binding,id,standard.version).all<SkillRequirement>()).results;
  return {
    id, version:standard.version, revision:standard.revision, orgPositionId:binding, position:standard.position,
    ...(targetLevel && { targetLevel }),
    levels:standard.levels.flatMap((level,i)=>targetLevel && level.level!==targetLevel ? [] :
      [{...level,requirements:level.requirements.map((criterion,j)=>({...criterion,ref:`criterion:${i}:${j}`}))}]),
    roleSkills:skills.map((skill,i)=>({...skill,ref:'skill:'+i})),
  };
}
export type RecruitmentRoleStandard = NonNullable<Awaited<ReturnType<typeof recruitmentRoleStandard>>>;
