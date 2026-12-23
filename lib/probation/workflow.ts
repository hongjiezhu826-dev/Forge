import { expectedHttpError } from "../server/httpErrors";
import { goalEvidence, openSupplementAmount } from "./progress";
import {
  calendarDaysBetween,
  conflict,
  date,
  goalItems,
  ids,
  invalid,
  list,
  localProbationDate,
  managerAssignment,
  note,
  number,
  object,
} from "./validation";
import type {
  Actor,
  CaseAction,
  CaseCommand,
  CaseRights,
  FinalReview,
  GoalVersion,
  ProbationCase,
  Receipt,
} from "./types";

export { goalProgress } from "./progress";

export const caseActionRole: Readonly<Record<CaseAction, keyof CaseRights>> = {
  draft: "manager",
  edit: "manager",
  issue: "manager",
  confirm: "employee",
  return: "employee",
  withdraw: "manager",
  checkin: "employee",
  "checkin-review": "manager",
  start: "hr",
  self: "employee",
  manager: "manager",
  "review-return": "hr",
  decide: "approver",
  record: "hr",
  acknowledge: "employee",
  transfer: "hr",
  "transfer-approver": "hr",
  "manual-close": "hr",
  rebind: "hr",
  "check-date": "hr",
  extend: "hr",
};

function authorize(c: ProbationCase, action: CaseAction, a: Actor) {
  if (!Object.hasOwn(caseActionRole, action)) invalid("未知的办理操作。");
  if (action === "decide" || action === "transfer-approver") conflict("试用期结果由 HR 直接办理。");
  const role = caseActionRole[action];
  const named = {
    employee: c.employeeUserId,
    manager: c.manager.id,
    approver: "",
    hr: a.userId,
  };
  if (
    !a.userId ||
    !a.rights[role] ||
    a.userId !== named[role] ||
    (role === "manager" && a.userId === c.employeeUserId)
  )
    throw expectedHttpError("access_denied");
}
function receipt(a: Actor): Receipt {
  return { userId: a.userId, name: a.name, at: a.now };
}
function current(c: ProbationCase): GoalVersion {
  const version = c.versions.find(
    (v) => v.number === c.activeVersion && v.status === "active",
  );
  return version ?? conflict("尚无双方确认的生效目标。");
}
function frozenEvidence(c: ProbationCase, v: GoalVersion): string[] {
  return [
    ...new Set(
      v.items.flatMap((g) =>
        goalEvidence(c, v.number, g)
          .filter((e) => e.status === "accepted")
          .map((e) => e.id),
      ),
    ),
  ];
}
function tracking(c: ProbationCase) {
  const supplemental =
    c.review?.supplementTo && (c.stage === "self" || c.stage === "manager");
  if (c.stage !== "tracking" && !supplemental)
    conflict("该环节已关闭进展填报和验收。");
}
function checkin(c: ProbationCase, cmd: CaseCommand, a: Actor) {
  tracking(c);
  const input = cmd.input;
  const v = current(c);
  if (input.version !== v.number) conflict("目标版本已变化，请重新查看。");
  const goal = v.items.find((g) => g.id === input.goalId);
  if (!goal) invalid("该目标不属于当前生效版。");
  const amount = number(input.amount);
  if (goal.kind === "deliverable" ? amount !== null : amount === null)
    invalid("填报的数值与目标类型不符。");
  if (goal.kind === "quantity" && amount !== null && amount <= 0)
    invalid("报送数量必须大于零。");
  const previousId = note(input.previousId, false, 128);
  if (previousId) {
    const prior = c.checkins.find(
      (e) =>
        e.id === previousId && e.version === v.number && e.goalId === goal.id,
    );
    if (!prior || prior.status === "pending") conflict("这条记录不能补交。");
    const available = openSupplementAmount(c, prior);
    if (goal.kind === "quantity") {
      if (amount === null || amount > available)
        invalid("补交数量超过上一条记录的剩余数量。");
    } else if (!available) {
      conflict("这条记录已经验收或补交。");
    }
  }
  const fileIds = ids(input.fileIds);
  c.checkins.push({
    id: a.eventId,
    version: v.number,
    goalId: goal.id,
    note: note(input.note, !fileIds.length),
    amount,
    fileIds,
    submitted: receipt(a),
    status: "pending",
    acceptedAmount: null,
    feedback: "",
    reviewed: null,
    nextOn: "",
    previousId,
  });
}
function checkinReview(c: ProbationCase, cmd: CaseCommand, a: Actor) {
  tracking(c);
  const v = current(c);
  const entry = c.checkins.find(
    (e) => e.id === cmd.checkinId && e.version === v.number,
  );
  if (!entry || entry.status !== "pending")
    conflict("该提交已处理或不属于当前版本。");
  const goal = v.items.find((g) => g.id === entry.goalId);
  if (!goal) conflict("该提交缺少对应目标。");
  const { status } = cmd.input;
  if (status !== "accepted" && status !== "supplement")
    invalid("请选择验收结果。");
  const amount = number(cmd.input.acceptedAmount);
  if (status === "accepted" && goal.kind !== "deliverable") {
    if (amount === null) invalid("请填写验收实绩。");
    if (
      goal.kind === "quantity" &&
      (amount <= 0 || amount > (entry.amount ?? 0))
    )
      invalid("验收数量须大于零且不能超过报送数量。");
  } else if (amount !== null) invalid("本次操作无需填写验收数量。");
  entry.status = status;
  entry.acceptedAmount = amount;
  entry.feedback = note(cmd.input.feedback, true);
  entry.reviewed = receipt(a);
  entry.nextOn = date(cmd.input.nextOn);
}
function handleGoals(c: ProbationCase, cmd: CaseCommand, a: Actor): number {
  if (c.stage !== "goals" && c.stage !== "tracking")
    conflict("评估期间目标已冻结。");
  const data = cmd.input;
  if (cmd.action === "draft") {
    if (c.pendingVersion !== null) conflict("请先处理现有拟议版本。");
    const number = Math.max(0, ...c.versions.map((v) => v.number)) + 1;
    const items = goalItems(c, data.items ?? currentOrEmpty(c), false);
    const reason = note(data.reason, false);
    c.versions.push({
      number,
      status: "draft",
      items,
      reason,
      feedback: "",
      manager: null,
      employee: null,
    });
    c.pendingVersion = number;
    return number;
  }
  const v = c.versions.find(
    (item) => item.number === cmd.version && item.number === c.pendingVersion,
  );
  if (!v) conflict("拟议版本已变化，请查看最新版本。");
  switch (cmd.action) {
    case "edit":
      if (v.status !== "draft") conflict("仅可编辑尚未发出的草稿。");
      v.items = goalItems(c, data.items, false);
      v.reason = note(data.reason ?? v.reason);
      break;
    case "issue":
      if (!c.employeeUserId) conflict("请 HR 先核对员工本人账号。");
      if (v.status !== "draft") conflict("该版本已经发出。");
      goalItems(c, v.items, true);
      if (v.number > 1 && !v.reason) invalid("请说明重新发出或改版的原因。");
      v.status = "offered";
      v.manager = receipt(a);
      v.offeredTo = { id: c.employeeUserId, name: c.employeeName };
      break;
    case "confirm":
      if (v.offeredTo && v.offeredTo.id !== a.userId)
        conflict("员工账号已变更，请由主管重新发出目标。");
      if (
        v.status !== "offered" ||
        !v.manager ||
        v.manager.userId !== c.manager.id ||
        v.manager.userId === a.userId
      )
        conflict("该目标版本无法确认。");
      if (c.activeVersion !== null) current(c).status = "superseded";
      v.employee = receipt(a);
      v.status = "active";
      c.activeVersion = v.number;
      c.pendingVersion = null;
      c.stage = "tracking";
      break;
    case "return":
      if (v.offeredTo && v.offeredTo.id !== a.userId)
        conflict("员工账号已变更，请由主管重新发出目标。");
      if (v.status !== "offered") conflict("只能退回待确认版本。");
      v.feedback = note(data.note, true);
      v.status = "returned";
      c.pendingVersion = null;
      break;
    case "withdraw":
      if (v.status !== "offered" && v.status !== "draft")
        conflict("只能撤回拟议版本。");
      v.feedback = note(data.note ?? data.reason);
      v.status = "withdrawn";
      c.pendingVersion = null;
      break;
    default:
      invalid("未知的目标操作。");
  }
  return v.number;
}
function currentOrEmpty(c: ProbationCase) {
  return c.activeVersion === null
    ? []
    : current(c).items.map((g) => ({ ...g, carryIds: [] }));
}

export function handlingOutcome(review: FinalReview, input: Record<string, unknown>) {
  if (review.decided) return { decision: review.decision, rationale: review.rationale, effectiveOn: review.effectiveOn };
  if (!review.managerBy || !review.selfBy) conflict("请先完成员工自评和主管评价。");
  if (input.decision !== "转正" && input.decision !== "不予录用" && input.decision !== "转人工办理") invalid("请选择办理结果。");
  return { decision: input.decision, rationale: note(input.rationale), effectiveOn: date(input.effectiveOn, true) };
}

export function receiptWaitElapsed(receipt: Receipt | null, now: string): boolean {
  return !!receipt && calendarDaysBetween(localProbationDate(receipt.at), localProbationDate(now)) >= 7;
}

export function hasDocumentedManualClosure(review: FinalReview, now: string): boolean {
  const closure = review.manualClosure;
  if (!closure) return false;
  return (review.decision === "不予录用" && !!closure.deliveryProofFileIds?.length) ||
    (receiptWaitElapsed(review.recorded, now) && Boolean(closure.deliveryProofFileIds?.length || closure.deliveryChannel));
}

function reviewAction(c: ProbationCase, cmd: CaseCommand, a: Actor) {
  const input = cmd.input;
  if (cmd.action === "start") {
    if (c.stage !== "tracking" || c.pendingVersion !== null || c.review)
      conflict("请先办结拟议版本并确认评估尚未发起。");
    const v = current(c);
    c.review = {
      version: v.number,
      evidenceIds: frozenEvidence(c, v),
      started: receipt(a),
      selfNote: "",
      selfBy: null,
      judgments: [],
      managerNote: "",
      managerBy: null,
      decision: "",
      rationale: "",
      effectiveOn: "",
      decided: null,
      archiveRef: "",
      recorded: null,
      received: null,
    };
    c.stage = "self";
    return;
  }
  const review = c.review;
  if (!review) conflict("期末评估尚未发起。");
  const v = current(c);
  if (review.version !== v.number) conflict("评估版本与生效版本不一致。");
  switch (cmd.action) {
    case "self":
      if (c.stage !== "self") conflict("当前不在员工自评环节。");
      {
        const entries = list(input.selfItems).map((raw) => {
          const item = object(raw);
          return {
            goalId: note(item.goalId, true, 128),
            note: note(item.note, true),
          };
        });
        if (
          v.items.length !== entries.length ||
          !v.items.every((g) => entries.some((e) => e.goalId === g.id))
        )
          invalid("请逐项填写自评。");
        review.selfItems = entries;
      }
      review.selfNote = note(input.note, !review.selfItems?.length);
      review.selfBy = receipt(a);
      c.stage = "manager";
      break;
    case "manager": {
      if (c.stage !== "manager") conflict("当前不在主管评价环节。");
      const draft = input.draft === true;
      const judgments = list(input.judgments).map((raw) => {
        const j = object(raw);
        if (typeof j.met !== "boolean") invalid("请填写每项目标的达成判断。");
        return {
          goalId: note(j.goalId, true, 128),
          met: j.met,
          note: note(j.note, !draft),
        };
      });
      const known = new Set(v.items.map((g) => g.id));
      const submitted = new Set(judgments.map((j) => j.goalId));
      if (
        submitted.size !== judgments.length ||
        judgments.some((j) => !known.has(j.goalId))
      )
        invalid("评价项目与生效目标不一致。");
      if (!draft && known.size !== submitted.size)
        invalid("请逐项完成目标判断。");
      review.judgments = judgments;
      review.managerNote = note(input.note, !draft);
      if (draft) break;
      review.managerBy = receipt(a);
      if (review.supplementTo) {
        review.evidenceIds = frozenEvidence(c, v);
        delete review.supplementTo;
      }
      c.stage = "closing";
      break;
    }
    case "review-return": {
      if (c.stage !== "closing" || review.decided || review.recorded)
        conflict("当前评估无法退回。");
      const to = input.to;
      if (to !== "self" && to !== "manager")
        invalid("请选择补充材料的经办人。");
      const { history = [], ...snapshot } = review;
      review.history = [
        ...history,
        {
          at: a.now,
          to,
          note: note(input.note, true),
          by: receipt(a),
          dueOn: date(input.dueOn),
          review: structuredClone(snapshot),
        },
      ];
      review.supplementTo = to;
      review.managerBy = null;
      review.managerNote = "";
      review.judgments = [];
      if (to === "self") {
        review.selfBy = null;
        review.selfNote = "";
        delete review.selfItems;
      }
      c.stage = to;
      break;
    }
    case "record":
      if (c.stage !== "closing" || review.recorded)
        conflict("当前无法登记档案办理回执。");
      Object.assign(review, handlingOutcome(review, input));
      review.archiveRef = note(input.archiveRef, true, 500);
      review.recorded = receipt(a);
      if (review.received) c.stage = "archived";
      break;
    case "acknowledge":
      if (c.stage !== "closing" || !(review.recorded || review.decided) || review.received)
        conflict("当前无法重复收悉或尚无正式结论。");
      review.received = receipt(a);
      if (review.recorded) c.stage = "archived";
      break;
    default:
      invalid("未知的评估操作。");
  }
}

export function applyCaseCommand(
  record: ProbationCase,
  command: CaseCommand,
  actor: Actor,
): ProbationCase {
  authorize(record, command.action, actor);
  object(command.input);
  if (record.stage === "archived") conflict("该档案已归档。");
  if (record.events.some((e) => e.id === actor.eventId))
    conflict("此办理记录已经提交。");
  const c = structuredClone(record);
  if (c.stage === "approval") c.stage = "closing";
  const { action, input } = command;
  let version = c.activeVersion;
  let eventAction: string = action;
  let eventNote = "";
  let internal = false;
  switch (action) {
    case "draft":
    case "edit":
    case "issue":
    case "confirm":
    case "return":
    case "withdraw":
      version = handleGoals(c, command, actor);
      eventNote =
        action === "return" || action === "withdraw"
          ? note(input.note ?? input.reason)
          : "";
      internal =
        action === "draft" ||
        action === "edit" ||
        (action === "withdraw" &&
          !c.versions.find((v) => v.number === version)?.manager);
      if ((action === "draft" || action === "edit") && input.publish === true) {
        handleGoals(c, { action: "issue", version, input: {} }, actor);
        eventAction = "issue";
        internal = false;
      }
      break;
    case "checkin":
      checkin(c, command, actor);
      break;
    case "checkin-review":
      checkinReview(c, command, actor);
      break;
    case "check-date": {
      if (c.stage !== "tracking" && c.stage !== "goals")
        conflict("评估已发起，阶段回顾日期已锁定。");
      const next = date(input.checkOn, true);
      if (next < c.startsOn || next > c.endsOn || next === c.checkOn)
        invalid("请填写试用期内新的回顾日期。");
      eventNote =
        (c.checkOn || "待补日期") +
        " → " +
        next +
        "，" +
        note(input.reason, true);
      c.checkOn = next;
      break;
    }
    case "extend": {
      if (c.stage !== "tracking" && c.stage !== "closing")
        conflict("当前试用期档案无法办理延期。");
      const newEndsOn = date(input.newEndsOn, true);
      if (newEndsOn <= c.endsOn) invalid("延期后的结束日期须晚于原结束日期。");
      const complianceConfirmed = input.complianceConfirmed === true;
      if ((calendarDaysBetween(c.startsOn, newEndsOn) + 1 > 180 || c.extensions?.length) && !complianceConfirmed)
        invalid("累计试用期超过 180 天或再次延期时，请先确认合规要求。");
      const reason = note(input.reason);
      const extension = { previousEndsOn: c.endsOn, newEndsOn, complianceConfirmed, reason, by: receipt(actor), review: c.review };
      (c.extensions ??= []).push(extension);
      eventNote = reason ? `${c.endsOn} → ${newEndsOn}，${reason}` : `${c.endsOn} → ${newEndsOn}`;
      c.endsOn = newEndsOn;
      c.review = null;
      c.stage = "tracking";
      break;
    }
    case "manual-close": {
      const review = c.review;
      if (
        c.stage !== "closing" ||
        !review?.recorded ||
        !review.archiveRef ||
        review.received
      )
        conflict("请先核对办理结果和主档回执。");
      const deliveryProofFileIds = ids(input.deliveryProofFileIds);
      const deliveryChannel = note(input.deliveryChannel, false, 500);
      review.manualClosure = {
        by: receipt(actor),
        reason: note(input.reason, true),
        basis: note(input.basis, !deliveryProofFileIds.length && !deliveryChannel),
        ...(deliveryChannel ? { deliveryChannel } : {}),
        ...(deliveryProofFileIds.length ? { deliveryProofFileIds } : {}),
      };
      if (!actor.recipientUnavailable && !hasDocumentedManualClosure(review, actor.now))
        conflict("员工仍可确认收悉，且尚未满足凭送达记录归档的条件。");
      internal = true;
      eventNote = review.manualClosure.reason;
      c.stage = "archived";
      break;
    }
    case "transfer": {
      const proposed = object(input.manager);
      const manager = {
        id: note(proposed.id, true, 128),
        name: note(proposed.name, true, 240),
      };
      if ([c.manager.id, c.employeeUserId].includes(manager.id))
        invalid("请选择与员工和原主管不同的接手主管。");
      const reason = note(input.reason, true);
      eventNote =
        c.manager.name +
        "（" +
        c.manager.id +
        "）交接给" +
        manager.name +
        "（" +
        manager.id +
        "）：" +
        reason;
      if (c.pendingVersion !== null) {
        const pending = c.versions.find((v) => v.number === c.pendingVersion);
        if (!pending) conflict("拟议版本缺失。");
        version = pending.number;
        pending.status = "withdrawn";
        pending.feedback = reason;
        c.pendingVersion = null;
      }
      c.manager = manager;
      c.managerAssignment = managerAssignment(input.managerAssignment);
      if (c.managerAssignment === "case") eventNote += "（仅此档案）";
      break;
    }
    default:
      reviewAction(c, command, actor);
      if (action === "manager" && input.draft === true) {
        eventAction = "manager-draft";
        internal = true;
      }
      if (action === "review-return") {
        eventNote =
          note(input.note, true) +
          (input.dueOn ? "（截止 " + date(input.dueOn) + "）" : "");
        internal = input.to === "manager";
      }
      break;
  }
  c.revision += 1;
  c.updatedAt = actor.now;
  c.events.push({
    id: actor.eventId,
    at: actor.now,
    actor: { id: actor.userId, name: actor.name },
    action: eventAction,
    note: eventNote,
    version,
    internal,
  });
  return c;
}
