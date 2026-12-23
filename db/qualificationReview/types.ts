export type WorkflowRole = "owner" | "hrbp" | "department_manager";

export type AccountRow = {
  id: string;
  username: string;
  role: string;
  display_name: string;
  status: string;
};

export type CaseRow = Record<string, unknown>;

export type AssignmentRow = Record<string, unknown>;
