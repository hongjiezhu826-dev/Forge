export const BUSINESS_TIME_ZONE = "Asia/Shanghai";
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const clockFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: BUSINESS_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function businessClock(at: number) {
  return clockFormat.format(at);
}

export function businessDate(now = new Date()) {
  return dayFormat.format(now);
}

export function offsetDay(day: string, offset: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function businessWeek(day: string) {
  const start = offsetDay(day, -((new Date(day).getUTCDay() + 6) % 7));
  return { start, end: offsetDay(start, 6) };
}

// A calendar date sorts at the end of the Shanghai business day. Never infer a device time zone.
export function deadlineTime(due: string | undefined) {
  if (!due || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/u.test(due)) return null;
  const day = due.slice(0, 10);
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  const at = Date.parse(due === day ? `${day}T23:59:59.999+08:00` : due);
  return Number.isFinite(at) ? at : null;
}

function overdueAt(at: number | null, status: string, now: Date) {
  return at !== null && now.getTime() > at && !["done", "completed", "archived", "canceled", "rejected"].includes(status);
}

export function businessDateLabel(day: string, today: string) {
  const [year, month, date] = day.split("-");
  const prefix = year === today.slice(0, 4) ? "" : `${year}年`;
  return `${prefix}${Number(month)}月${Number(date)}日`;
}

export function taskDeadline(due: string | undefined, status: string, now = new Date()) {
  const at = deadlineTime(due);
  if (at === null) return { at, day: "", label: due ? "日期待核实" : "未设截止日", overdue: false };
  const day = businessDate(new Date(at));
  const clock = due === day ? "" : ` ${businessClock(at)}`;
  return { at, day, label: businessDateLabel(day, businessDate(now)) + clock, overdue: overdueAt(at, status, now) };
}

export function isCurrentTaskOverdue(due: string, status: string, now = new Date()) {
  return overdueAt(deadlineTime(due), status, now);
}

export function currentTaskDeadlineTone(due: string, status: string, now = new Date()) {
  return isCurrentTaskOverdue(due, status, now) ? "danger" : "neutral";
}
