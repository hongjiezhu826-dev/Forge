const salaryFields = new Set([
  "currentSalary", "fixedSalary", "performanceSalary", "salaryCurrency", "salaryStandard", "hasCommission",
  "currentSalaryYuan", "fixedSalaryYuan", "performanceSalaryYuan",
  "current_salary", "fixed_salary", "performance_salary", "salary_currency", "salary_standard", "has_commission",
]);

export function isEmployeeSalaryField(key: string) {
  return salaryFields.has(key);
}

export function includesEmployeeSalary(fields: object) {
  return Object.keys(fields).some(isEmployeeSalaryField);
}

export function withoutEmployeeSalary<T extends object>(fields: T) {
  const visible = { ...fields };
  for (const key of Object.keys(visible)) {
    if (isEmployeeSalaryField(key)) Reflect.deleteProperty(visible, key);
  }
  return visible;
}
