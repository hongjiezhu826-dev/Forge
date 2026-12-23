import type { AccountGroupContext } from "../accountGroupTypes";

export type RecruitmentAccountRole =
  | "owner"
  | "site_admin"
  | "hrvp"
  | "hr_specialist"
  | "recruitment_specialist"
  | "compensation_performance"
  | "department_manager"
  | "hrbp"
  | "admin"
  | "member"
  | "visitor";

export type RecruitmentActor = {
  accountGroup?: AccountGroupContext;
  userId?: string;
  username: string;
  displayName?: string;
  role: RecruitmentAccountRole;
};
