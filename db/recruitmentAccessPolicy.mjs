function normalizedLabel(value) {
  return String(value ?? "").normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("zh-CN");
}

export function exactManagedDepartment(scopes, businessUnit, department) {
  const expectedBusinessUnit = normalizedLabel(businessUnit);
  const expectedDepartment = normalizedLabel(department);
  if (!expectedBusinessUnit || !expectedDepartment || !Array.isArray(scopes)) return false;
  return scopes.some((scope) => normalizedLabel(scope?.business_unit ?? scope?.businessUnit) === expectedBusinessUnit
    && normalizedLabel(scope?.department) === expectedDepartment);
}
