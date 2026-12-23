export type WorkSection = "overview" | "todo" | "schedule";
export type WorkRoute = {
  section: WorkSection;
  due: "all" | "today" | "week";
  page: number;
  status: "pending" | "snoozed" | "completed";
  taskId: string;
  projectId?: string;
};

export function readWorkRoute(params: URLSearchParams): WorkRoute {
  const section = params.get("section");
  const due = params.get("due");
  const requestedStatus = params.get("status");
  const status = section === "todo" && (requestedStatus === "snoozed" || requestedStatus === "completed") ? requestedStatus : "pending";
  const page = Number(params.get("page"));
  return {
    section: section === "todo" || section === "schedule" ? section : "overview",
    due: section !== "schedule" && status === "pending" && (due === "today" || due === "week") ? due : "all",
    page: section === "todo" && Number.isSafeInteger(page) && page > 0 ? page : 1,
    status,
    taskId: params.get("task") ?? "",
    projectId: params.get("project") || undefined,
  };
}

export function workHref(route: WorkRoute) {
  const params = new URLSearchParams();
  if (route.section !== "overview") params.set("section", route.section);
  if (route.status !== "pending") params.set("status", route.status);
  if (route.due !== "all" && route.section !== "schedule" && route.status === "pending") params.set("due", route.due);
  if (route.page > 1) params.set("page", String(route.page));
  if (route.taskId) params.set("task", route.taskId);
  else if (route.projectId) params.set("project", route.projectId);
  return "/m/today" + (params.size ? "?" + params : "");
}
