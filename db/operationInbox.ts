import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { inboxPeriodFor, type InboxPeriod } from "../lib/operations/inboxPeriod";
import { businessDate, businessWeek } from "../app/projects/taskDeadline";
import { ordinaryTaskPredicate } from "../lib/feishu/taskPolicy";
import { taskDeadlineUtcSql } from "./taskDeadline";

export type InboxFilter = {
  owner: "assigned" | "created" | "all";
  status: "pending" | "snoozed" | "completed" | "open";
  period?: InboxPeriod;
};

// Requests without a filter keep the mixed-status preview.
export function inboxFilter(params: URLSearchParams): InboxFilter | undefined {
  if (!params.has("owner") && !params.has("status") && !params.has("period")) return;
  const owner = params.get("owner") ?? "all";
  const status = params.get("status") ?? "pending";
  if (owner !== "assigned" && owner !== "created" && owner !== "all") throw expectedHttpError("invalid_request");
  if (status !== "pending" && status !== "snoozed" && status !== "completed" && status !== "open") throw expectedHttpError("invalid_request");
  if (!params.has("period")) return { owner, status };
  const period = inboxPeriodFor(status, params.get("period"));
  if (!period) throw expectedHttpError("invalid_request");
  return { owner, status, period };
}

type Row = Record<string, unknown>;
type Position = InboxFilter & { at: string; priority: number; id: string };
type Read = (sql: string, bindings: unknown[]) => Promise<Row[]>;

export function inboxStatusClause(status: InboxFilter["status"]) {
  return status === "open"
    ? { sql: "a.status IN ('pending','snoozed')", bindings: [] }
    : { sql: "a.status=?", bindings: [status] };
}

export function inboxOwnerClause(owner: InboxFilter["owner"]) {
  if (owner === "all") return "";
  const column = owner === "assigned" ? "assigned_to" : "created_by";
  return `AND lower(a.${column})=lower((SELECT username FROM actor))`;
}

function expiredCursor() {
  return new DomainError({
    code: "INBOX_CURSOR_EXPIRED", status: 409, reasonCode: "inbox_cursor_expired",
    publicMessage: "待办分页位置已失效，请从第一页查看。",
  });
}

function parsePosition(cursor: string, filter: InboxFilter): Position {
  let position: Position;
  try {
    position = JSON.parse(decodeURIComponent(cursor));
  } catch {
    throw expiredCursor();
  }
  if (position?.owner !== filter.owner || position.status !== filter.status || position.period !== filter.period ||
      typeof position.at !== "string" || !Number.isInteger(position.priority) ||
      typeof position.id !== "string" || !position.id) throw expiredCursor();
  return position;
}

// '~' sorts after every valid date.
const deadlineOrder = `COALESCE(${taskDeadlineUtcSql}, '~')`;
const priorityOrder = "CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END";

function timeRange({ status, period }: InboxFilter) {
  if (!period) return { sql: "", bindings: [] };
  const now = new Date();
  if (period === "overdue") return { sql: "sort_at < ?", bindings: [now.toISOString()] };
  const today = businessDate(now);
  const week = businessWeek(today);
  if (status === "completed") {
    return {
      sql: "strftime('%Y-%m-%dT%H:%M:%fZ',completed_at) BETWEEN ? AND ?",
      bindings: [new Date(week.start + "T00:00:00+08:00").toISOString(), now.toISOString()],
    };
  }
  const end = period === "today" ? today : week.end;
  return {
    sql: "sort_at BETWEEN ? AND ?",
    bindings: [new Date(today + "T00:00:00+08:00").toISOString(), new Date(end + "T23:59:59.999+08:00").toISOString()],
  };
}

export async function readInboxPage(
  read: Read, sources: string, bindings: unknown[], filter: InboxFilter, cursor: string, limit: number,
) {
  const { owner, status, period } = filter;
  const range = timeRange(filter);
  const match = inboxStatusClause(status);
  const completed = status === "completed";
  const direction = completed ? "DESC" : "ASC";
  const position = cursor ? parsePosition(cursor, filter) : null;
  // Include the anchor in the result so a moved, deleted or now inaccessible anchor invalidates this page.
  const boundary = position ? `(sort_at,sort_priority,id) ${completed ? "<=" : ">="} (?,?,?)` : "";
  const conditions = [range.sql, boundary].filter(Boolean).join(" AND ");
  const take = limit + 1 + (position ? 1 : 0);
  const rows = await read(`, ranked AS (
      SELECT a.*, CASE WHEN ${ordinaryTaskPredicate} THEN 1 ELSE 0 END AS can_complete_here,
        ${completed ? "updated_at" : deadlineOrder} AS sort_at,
        ${completed ? "0" : priorityOrder} AS sort_priority
      FROM (${sources}) a
      WHERE ${match.sql} ${inboxOwnerClause(owner)} AND trim(id)<>'' AND trim(title)<>''
    )
    SELECT * FROM ranked ${conditions && "WHERE " + conditions}
    ORDER BY sort_at ${direction},sort_priority ${direction},id ${direction} LIMIT ?`,
    [...bindings, ...match.bindings, ...range.bindings, ...(position ? [position.at, position.priority, position.id] : []), take]);

  if (position) {
    const anchor = rows.shift();
    if (anchor?.id !== position.id || anchor.sort_at !== position.at || anchor.sort_priority !== position.priority || !rows.length) {
      throw expiredCursor();
    }
  }
  const hasMore = rows.length > limit;
  if (hasMore) rows.pop();
  const last = rows.at(-1);
  const nextCursor = hasMore && last ? encodeURIComponent(JSON.stringify({
    owner, status, period, at: last.sort_at, priority: last.sort_priority, id: last.id,
  })) : "";
  for (const row of rows) {
    delete row.sort_at;
    delete row.sort_priority;
  }
  return { rows, page: { hasMore, nextCursor, limit } };
}
