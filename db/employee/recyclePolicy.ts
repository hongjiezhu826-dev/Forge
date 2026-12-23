export const EMPLOYEE_RECYCLE_RETENTION_DAYS = 30;

const EMPLOYEE_RECYCLE_RETENTION_MS = EMPLOYEE_RECYCLE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function employeeRecyclePurgeDeadline(deletedAt: string): Date | null {
  const deletedAtMs = Date.parse(deletedAt);
  return Number.isFinite(deletedAtMs) ? new Date(deletedAtMs + EMPLOYEE_RECYCLE_RETENTION_MS) : null;
}

export function isEmployeeRecyclePurgeDue(deletedAt: string, referenceAt: Date = new Date()) {
  const deadline = employeeRecyclePurgeDeadline(deletedAt);
  return Boolean(deadline && referenceAt.valueOf() >= deadline.valueOf());
}
