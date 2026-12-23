export type RosterDepartment = { id: string; name: string; center: string };
export type RosterPerson = {
  id: string;
  employeeId?: string;
  employeeNo: string;
  name: string;
  department: string;
  position: string;
  hireDate: string;
  suggestedDepartmentId: string;
  canVerifyIdentity: boolean;
  conflict: boolean;
  pendingMasters?: Array<{ id: string; employeeNo: string; departmentId: string; position: string; hireDate: string }>;
};
export type RosterIntakeView = {
  people: RosterPerson[];
  departments: RosterDepartment[];
  updatedAt: number | null;
  expired: boolean;
};
export type RosterAccountReview = {
  kind: "split-accounts" | "role-conflict";
  roles: Array<"manager" | "approver">;
  webAccount?: {name:string; username:string; isPlatform:boolean; isOwn:boolean};
  businessAccount?: {name:string};
  canUseBusinessAccount?: boolean;
};
export type PreparedRosterEmployee = {
  employeeId: string;
  linked: boolean;
  linkedUserId?: string;
  review?: RosterAccountReview;
  message: string;
};
