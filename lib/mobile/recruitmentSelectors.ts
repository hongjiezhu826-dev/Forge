import type {
  RecruitmentAIAnalysis,
  RecruitmentApplication,
  RecruitmentInterview,
  RecruitmentPerson,
  RecruitmentPosition,
} from "../../app/recruitment/recruitmentTypes";
import type { UserRole } from "../../app/auth/roles";

// The mobile summary shows the main title. The position and application views retain its qualifier.
export function shortPositionTitle(title: string) {
  return title.replace(/^(.+?)\s*（[^（）]+）$/u, "$1");
}

const INTERNAL_ID_PATTERN = /^(?:usr|user|acct|acc|emp|u)[-_][a-z0-9-]{6,}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

const COMPLETED_ANALYSIS_STATUSES = new Set([
  "completed",
  "needs_review",
  "reviewed",
  "applied",
  "audited",
]);

/** 铁律 1：仅返回已开放招聘的岗位（status === "active"），排除未开放与已归档岗位。 */
export function selectOpenPositions<T extends Pick<RecruitmentPosition, "id" | "status">>(
  positions: readonly T[],
): T[] {
  return positions.filter((position) => position.status === "active");
}

/**
 * 铁律 2：候选人申请只保留最新 1 份岗位匹配评估报告（application_match），
 * 严禁返回 candidate_profile 简历提取报告。
 */
export function selectLatestApplicationMatchReport(
  analyses: readonly RecruitmentAIAnalysis[],
  applicationId: string,
): RecruitmentAIAnalysis | null {
  const candidates = analyses.filter(
    (item) =>
      item.analysisType === "application_match"
      && COMPLETED_ANALYSIS_STATUSES.has(item.status)
      && (item.applicationId === applicationId || (item.ownerType === "application" && item.ownerId === applicationId)),
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) => {
    if (right.version !== left.version) return right.version - left.version;
    return String(right.queuedAt ?? "").localeCompare(String(left.queuedAt ?? "")) || right.id.localeCompare(left.id);
  })[0];
}

/** 铁律 3：经办人显示可读姓名/用户名，不暴露裸内部 ID。 */
export function resolveOwnerDisplayName(
  ownerRef: string | undefined,
  people: readonly Pick<RecruitmentPerson, "username" | "displayName">[],
): string {
  const raw = (ownerRef ?? "").trim();
  if (!raw) return "待指派";
  const matched = people.find(
    (person) => person.username.toLowerCase() === raw.toLowerCase(),
  );
  if (matched) return matched.displayName.trim() || matched.username;
  return INTERNAL_ID_PATTERN.test(raw) ? "待指派" : raw;
}

/** 铁律 4：仅第 1 轮面试需要 HR 评分，二轮及以后 HR 不重复评分。 */
export function doesInterviewNeedHrEvaluation(
  interview: Pick<RecruitmentInterview, "roundNumber">,
): boolean {
  return interview.roundNumber === 1;
}

/** 铁律 5：仅 HR/Owner 可结束已排期面试，部门经理和访客不可点击结束面试。 */
export function canRoleCompleteInterview(
  role: UserRole,
  interview: Pick<RecruitmentInterview, "status" | "canManage">,
): boolean {
  if (role === "department_manager" || role === "visitor") return false;
  return interview.status === "scheduled" && Boolean(interview.canManage);
}

/** 提取岗位匹配报告的 0-100 百分制环值与展示标签（兼容五星 matchRating 与经典 matchScore）。 */
export function extractMatchDisplay(report: RecruitmentAIAnalysis | null): {
  score: number;
  label: string;
  tone: "positive" | "brand" | "warning" | "danger" | "info";
} | null {
  if (!report) return null;
  const starScore = report.matchRating?.overallStars;
  if (typeof starScore === "number" && Number.isFinite(starScore)) {
    const pct = Math.round((starScore / 5) * 100);
    const tone = starScore >= 4 ? "positive" : starScore >= 3 ? "brand" : starScore >= 2 ? "warning" : "danger";
    return { score: pct, label: `${starScore.toFixed(1)}★`, tone };
  }
  if (typeof report.matchScore === "number" && Number.isFinite(report.matchScore)) {
    const pct = Math.max(0, Math.min(100, Math.round(report.matchScore)));
    const tone = pct >= 80 ? "positive" : pct >= 65 ? "brand" : pct >= 50 ? "warning" : "danger";
    return { score: pct, label: `${pct} 分`, tone };
  }
  return null;
}

export function isActiveApplication(application: Pick<RecruitmentApplication, "stage" | "currentStage">): boolean {
  const stage = application.currentStage ?? application.stage;
  return stage !== "rejected" && stage !== "withdrawn" && stage !== "talent_pool";
}
