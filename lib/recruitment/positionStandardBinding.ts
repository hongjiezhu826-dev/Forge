export type PositionStandardBinding = {
  roleStandardMode?: "standard" | "custom";
  roleStandardId?: string;
  roleStandardVersion?: string;
  targetLevel?: string;
};

export type AvailableRecruitmentRoleStandard = Readonly<{
  id: string;
  version: string;
  position: string;
  jobFamily: string;
  orgPositionId: string;
  centerId: string;
  centerName: string;
  departmentId: string;
  departmentName: string;
  levels: readonly Readonly<{ level: string; summary: string; requirementCount: number; dimensions: readonly string[] }>[];
}>;

export function positionStandardBinding(profile: Record<string, unknown>): PositionStandardBinding {
  const { roleStandardMode, roleStandardId, roleStandardVersion, targetLevel } = profile;
  if (roleStandardMode === "custom") return { roleStandardMode };
  return {
    ...(roleStandardMode === "standard" && { roleStandardMode }),
    ...(typeof roleStandardId === "string" && { roleStandardId }),
    ...(typeof roleStandardVersion === "string" && { roleStandardVersion }),
    ...(typeof targetLevel === "string" && { targetLevel }),
  };
}

export function withoutPositionStandardBinding(profile: Record<string, unknown>) {
  const content = { ...profile };
  delete content.roleStandardMode;
  delete content.roleStandardId;
  delete content.roleStandardVersion;
  delete content.targetLevel;
  return content;
}
