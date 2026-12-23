import type { CaseSummary } from "./types";

export type ProbationTrashItem = Pick<
  CaseSummary,
  "id" | "employeeName" | "employeeNo" | "endsOn" | "revision"
> & {
  deletedAt: string;
  deletedByName: string;
  deleteReason?: string;
};

export type ProbationTrashList = {
  items: ProbationTrashItem[];
  total: number;
  clearSnapshot: string;
  clearableCount: number;
  retainedCount: number;
};

export type ProbationTrashResult = Pick<CaseSummary, "id" | "revision">;
export type ProbationTrashClearResult = { deletedCount:number; retainedCount:number; cleanupPending:boolean };
