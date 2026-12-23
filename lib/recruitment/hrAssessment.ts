export const HR_ASSESSMENT_FIELDS = [
  { key:'basicSituation',label:'基本情况' }, { key:'strengths',label:'个人优势' },
  { key:'stability',label:'稳定性' }, { key:'successfulProjects',label:'过往成功项目' },
  { key:'overallAbility',label:'综合能力' }, { key:'weaknessesAndRisks',label:'个人劣势与风险点' },
] as const;
export const HR_ASSESSMENT_MAX_LENGTH = 8000;
export type HrAssessment = Record<typeof HR_ASSESSMENT_FIELDS[number]['key'],string>;
export function parseHrAssessment(value: unknown): HrAssessment | null {
  if(!value || typeof value !== 'object' || Array.isArray(value))return null;
  const object=value as Record<string,unknown>, result={} as HrAssessment;
  for(const {key} of HR_ASSESSMENT_FIELDS){const field=object[key];if(typeof field !== 'string' || !field.trim() || field.length>HR_ASSESSMENT_MAX_LENGTH)return null;result[key]=field.trim();}
  return result;
}
export function hasCompleteHrAssessment(value: unknown): boolean {return Boolean(parseHrAssessment(value));}
export function isHrInterview(value: object): boolean {
  const row=value as Record<string,unknown>;
  return Number(row.roundNumber ?? row.round_number)===1 && (row.interviewType==='hr' || row.interview_type==='hr' || row.roundName==='HR面' || row.title==='HR面');
}
