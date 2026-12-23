import type { ProjectAction } from "../../app/projects/projectHubTypes";

export function summarizeProjectProgress(actions: readonly Pick<ProjectAction, "progress" | "status">[]) {
  let sum = 0;
  let completed = 0;
  for (const action of actions) {
    sum += action.progress;
    if (action.status === "done") completed++;
  }
  const total = actions.length;
  return { average: total ? Math.round(sum / total) : null, completed, total };
}
