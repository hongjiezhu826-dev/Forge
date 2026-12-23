import type { Overview } from "../../db/talentMap/overview";

type Role = Overview["roles"][number];
export type Risk = "high" | "warn" | "ok" | "unknown";
export const riskLabels: Record<Risk, string> = {high:"暂无继任者", warn:"暂无成熟后备", ok:"已有成熟后备", unknown:"待盘点"};

export function roleRisk(role: Role): Risk {
  const roster = role.successionRoster;
  if (!roster) return "unknown";
  if (!roster.successors && !roster.highPotential) return "high";
  return roster.successors ? "ok" : "warn";
}

export const rosterViewLabels = {
  all: "已定义关键岗位",
  "no-successors": "无继任者岗位",
  mature: "成熟后备覆盖率",
  "high-potential": "高潜人才",
} as const;
export type RosterView = keyof typeof rosterViewLabels;
export type HighPotentialEmployee = { id: string; name: string; employeeNo: string; roles: Role[] };

export function successionLists(roles: Role[]) {
  const noSuccessors: Role[] = [], mature: Role[] = [];
  const employees = new Map<string, HighPotentialEmployee>();
  for (const role of roles) {
    const risk = roleRisk(role);
    if (risk === "high") noSuccessors.push(role);
    if (risk === "ok") mature.push(role);
    for (const person of role.successionHighPotential ?? []) {
      const existing = employees.get(person.id);
      if (existing) existing.roles.push(role);
      else employees.set(person.id, { ...person, roles: [role] });
    }
  }
  return { all: roles, "no-successors": noSuccessors, mature, "high-potential": [...employees.values()] };
}
export type SuccessionLists = ReturnType<typeof successionLists>;
