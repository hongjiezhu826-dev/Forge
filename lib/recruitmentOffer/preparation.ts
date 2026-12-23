import { OFFER_FIELD_KEYS, type FieldKey, type TemplateKind } from './contract';

export type OfferPreparationRequest = { applicationId: string; templateKind: TemplateKind };
export type OfferPreparationField = { key: FieldKey; label: string; available: boolean;
  source: 'approval' | 'recruiter' | 'template' | 'missing'; sourceLabel?: string };
export type OfferPreparationData = {
  templateKind: TemplateKind;
  source: { approvalCode: string; approvalName: string; status: 'ACTIVE' };
  candidate: { name: string; email: string; phone: string };
  fields: OfferPreparationField[];
  missingFields: Array<{ key: FieldKey; label: string; reason: string }>;
  status: 'needs_configuration';
  message: string;
};
export const OFFER_FIELD_LABELS: Record<FieldKey, string> = {
  companyName: '录用公司名称',
  candidateName: '候选人姓名', candidateEmail: '候选人邮箱', positionTitle: '岗位名称', department: '入职部门',
  reportTo: '汇报对象', workLocation: '工作地点', reportAt: '拟入职日期', probationMonths: '试用期（月）',
  probationMonthly: '试用期月薪', regularMonthly: '转正月薪', probationBase: '试用期固定工资',
  probationPerformance: '试用期绩效工资基数', regularBase: '转正固定工资', regularPerformance: '转正绩效工资基数',
  overseasDailyAllowance: '驻外每日津贴', salaryMonths: '薪资月数', contactName: '招聘联系人',
  contactPhone: '招聘联系电话', contactEmail: '招聘联系邮箱',
};
export const RECRUITER_OFFER_FIELDS: readonly FieldKey[] = [
  'companyName',
  'candidateEmail', 'probationMonthly', 'regularMonthly', 'probationBase', 'probationPerformance',
  'regularBase', 'regularPerformance', 'overseasDailyAllowance',
];
const BREAKDOWN: readonly FieldKey[] = ['probationBase', 'probationPerformance', 'regularBase', 'regularPerformance'];
const LABELS: Partial<Record<FieldKey, readonly string[]>> = { candidateName: ['候选人姓名', '员工姓名'], probationBase: ['试用期固定工资','试用期基本工资'], probationPerformance: ['试用期绩效工资基数','试用期绩效工资'], regularBase: ['转正固定工资','转正基本工资'], regularPerformance: ['转正绩效工资基数','转正绩效工资'], probationMonths: ['试用期（月）','试用期月数'] };
const TYPES: Partial<Record<FieldKey, readonly string[]>> = {
  candidateEmail: ['input','email'], probationMonths: ['input','number'], department: ['input', 'department'], reportTo: ['input', 'contact'], workLocation: ['input', 'radioV2'],
  reportAt: ['date', 'dateTime'], contactPhone: ['input', 'telephone'],
};
/** Coverage only: native complex controls are not converted into contract values here. */
export function checkOfferDefinitionCoverage(templateKind: TemplateKind, controls: readonly { id: string; name: string; type: string }[]): Pick<OfferPreparationData, 'fields' | 'missingFields'> {
  const keys = OFFER_FIELD_KEYS.filter(key => templateKind === 'social' ? !['probationMonthly','regularMonthly','salaryMonths'].includes(key) : !BREAKDOWN.includes(key) && key !== 'probationMonths');
  const missingFields: OfferPreparationData['missingFields'] = [];
  const fields = keys.map((key): OfferPreparationField => {
    const label = OFFER_FIELD_LABELS[key];
    if (key === 'probationMonths') return { key, label, available: true, source: 'recruiter', sourceLabel: '招聘确认，默认3个月' };
    if (key === 'workLocation' && templateKind === 'social' && !controls.some(control => control.name.trim() === label)) return { key, label, available: true, source: 'recruiter', sourceLabel: '招聘补填' };
    if (key === 'salaryMonths') return { key, label, available: true, source: 'template', sourceLabel: '固定模板：12薪' };
    const matches = controls.filter(control => (LABELS[key] ?? [label]).includes(control.name.trim()));
    const types = TYPES[key] ?? (RECRUITER_OFFER_FIELDS.includes(key) && key !== 'candidateEmail' ? ['input', 'number', 'amount'] : ['input']);
    if (matches.length === 1 && types.includes(matches[0].type)) {
      return { key, label, available: true, source: 'approval', sourceLabel: matches[0].name };
    }
    if (RECRUITER_OFFER_FIELDS.includes(key)) {
      return { key, label, available: true, source: 'recruiter', sourceLabel: '招聘补填' };
    }
    const reason = matches.length > 1 ? '审批中存在多个同名控件，请明确唯一来源。'
      : matches.length === 1 ? '审批控件类型不符合此字段要求。' : '审批模板尚未配置此字段。';
    missingFields.push({ key, label, reason });
    return { key, label, available: false, source: 'missing' };
  });
  return { fields, missingFields };
}

function controlValueText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.country_code === 'string' && typeof record.national_number === 'string') return `${record.country_code}${record.national_number}`;
  }
  return '';
}

/** Native department controls contain exactly one named department with its Feishu identity. */
export function offerDepartmentValue(control: {type: string; value: unknown} | undefined): string | null {
  if (!control) return null;
  let name: unknown;
  if (control.type === 'input' && typeof control.value === 'string') name = control.value;
  else if (control.type === 'department' && Array.isArray(control.value) && control.value.length === 1) {
    const department = control.value[0];
    if (!department || typeof department !== 'object' || Array.isArray(department) ||
        typeof department.open_id !== 'string' || !/^od-[A-Za-z0-9_-]+$/.test(department.open_id)) return null;
    name = department.name;
  } else return null;
  return typeof name === 'string' && name.trim() && name.length <= 240 && !/[\u0000-\u001f\u007f-\u009f]/.test(name) ? name.trim() : null;
}

/** Prefill contract values from an approved form: unique label+type matches only, string-safe, no identity guessing. */
export function approvalControlValues(controls: readonly { name: string; type: string; value: unknown }[]): Partial<Record<FieldKey, string>> {
  const values: Partial<Record<FieldKey, string>> = {};
  for (const key of OFFER_FIELD_KEYS) {
    if (key === 'salaryMonths') continue;
    const label = OFFER_FIELD_LABELS[key];
    const matches = controls.filter(control => (LABELS[key] ?? [label]).includes(control.name.trim()));
    const types = TYPES[key] ?? (RECRUITER_OFFER_FIELDS.includes(key) && key !== 'candidateEmail' ? ['input', 'number', 'amount'] : ['input']);
    if (matches.length !== 1 || !types.includes(matches[0].type)) continue;
    const text = key === 'department' ? offerDepartmentValue(matches[0]) : controlValueText(matches[0].value);
    if (text) values[key] = text;
  }
  return values;
}
