import type { RosterAccountReview, RosterDepartment } from "../../../lib/probation/rosterTypes";
import type { GoalVersion } from "../../../lib/probation/types";

export type Source = {
  source_id: string;
  employee_no: string;
  name: string;
  aliases_json: string;
  department_path: string;
  center_label: string;
  department_label: string;
  position: string;
  hire_date: string;
  web_app: string;
  hr_app: string;
  tenant_key: string;
  web_open_id: string;
  hr_open_id: string;
  union_id: string;
  observed_at: number;
  conflict: number;
};
export type Employee = {
  id: string;
  employee_no: string;
  name: string;
  center_id: string;
  department_id: string;
  position: string;
  employment_status: string;
  status: string;
  deleted_at: string;
  version: number;
};
export type Dept = RosterDepartment & { centerId: string };

export type RosterAccountResult =
  | {kind:"linked";userId:string}
  | {kind:"review";review:RosterAccountReview}
  | {kind:"unverified"};
type AccountWritePlan = {kind:"ready";userId:string;binding:number;checks:D1PreparedStatement[];statements:D1PreparedStatement[]};
export type GoalRecipientPlan = AccountWritePlan & {snapshot:NonNullable<GoalVersion["feishuRecipient"]>};
export type AccountPlan = AccountWritePlan | Exclude<RosterAccountResult,{kind:"linked"}>;
