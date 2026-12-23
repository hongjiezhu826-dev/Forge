import { openSupplementAmount } from "./progress";
import type { ProbationCase } from "./types";

export type ProbationTask = {
  key: string;
  assigneeId: string;
  title: string;
  dueOn: string;
};
export type InboxTask = ProbationTask & {
  caseId: string;
  employeeName: string;
};

export function pendingTasks(record: ProbationCase): ProbationTask[] {
  const tasks: ProbationTask[] = [];
  const add = (
    key: string,
    assigneeId: string,
    title: string,
    dueOn: string,
  ) => {
    tasks.push({ key, assigneeId, title, dueOn });
  };
  if (!record.employeeUserId && record.stage === "goals" && record.goalDelivery === "needs-review")
    add("bind-employee", record.hr.id, "核对冲突的飞书收件身份", "");
  const editable = record.stage === "goals" || record.stage === "tracking";
  if (editable) {
    const pending = record.versions.find(
      (v) => v.number === record.pendingVersion,
    );
    const latest = record.versions.at(-1);
    const transferred =
      latest?.status === "withdrawn" &&
      record.events.some(
        (e) => e.action === "transfer" && e.version === latest.number,
      );
    if (pending?.status === "offered") {
      add(
        "confirm-" + pending.number,
        record.employeeUserId,
        "确认 V" + pending.number + " 试用期目标",
        record.checkOn,
      );
    } else if (
      pending?.status === "draft" ||
      record.stage === "goals" ||
      latest?.status === "returned" ||
      transferred
    ) {
      add("goals", record.manager.id, "填写试用期目标", record.checkOn);
    }
  }

  const lastReturn = record.review?.history?.at(-1);
  const supplemental =
    !!record.review?.supplementTo &&
    (record.stage === "self" || record.stage === "manager");
  if (record.stage === "tracking" || supplemental) {
    const entries = record.checkins.filter(
      (c) => c.version === record.activeVersion,
    );
    const followUp =
      [...entries].reverse().find((c) => c.nextOn)?.nextOn || record.checkOn;
    const dueOn = supplemental ? lastReturn?.dueOn || "" : followUp;
    const pending = entries.some((c) => c.status === "pending");
    if (pending) add("verify", record.manager.id, "验收阶段成果", dueOn);
    const outstanding = entries.filter(
      (c) => openSupplementAmount(record, c) > 0,
    );
    if (outstanding.length) {
      const supplementDue =
        outstanding
          .map((c) => c.nextOn)
          .filter(Boolean)
          .sort()[0] || "";
      add(
        "supplement",
        record.employeeUserId,
        "补充阶段材料",
        supplemental ? dueOn : supplementDue,
      );
    } else if (record.stage === "tracking" && !pending) {
      add("progress", record.employeeUserId, "更新阶段进展", followUp);
    }
    if (record.stage === "tracking" && record.pendingVersion === null) {
      add("start", record.hr.id, "发起期末评估", record.endsOn);
    }
  }

  const reviewDue =
    supplemental && record.stage === record.review?.supplementTo
      ? lastReturn?.dueOn || ""
      : record.endsOn;
  switch (record.stage) {
    case "self":
      add("self", record.employeeUserId, "填写期末自评", reviewDue);
      break;
    case "manager":
      add("manager", record.manager.id, "提交主管评价", reviewDue);
      break;
    case "approval":
    case "closing":
      if (record.review && !record.review.recorded) {
        const regular = record.review.decision === "转正";
        add("record", record.hr.id, regular ? "办理转正" : "办理试用期结果", regular && record.review.effectiveOn || record.endsOn);
      }
      if ((record.review?.recorded || record.review?.decided) && !record.review.received)
        add("receive", record.employeeUserId, "收悉试用期结果", record.endsOn);
      break;
  }
  return tasks;
}
