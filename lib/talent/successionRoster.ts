export const successionGroups = {
  incumbents: "现任人员",
  successors: "成熟人才后备",
  highPotential: "高潜人才",
} as const;
export type SuccessionGroup = keyof typeof successionGroups;
export const successionGroupKeys = Object.keys(successionGroups) as SuccessionGroup[];

export type SuccessionPerson = {
  id: string;
  name: string;
  employeeNo: string;
  position: string;
  department: string;
  isCrossDepartment?: boolean;
  status?: "active" | "employee_inactive_alert";
};

export type SuccessionRoster = Record<SuccessionGroup, SuccessionPerson[]>;

export type SuccessionRosterView = {
  roleId: string;
  version: number;
  roster: SuccessionRoster | null;
  recordedAt: string;
};

export const emptySuccessionRoster = (): SuccessionRoster => ({
  incumbents: [], successors: [], highPotential: [],
});

export function readSuccessionRoster(value: unknown): { roster: SuccessionRoster; recordedAt: string } | null {
  try {
    if (typeof value !== "string") return null;
    const snapshot = JSON.parse(value) as { roster?: SuccessionRoster; recordedAt?: string } | null;
    if (!snapshot?.roster || typeof snapshot.recordedAt !== "string") return null;
    const { roster, recordedAt } = snapshot;
    if (!successionGroupKeys.every(key => Array.isArray(roster[key]) && roster[key].every(
      person => person && typeof person.id === "string" && typeof person.name === "string",
    ))) return null;
    return { roster, recordedAt };
  } catch {
    return null;
  }
}
