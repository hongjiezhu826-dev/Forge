// Legacy review links use these labels for their saved task routes.
export type SuccessionTask = "nomination" | "evidence" | "development" | "willingness";
export const successionTasks: Record<SuccessionTask,string> = {
  nomination: "提名继任人选", willingness: "核实接任意愿", evidence: "盘点依据", development: "发展行动",
};
export const isSuccessionTask = (value: string | undefined | null): value is SuccessionTask =>
  value === "nomination" || value === "evidence" || value === "development" || value === "willingness";
