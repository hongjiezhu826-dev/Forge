import { compensationDomainError } from './validation';

export const COMPENSATION_SALARY_BASIS_VERSION = 'monthly-current-or-components/v1';
export type CompensationSalarySource = 'current_salary' | 'fixed_plus_performance';
export type CompensationSalaryFields = {
  currentSalaryCents: number | null;
  fixedSalaryCents?: number | null;
  performanceSalaryCents?: number | null;
};
export type CompensationSalaryResolution = {
  amountCents: number | null;
  source: CompensationSalarySource | null;
  reason: 'missing_components' | 'invalid_current_salary' | 'invalid_components' | 'unsafe_total' | null;
};

function safeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Employee monetary fields are monthly integer cents; commission has no recorded amount. */
export function resolveCompensationSalary(employee: CompensationSalaryFields): CompensationSalaryResolution {
  if (employee.currentSalaryCents !== null && employee.currentSalaryCents !== undefined) {
    return safeAmount(employee.currentSalaryCents)
      ? { amountCents: employee.currentSalaryCents, source: 'current_salary', reason: null }
      : { amountCents: null, source: null, reason: 'invalid_current_salary' };
  }
  const { fixedSalaryCents, performanceSalaryCents } = employee;
  if (fixedSalaryCents == null || performanceSalaryCents == null) {
    return { amountCents: null, source: null, reason: 'missing_components' };
  }
  if (!safeAmount(fixedSalaryCents) || !safeAmount(performanceSalaryCents)) {
    return { amountCents: null, source: null, reason: 'invalid_components' };
  }
  const amountCents = fixedSalaryCents + performanceSalaryCents;
  return safeAmount(amountCents)
    ? { amountCents, source: 'fixed_plus_performance', reason: null }
    : { amountCents: null, source: null, reason: 'unsafe_total' };
}

export function readSnapshotSalary(schemaVersion: string, fields: Record<string, unknown>): number | null {
  if (schemaVersion === 'compensation-run-snapshot/v1') {
    return safeAmount(fields.currentSalaryCents) ? fields.currentSalaryCents : null;
  }
  if (schemaVersion === 'compensation-run-snapshot/v2') {
    const resolution = resolveCompensationSalary(fields as CompensationSalaryFields);
    if (fields.analysisSalaryCents === resolution.amountCents && fields.analysisSalarySource === resolution.source) {
      return resolution.amountCents;
    }
  }
  throw compensationDomainError('COMPENSATION_SNAPSHOT_SALARY_INVALID', {
    status: 409, publicMessage: '归档薪酬口径与金额不一致，无法恢复结果。',
  });
}
