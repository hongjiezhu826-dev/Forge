import { boundedInteger, clip } from "./mappers";
import type { EmployeeRepository } from "./repository";
import type { QualificationProjectionInput } from "./types";

export type EmployeeProjectionDependencies = {
  repository: EmployeeRepository;
  clock: () => Date;
  idFactory: () => string;
};

type QualificationProjection = {
  qualificationMaterials: unknown[];
  idpPlan: Record<string, unknown> | null;
  idpProgress: number;
};

function latest<T>(items: T[], updatedAt: (item: T) => unknown) {
  return [...items].sort((left, right) => String(updatedAt(right) ?? "").localeCompare(String(updatedAt(left) ?? "")))[0];
}

function qualificationProjection(employee: QualificationProjectionInput["employees"][number], input: QualificationProjectionInput): QualificationProjection {
  const plan = latest(input.idps.filter((item) => item.employeeId === employee.id), (item) => item.updatedAt);
  const actions = Array.isArray(plan?.actions) ? plan.actions : [];
  const idpProgress = actions.length ? Math.round(actions.reduce((sum, item) => sum + boundedInteger(item.progress), 0) / actions.length) : 0;
  return {
    qualificationMaterials: Array.isArray(employee.materials) ? employee.materials.slice(0, 80) : [],
    idpPlan: plan ? { ...plan, progress: idpProgress } as Record<string, unknown> : null,
    idpProgress,
  };
}

export async function syncHiredCandidateToEmployee(dependencies: EmployeeProjectionDependencies, applicationId: string, updatedAt: string, hireDate?: string): Promise<string | null> {
  const stableApplicationId = clip(applicationId, 80);
  if (!stableApplicationId) return null;
  const now = clip(updatedAt, 64) || dependencies.clock().toISOString();
  const result = await dependencies.repository.apply({ type: "sync-hired-candidate", input: { applicationId: stableApplicationId, updatedAt: now, now, hireDate: clip(hireDate, 10) } });
  const employeeId = result?.employeeId;
  return typeof employeeId === "string" && employeeId ? employeeId : null;
}

export async function syncQualificationWorkspaceToEmployees(dependencies: EmployeeProjectionDependencies, workspace: QualificationProjectionInput, actorUsername: string) {
  let updated = 0; let skippedUnlinked = 0; let skippedDeleted = 0;
  const actor = `qualification-sync:${clip(actorUsername, 80) || "system"}`;
  for (const qualificationEmployee of workspace.employees) {
    const employeeId = clip(qualificationEmployee.employeeRecordId, 80);
    if (!employeeId) { skippedUnlinked += 1; continue; }
    const result = await dependencies.repository.apply({ type: "sync-qualification", input: { employeeId, actorUsername: actor, now: dependencies.clock().toISOString(), projection: qualificationProjection(qualificationEmployee, workspace) } });
    updated += Number(result?.updated ?? 0); skippedUnlinked += Number(result?.skippedUnlinked ?? 0); skippedDeleted += Number(result?.skippedDeleted ?? 0);
  }
  return { updated, skippedUnlinked, skippedDeleted };
}
