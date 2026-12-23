import type { InboxFilter } from "../../db/operationInbox";
import { inboxPeriodFor } from "../../lib/operations/inboxPeriod";
import type { CapabilityAccess } from "../auth/accessTypes";

export type InboxIdentity = {
  session: { userId: string; username: string; role: string };
  access: Omit<CapabilityAccess, "reason">;
};

export function dashboardBaseline({ session, access }: Partial<InboxIdentity>) {
  return {
    subjectId: session?.userId?.trim(),
    username: session?.username?.toLowerCase(),
    role: session?.role,
    accessState: access?.state,
    canView: access?.canView,
    canCreate: access?.canCreate,
    canEdit: access?.canEdit,
    canDelete: access?.canDelete,
  };
}

export type DashboardBaseline = ReturnType<typeof dashboardBaseline>;

export function matchesDashboardBaseline(dashboard: Partial<InboxIdentity>, baseline: DashboardBaseline) {
  const current = dashboardBaseline(dashboard);
  return current.subjectId === baseline.subjectId
    && current.username === baseline.username
    && current.role === baseline.role
    && current.accessState === baseline.accessState
    && current.canView === baseline.canView
    && current.canCreate === baseline.canCreate
    && current.canEdit === baseline.canEdit
    && current.canDelete === baseline.canDelete;
}

export const inboxOwners = [
  { value: "assigned", label: "分配给我" },
  { value: "created", label: "我创建的" },
  { value: "all", label: "全部授权" },
] as const;
export const inboxStatuses = ["open", "pending", "snoozed", "completed"] as const;
export const inboxStatusLabels = { open: "未完成", pending: "待确认", snoozed: "已延后", completed: "已完成" };

export function inboxView(
  owner: string | null, status: string | null, period: string | null, defaultStatus: "pending" | "open",
): InboxFilter {
  const selectedStatus = inboxStatuses.find(value => value === status) ?? defaultStatus;
  return {
    owner: inboxOwners.find(item => item.value === owner)?.value ?? "all",
    status: selectedStatus,
    period: inboxPeriodFor(selectedStatus, period),
  };
}

export function inboxSortLabel(status: string) {
  return status === "completed" ? "按更新时间从近到远" : "按截止时间从早到晚，同一时间优先显示紧急事项";
}
