import { tenantFetch } from "./tenantFetch";

export type WorkItemChange = { id: string; expectedVersion: number } & (
  | { status: "completed" }
  | { status: "snoozed"; dueAt: string; snoozedUntil: string; changeNote: string }
  | { assignedTo: string; changeNote: string }
);

export type WorkItemEdit = {
  id: string; expectedVersion: number; title: string; detail: string; dueAt: string; changeNote: string;
};

export type WorkItemIssue = {
  kind: "denied" | "conflict" | "unknown" | "failed";
  message: string;
};
type Result = { kind: "saved" | "verified" } | WorkItemIssue;
type RecordState = { id: string; version: number; title: string; detail: string; assignedTo: string; status: string; dueAt: string };

const conflict: WorkItemIssue = { kind: "conflict", message: "事项已被更新，请核对后重试。" };
const denied: WorkItemIssue = { kind: "denied", message: "当前没有办理权限，请刷新事项。" };
const uncertain: WorkItemIssue = { kind: "unknown", message: "尚未确认保存结果，请联网后核对状态。" };

function matches(item: RecordState, change: WorkItemChange | WorkItemEdit) {
  if ("title" in change) return item.title === change.title && item.detail === change.detail && item.dueAt === change.dueAt;
  if ("assignedTo" in change) return item.assignedTo === change.assignedTo;
  return item.status === change.status && (change.status !== "snoozed" || item.dueAt === change.dueAt);
}

// A lost response does not mean the write failed. A4's authorized focus lookup also finds moved rows.
export async function checkWorkItemChange(change: WorkItemChange | WorkItemEdit): Promise<Result> {
  const params = new URLSearchParams({ tab: "inbox", owner: "assigned", status: "pending", focus: change.id });
  let data: { workItems: RecordState[]; focusedWorkItem: RecordState | null; access: { canEdit: boolean } };
  try {
    const response = await tenantFetch(`/api/operations?${params}`, { cache: "no-store" });
    if ([401, 403, 404, 409].includes(response.status)) return denied;
    if (!response.ok) return uncertain;
    data = await response.json();
  } catch {
    return uncertain;
  }
  const item = data.workItems.find(row => row.id === change.id) ?? data.focusedWorkItem;
  if (!item || item.id !== change.id || !data.access.canEdit) return denied;
  if (item.version === change.expectedVersion) {
    return { kind: "failed", message: "已核对，事项尚未变更，可以重新提交。" };
  }
  return item.version > change.expectedVersion && matches(item, change) ? { kind: "verified" } : conflict;
}

export async function submitWorkItemChange(change: WorkItemChange | WorkItemEdit): Promise<Result> {
  let response: Response;
  let data: { updated?: boolean; code?: string; error?: string };
  try {
    response = await tenantFetch("/api/operations", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "work-item", ...change }),
    });
    if ([401, 403, 404].includes(response.status)) return denied;
    if (response.status >= 500) return checkWorkItemChange(change);
    data = await response.json();
  } catch {
    return checkWorkItemChange(change);
  }
  if (data.code === "ACCOUNT_GROUP_CONTEXT_CHANGED") return denied;
  if (response.status === 409) return conflict;
  if (!response.ok) return { kind: "failed", message: data.error || "操作未完成，请核对后重试。" };
  return data.updated === true ? { kind: "saved" } : checkWorkItemChange(change);
}
