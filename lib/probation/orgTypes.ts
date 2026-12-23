export type ProbationOrganizationDepartment = {
  id: string;
  parentId: string;
  name: string;
  leaderName: string;
};

export type ProbationOrganizationPerson = {
  id: string;
  name: string;
  departmentIds: string[];
  localUserId: string | null;
};

export type ProbationOrganizationData = {
  available: boolean;
  stale?: boolean;
  lastObservedAt?: number;
  /** UTC epoch seconds of the last complete, authorized directory snapshot. */
  observedAt: number | null;
  departments: ProbationOrganizationDepartment[];
  people: ProbationOrganizationPerson[];
  directManagerId: string | null;
  employeeLocalUserId?: string | null;
  employeeLocalUserIds?: string[];
};
