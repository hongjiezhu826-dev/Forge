import { DomainError } from "../server/httpErrors";
import { goalEvidence } from "./progress";
import type { GoalItem, ManagerAssignment, ProbationCase } from "./types";

export function invalid(message: string): never {
  throw new DomainError({
    code: "INVALID_REQUEST",
    status: 400,
    publicMessage: message,
    reasonCode: "invalid_request",
  });
}
export function conflict(message: string): never {
  throw new DomainError({
    code: "STATE_CONFLICT",
    status: 409,
    publicMessage: message,
    reasonCode: "state_conflict",
  });
}
export function managerAssignment(value: unknown): ManagerAssignment {
  if (value === undefined || value === "department") return "department";
  if (value === "case") return "case";
  return invalid("请重新选择负责主管。");
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("请核对提交内容。");
  return value as Record<string, unknown>;
}
export function note(value: unknown, required = false, max = 4000): string {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string" || value.length > max)
    invalid("请检查文字内容及长度。");
  const result = value.trim();
  if (required && !result) invalid("请补全必填内容。");
  return result;
}
export function date(value: unknown, required = false): string {
  const result = note(value, required, 10);
  if (!result) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(result)) invalid("请填写有效的日期。");
  const time = Date.parse(result + "T00:00:00Z");
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== result
  )
    invalid("请填写有效的日期。");
  return result;
}

export function calendarDaysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

export function localProbationDate(timestamp: string): string {
  return new Date(timestamp).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
}
export function number(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > Number.MAX_SAFE_INTEGER
  )
    invalid("请填写有效的数值。");
  return value;
}
export function list(value: unknown, max = 100): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid("请检查条目数量。");
  return value;
}
export function ids(value: unknown): string[] {
  const values = list(value ?? []).map((id) => note(id, true, 128));
  if (new Set(values).size !== values.length)
    invalid("同一条记录只能引用一次。");
  return values;
}
export function goalItems(
  record: ProbationCase,
  value: unknown,
  publishing: boolean,
): GoalItem[] {
  const previous = record.versions.find(
    (v) => v.number === record.activeVersion,
  );
  const items = list(value).map((data) => {
    const g = object(data);
    if (
      g.kind !== "quantity" &&
      g.kind !== "threshold" &&
      g.kind !== "deliverable"
    )
      invalid("请选择目标类型。");
    if (g.direction !== "lte" && g.direction !== "gte")
      invalid("请选择指标比较方向。");
    const target = number(g.target);
    const quantitative = g.kind !== "deliverable";
    if (g.kind === "quantity" && target !== null && target <= 0)
      invalid("累计数量目标必须大于零。");
    if (publishing && quantitative && target === null)
      invalid("请填写目标值。");
    const goal: GoalItem = {
      id: note(g.id, true, 128),
      title: note(g.title, publishing, 240),
      standard: note(g.standard, publishing),
      ...(g.roleStandard === undefined ? {} : {roleStandard: {
        id:note(object(g.roleStandard).id,true,160),version:note(object(g.roleStandard).version,true,160),
        orgPositionId:note(object(g.roleStandard).orgPositionId,true,160),requirement:note(object(g.roleStandard).requirement,true,4000),
      }}),
      dueOn: date(g.dueOn, publishing),
      kind: g.kind,
      target: quantitative ? target : null,
      unit: note(g.unit, publishing && quantitative, 80),
      direction: g.direction,
      source: note(g.source, publishing && g.kind === "threshold"),
      period: note(g.period, publishing && g.kind === "threshold", 240),
      fileIds: ids(g.fileIds),
      carryIds: ids(g.carryIds),
    };
    if (goal.carryIds.length) {
      const old = previous?.items.find((item) => item.id === goal.id);
      if (
        !old ||
        !previous ||
        old.standard !== goal.standard ||
        old.kind !== goal.kind ||
        old.unit !== goal.unit ||
        (goal.kind === "threshold" &&
          (old.source !== goal.source || old.period !== goal.period))
      ) {
        invalid("验收标准、计量口径变化后须重新验收。");
      }
      const transferable = new Set(
        goalEvidence(record, previous.number, old)
          .filter((c) => c.status === "accepted")
          .map((c) => c.id),
      );
      if (goal.carryIds.some((id) => !transferable.has(id)))
        invalid("只能沿用上一生效版该项目已验收的材料。");
    }
    return goal;
  });
  if (publishing && !items.length) invalid("请至少填写一项目标。");
  if (new Set(items.map((g) => g.id)).size !== items.length)
    invalid("目标标识重复。");
  return items;
}
