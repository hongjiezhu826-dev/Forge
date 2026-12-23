export const reportFields = [
  { key: "results", label: "阶段结果", hint: "写明本周完成的事项、解决的岗位或业务问题，附上可核对的交付结果或链接。", required: true },
  { key: "findings", label: "了解了什么", hint: "从哪位业务经理、哪项任务或哪组经营数据了解到新事实？写明初步判断及其依据。", required: false },
  { key: "agreements", label: "已达成的共识", hint: "谁确认了什么，下一位由谁接手？仍有分歧的事项请单独列出。", required: false },
  { key: "nextWeek", label: "下周交付", hint: "写明牵头人、所需材料、目标交付日期和验收人。", required: true },
  { key: "support", label: "需要决策或支持", hint: "写明具体问题、备选方案、你的建议和最迟决策时间。信息不足时，列出需要补充核实的事实。", required: false },
] as const;

export const reportNotes = [
  "管理安排需写明牵头人、交付日期与验收标准。",
  "尚待审批的编制、预算和年度指标请单列台账跟踪，获批后更新执行计划。",
] as const;

export type Answers = Record<typeof reportFields[number]["key"], string>;
export const emptyAnswers: Answers = { results: "", findings: "", agreements: "", nextWeek: "", support: "" };
export type WeeklyWindow = { startDay: number; startTime: string; endDay: number; endTime: string };
export type DeliveryStatus = "pending" | "sending" | "sent" | "failed" | "uncertain" | "expired";
export type ReportStatus = "open" | "submitted" | "reviewed";
export type ReportSummary = {
  id: string; week: string; authorName: string; ownerName: string; opensAt: number; dueAt: number;
  status: ReportStatus; submittedAt: number | null; reviewedAt: number | null; delivery: DeliveryStatus;
};
const dayMs = 86_400_000;
const shanghaiOffset = 8 * 3_600_000;
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const weekMs = 7 * dayMs;
function weekOffset(day: number, time: string) {
  const [h, m] = time.split(":").map(Number);
  return (day - 1) * dayMs + (h * 60 + m) * 60_000;
}
function windowDuration(window: WeeklyWindow) {
  return (weekOffset(window.endDay, window.endTime) - weekOffset(window.startDay, window.startTime) + weekMs) % weekMs;
}
export function validWindow(value: WeeklyWindow) {
  return [value.startDay, value.endDay].every(day => Number.isInteger(day) && day >= 1 && day <= 7)
    && [value.startTime, value.endTime].every(time => typeof time === "string" && clockPattern.test(time))
    && (value.startDay !== value.endDay || value.endTime > value.startTime)
    && windowDuration(value) >= 120_000;
}
export function mondayOf(now: number) {
  const local = new Date(now + shanghaiOffset);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  return local.toISOString().slice(0, 10);
}
function shiftWeek(week: string, direction: number) {
  return new Date(Date.parse(week + "T00:00:00Z") + direction * 7 * dayMs).toISOString().slice(0, 10);
}
/** A Friday-to-Monday collection belongs to the week in which it opened. */
export function occurrence(window: WeeklyWindow, now: number) {
  if (!validWindow(window)) throw new TypeError("Invalid weekly window");
  let week = mondayOf(now);
  let start = Date.parse(week + "T00:00:00+08:00") + weekOffset(window.startDay, window.startTime);
  if (start > now) { start -= weekMs; week = shiftWeek(week, -1); }
  return { week, opensAt: start, dueAt: start + windowDuration(window) };
}
export function shanghaiTime(at: number) {
  return new Date(at + shanghaiOffset).toISOString().slice(0, 16).replace("T", " ");
}
export const textLimit = 1000;
