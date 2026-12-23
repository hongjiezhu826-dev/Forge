import type { IdpAction, QualificationIdp, QualificationReview } from "../../../app/qualification/types";
import { buildIdpActions, buildIdpGoalSeeds, deriveIdpStrategy, IDP_QUARTERS } from "../../../app/qualification/idpStrategy";
import { record, selectedRecord, shiftDate, stableId, text, today } from "./shared";
import { employeeFromInput } from "./profile";
import { reviewFromInput } from "./review";
import { standardFromInput } from "./standards";

export function idpReviewFromInput(input: Record<string, unknown>) {
  const existing = selectedRecord(input, ["review"], "reviews", "reviewId");
  // IDP 沿用已完成的正式评审、评审标识和评分。
  if (existing.id && existing.status === "completed" && Array.isArray(existing.items)) return existing as unknown as QualificationReview;
  const normalized = reviewFromInput(input);
  const conclusion = text(existing.conclusion, "", 30) as QualificationReview["conclusion"];
  const status = text(existing.status, "", 30) as QualificationReview["status"];
  const scoreSummary = record(existing.scoreSummary);
  return {
    ...normalized,
    ...(status === "draft" || status === "calibration" || status === "completed" ? { status } : {}),
    ...(conclusion === "pending" || conclusion === "pass" || conclusion === "conditional" || conclusion === "not-pass" ? { conclusion } : {}),
    ...(Object.keys(scoreSummary).length ? { scoreSummary: { ...normalized.scoreSummary, ...scoreSummary } as QualificationReview["scoreSummary"] } : {}),
  } satisfies QualificationReview;
}

export function fallbackIdp(input: Record<string, unknown>): QualificationIdp {
  const review = idpReviewFromInput(input);
  const employee = employeeFromInput(input);
  const standard = standardFromInput(input);
  const strategy = deriveIdpStrategy(review, employee, standard);
  const startDate = text(input.startDate, today(), 20);
  const seeds = buildIdpGoalSeeds(strategy, review, standard);
  const actions = buildIdpActions(seeds, employee.name, startDate).map((action, index) => ({
    ...action,
    id: stableId("IDPA", employee.id, review.id, String(index), action.gap),
  } satisfies IdpAction));
  return {
    id: stableId("IDP", employee.id, review.id),
    employeeId: employee.id,
    reviewId: review.id,
    status: "draft",
    startDate,
    endDate: text(input.endDate, shiftDate(startDate, 360), 20),
    actions,
    strategy: strategy.strategy,
    strategyLabel: strategy.strategyLabel,
    currentLevel: strategy.currentLevel,
    comparisonLevel: strategy.comparisonLevel,
    strategyRationale: strategy.rationale,
    employeeName: employee.name,
    employeePosition: employee.position,
    targetLevel: review.targetLevel,
    employeeSnapshot: employee,
    reviewSnapshot: review,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeIdpRecord(value: Record<string, unknown>, fallback: QualificationIdp) {
  const rawActions = Array.isArray(value.actions) ? value.actions.slice(0, 2).map(record) : [];
  const actions = Array.from({ length: 2 }, (_, index) => {
    const item = rawActions[index] ?? {};
    const base = fallback.actions[index] ?? fallback.actions[0];
    const progress = Math.min(100, Math.max(0, Math.round(Number(item.progress) || 0)));
    const rawStatus = text(item.status, "not-started", 40);
    const status: IdpAction["status"] = rawStatus === "in-progress" || rawStatus === "overdue" || rawStatus === "completed" ? rawStatus : "not-started";
    const rawQuarters = Array.isArray(item.quarters) ? item.quarters.slice(0, 4).map(record) : [];
    const quarters = IDP_QUARTERS.map((quarter, quarterIndex) => {
      const candidate = rawQuarters[quarterIndex] ?? record(base?.quarters?.[quarterIndex]);
      return {
        quarter,
        milestone: text(candidate.milestone, `${quarter} 阶段推进：${text(item.title, base?.title ?? "完成发展目标", 500)}`, 500),
        deliverable: text(candidate.deliverable, "提交阶段成果并由直属主管确认。", 1_000),
      };
    });
    return {
      id: text(item.id, stableId("IDPA", fallback.id, String(index)), 100),
      gap: text(item.gap, base?.gap ?? "待确认差距", 2_000),
      category: text(item.category, base?.category ?? "关键能力", 120),
      title: text(item.title, base?.title ?? "完成针对性发展目标", 500),
      owner: text(item.owner, base?.owner ?? "待确认", 120),
      dueDate: text(item.dueDate, base?.dueDate ?? fallback.endDate, 20),
      completionStandard: text(item.completionStandard, base?.completionStandard ?? "提交成果并由主管确认。", 2_000),
      progress,
      evidence: text(item.evidence, base?.evidence ?? "来自正式评审结果，待执行中补充。", 2_000),
      status,
      quarters,
    } satisfies IdpAction;
  });
  const strategyValue = text(value.strategy, fallback.strategy ?? "current-level-gap", 60) as QualificationIdp["strategy"];
  const strategy: QualificationIdp["strategy"] = strategyValue === "next-level-gap" || strategyValue === "current-gap-next-level" || strategyValue === "current-level-gap"
    ? strategyValue
    : fallback.strategy ?? "current-level-gap";
  return {
    ...fallback,
    status: "draft",
    startDate: text(value.startDate, fallback.startDate, 20),
    endDate: text(value.endDate, fallback.endDate, 20),
    actions,
    strategy,
    strategyLabel: text(value.strategyLabel, fallback.strategyLabel ?? "补齐当前等级", 120),
    currentLevel: text(value.currentLevel, fallback.currentLevel ?? "", 20),
    comparisonLevel: text(value.comparisonLevel, fallback.comparisonLevel ?? "", 20),
    strategyRationale: text(value.strategyRationale, fallback.strategyRationale ?? "", 1_000),
    employeeName: text(value.employeeName, fallback.employeeName ?? "", 80),
    employeePosition: text(value.employeePosition, fallback.employeePosition ?? "", 120),
    targetLevel: text(value.targetLevel, fallback.targetLevel ?? "", 20),
  } satisfies QualificationIdp;
}
