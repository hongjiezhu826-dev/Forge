export type InboxPeriod = "today" | "week" | "overdue";

export function inboxPeriodFor(status: string, value: string | null): InboxPeriod | undefined {
  if (status === "open" && (value === "today" || value === "overdue")) return value;
  if (status === "pending" && value === "today") return value;
  if ((status === "pending" || status === "completed") && value === "week") return value;
}
