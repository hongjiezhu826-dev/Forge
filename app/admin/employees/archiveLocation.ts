import type { EmployeeReviewLocation } from "../../../db/talentMap/internalTypes";

export function employeeArchiveHref(employeeId: string, search = "", page?: number) {
  const query = new URLSearchParams({ employeeId });
  if (search) query.set("q", search);
  if (page && Number.isSafeInteger(page) && page > 0) query.set("page", String(page));
  return "/admin/employees?" + query;
}

export function employeeReviewHref(record: EmployeeReviewLocation, search: string, page: number) {
  const query = new URLSearchParams({
    tab: "internal", view: "internal", roleId: record.roleId, periodId: record.periodId,
    employeeId: record.employeeId, from: "employees", archivePage: String(page),
  });
  if (search) query.set("archiveQ", search);
  return "/talent-map?" + query;
}
