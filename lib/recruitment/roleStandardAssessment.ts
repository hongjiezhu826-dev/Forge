import type { RecruitmentRoleStandard } from '../../db/recruitment/roleStandard';
import { hasRecruitmentMatchEvidence } from './matchRating';

export const roleChecklistRule = '逐条输出 roleStandardChecklist 数组，每项含 ref、status（达标或待核验）、candidateEvidence。存在 roleStandard.targetLevel 时，任职资格评分和核验问题只使用目标职级的要求及 roleSkills 中的技能。未指定目标职级时，清单覆盖 roleStandard.levels 的全部要求和每项 roleSkills。沿用输入的 ref。仅以候选人材料的明确事实判定达标，依据不全时记待核验。';

export function roleStandardChecklist(standard:RecruitmentRoleStandard, judgments:unknown) {
  const byRef=new Map<string,{status:string;candidateEvidence:string}>();
  if (Array.isArray(judgments)) for (const row of judgments) {
    if (row && typeof row.ref==='string' && typeof row.candidateEvidence==='string') byRef.set(row.ref,row);
  }
  const target = standard.levels.find(level => level.level === standard.targetLevel);
  const criteria=(target ? [target] : standard.levels).flatMap(level=>level.requirements.map(row=>({
    ref:row.ref,level:level.level,dimension:row.dimension,name:row.name || row.dimension,requirement:row.description,expectedEvidence:row.evidence || '',
  })));
  return [...criteria,...standard.roleSkills.map(skill=>({
    ref:skill.ref,level:'',dimension:'岗位技能',name:skill.name,requirement:skill.requiredLevel,expectedEvidence:'',
  }))].map(row=>{
    const proposed=byRef.get(row.ref), candidateEvidence=proposed?.candidateEvidence.trim() || '';
    const status: '达标' | '待核验'=proposed?.status==='达标' && hasRecruitmentMatchEvidence(candidateEvidence) ? '达标' : '待核验';
    return {...row,status,candidateEvidence};
  });
}

export type RoleStandardChecklist = ReturnType<typeof roleStandardChecklist>;
