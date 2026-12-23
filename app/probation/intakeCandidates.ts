import type {CaseOptions, ProbationIntake} from "../../lib/probation/types";

export type IntakeTarget = {employeeId:string; recruitmentIntake?: ProbationIntake};
export type IntakeRow = IntakeTarget & Pick<CaseOptions["employees"][number],"name"|"employeeNo"|"department"|"position"|"hireDate"|"employeeUserId"> & {key:string};

export function intakeCandidates(employees: CaseOptions["employees"]): IntakeRow[] {
  return employees.map(employee => ({ ...employee, key: employee.id, employeeId: employee.id }))
    .sort((a, b) => (a.hireDate || "9999").localeCompare(b.hireDate || "9999") || a.name.localeCompare(b.name, "zh-CN"));
}
