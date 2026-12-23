export const OFFER_FIELD_KEYS = [
  'companyName',
  'candidateName', 'candidateEmail', 'positionTitle', 'department', 'reportTo', 'workLocation',
  'reportAt', 'probationMonths', 'probationMonthly', 'regularMonthly', 'probationBase', 'probationPerformance',
  'regularBase', 'regularPerformance', 'overseasDailyAllowance', 'salaryMonths',
  'contactName', 'contactPhone', 'contactEmail',
] as const;
export type FieldKey = typeof OFFER_FIELD_KEYS[number];
export type TemplateKind = 'social' | 'campus';
export type OfferFieldMapping = Record<FieldKey, string>;
export type ApprovalFormField = Readonly<{ id: string; name: string; type: string; value: unknown }>;
export type OfferContract = Readonly<{
  templateKind: TemplateKind;
  values: Readonly<Partial<Record<FieldKey, string>>>;
  probationMonths: string;
  contractYears: '3';
}>;
export type OfferContractIssue = Readonly<{ field: string; code:
  'invalid_template' | 'unknown_field' | 'duplicate_mapping' | 'duplicate_widget' |
  'missing_mapping' | 'unknown_widget' | 'missing_value' | 'complex_value' | 'invalid_value' }>;
export class OfferContractValidationError extends Error {
  readonly missingFields: readonly FieldKey[];
  constructor(readonly issues: readonly OfferContractIssue[]) {
    super('审批表单缺少有效的 Offer 字段，请检查控件映射和审批内容。');
    this.name = 'OfferContractValidationError';
    this.missingFields = [...new Set(issues.map(issue => issue.field).filter((key): key is FieldKey =>
      OFFER_FIELD_KEYS.includes(key as FieldKey)))];
  }
}
const MONEY = new Set<FieldKey>(['probationMonthly', 'regularMonthly', 'probationBase',
  'probationPerformance', 'regularBase', 'regularPerformance', 'overseasDailyAllowance']);
const BREAKDOWN: readonly FieldKey[] = ['probationBase', 'probationPerformance', 'regularBase', 'regularPerformance'];
const COMMON: readonly FieldKey[] = OFFER_FIELD_KEYS.filter(key => key !== 'probationMonths' && !BREAKDOWN.includes(key));

function validReportDate(value: string): boolean {
  const parts = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|([+-])(\d{2}):(\d{2}))?)?$/.exec(value);
  if (!parts) return false;
  const [, yearText, monthText, dayText, hour, minute, second, , offsetHour, offsetMinute] = parts;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] &&
    (hour === undefined || Number(hour) <= 23 && Number(minute) <= 59 && Number(second ?? 0) <= 59) &&
    (offsetHour === undefined || Number(offsetHour) <= 14 && Number(offsetMinute) <= 59 && (Number(offsetHour) < 14 || Number(offsetMinute) === 0));
}

/** Only explicit widget IDs supply values; names, descriptions and AI output are never fallbacks. */
export function buildOfferContract(input: {
  templateKind: TemplateKind; fields: readonly ApprovalFormField[]; mapping: OfferFieldMapping;
}): OfferContract {
  const issues: OfferContractIssue[] = [];
  if (input.templateKind !== 'social' && input.templateKind !== 'campus') {
    throw new OfferContractValidationError([{ field: 'templateKind', code: 'invalid_template' }]);
  }
  const required = new Set<FieldKey>([...COMMON.filter(key => input.templateKind !== 'social' || !['probationMonthly', 'regularMonthly', 'salaryMonths'].includes(key)), ...(input.templateKind === 'social' ? BREAKDOWN : [])]);
  const widgets = new Map<string, ApprovalFormField>();
  const duplicates = new Set<string>();
  for (const field of input.fields) {
    if (widgets.has(field.id)) duplicates.add(field.id);
    widgets.set(field.id, field);
  }
  const used = new Map<string, string>();
  for (const [key, id] of Object.entries(input.mapping)) {
    if (!OFFER_FIELD_KEYS.includes(key as FieldKey)) issues.push({ field: key, code: 'unknown_field' });
    if (typeof id !== 'string' || !id.trim()) continue;
    if (used.has(id)) {
      issues.push({ field: key, code: 'duplicate_mapping' }, { field: used.get(id)!, code: 'duplicate_mapping' });
    }
    used.set(id, key);
  }
  const values: Partial<Record<FieldKey, string>> = {};
  for (const key of OFFER_FIELD_KEYS) {
    const id = input.mapping[key];
    if (typeof id !== 'string' || !id.trim()) {
      if (required.has(key)) issues.push({ field: key, code: 'missing_mapping' });
      continue;
    }
    if (duplicates.has(id)) { issues.push({ field: key, code: 'duplicate_widget' }); continue; }
    const widget = widgets.get(id);
    if (!widget) { issues.push({ field: key, code: 'unknown_widget' }); continue; }
    const raw = widget.value;
    if (raw === null || raw === undefined || typeof raw === 'string' && !raw.trim()) {
      issues.push({ field: key, code: 'missing_value' }); continue;
    }
    if (typeof raw !== 'string' && typeof raw !== 'number') {
      issues.push({ field: key, code: 'complex_value' }); continue;
    }
    // Numeric JSON values beyond the safe integer range have already lost precision.
    if (typeof raw === 'number' && (!Number.isFinite(raw) || Math.abs(raw) > Number.MAX_SAFE_INTEGER)) {
      issues.push({ field: key, code: 'invalid_value' }); continue;
    }
    const text = String(raw);
    if (text.length > 1000 || [...text].some(character => character.charCodeAt(0) < 32 ||
      character.charCodeAt(0) >= 127 && character.charCodeAt(0) <= 159)) {
      issues.push({ field: key, code: 'invalid_value' }); continue;
    }
    let value = text.trim();
    if (MONEY.has(key)) {
      if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) { issues.push({ field: key, code: 'invalid_value' }); continue; }
      const [whole, decimal = ''] = value.split('.');
      value = `${whole.replace(/^0+(?=\d)/, '')}.${decimal.padEnd(2, '0')}`;
    } else if (key === 'probationMonths') {
      if (!/^[0-6]$/.test(value) || input.templateKind === 'campus' && value !== '3') { issues.push({ field: key, code: 'invalid_value' }); continue; }
    } else if (key === 'salaryMonths') {
      if (!/^\d+$/.test(value) || /^0+$/.test(value)) { issues.push({ field: key, code: 'invalid_value' }); continue; }
      value = value.replace(/^0+(?=\d)/, '');
    } else if ((key === 'candidateEmail' || key === 'contactEmail') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      issues.push({ field: key, code: 'invalid_value' }); continue;
    } else if (key === 'reportAt' && (!validReportDate(value) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}/.test(value))) {
      issues.push({ field: key, code: 'invalid_value' }); continue;
    }
    values[key] = value;
  }
  // Duplicate unmapped controls also make the source ambiguous.
  for (const id of duplicates) if (!used.has(id)) issues.push({ field: id, code: 'duplicate_widget' });
  if (input.templateKind === 'social') {
    const cents = (value: string) => BigInt(value.replace('.', ''));
    for (const [total, base, performance] of [
      ['probationMonthly', 'probationBase', 'probationPerformance'],
      ['regularMonthly', 'regularBase', 'regularPerformance'],
    ] as const) {
      const totalValue = values[total], baseValue = values[base], performanceValue = values[performance];
      if (totalValue && baseValue && performanceValue && cents(totalValue) !== cents(baseValue) + cents(performanceValue)) {
        issues.push({ field: total, code: 'invalid_value' });
      }
    }
  }
  if (input.templateKind === 'social' && values.probationMonths === undefined) values.probationMonths = '3';
  if (issues.length) throw new OfferContractValidationError(issues);
  return Object.freeze({ templateKind: input.templateKind, values: Object.freeze(values), probationMonths: values.probationMonths ?? '3', contractYears: '3' });
}
