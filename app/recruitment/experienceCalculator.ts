export type ExperiencePeriod = {
  label: string;
  startDate: string;
  endDate: string;
  employmentType: string;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown, max = 160) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function calculateCandidateExperience(careerTimeline: unknown, capturedAt: string) {
  const reference = new Date(capturedAt);
  const referenceMonth = reference.getUTCFullYear() * 12 + reference.getUTCMonth();
  const includedPeriods: ExperiencePeriod[] = [];
  const excludedPeriods: Array<ExperiencePeriod & { reason: string }> = [];
  const coveredMonths = new Set<number>();

  for (const raw of Array.isArray(careerTimeline) ? careerTimeline : []) {
    const entry = record(raw);
    const label = [text(entry.organization), text(entry.role)].filter(Boolean).join(" · ") || text(entry.period) || "未命名经历";
    const startDate = text(entry.startDate, 20);
    const endDate = text(entry.endDate, 20).toLowerCase();
    const employmentType = text(entry.employmentType, 40).toLowerCase() || "unknown";
    const start = startDate.match(/^(\d{4})-(\d{2})$/);
    const end = endDate.match(/^(\d{4})-(\d{2})$/);
    const period = { label, startDate, endDate, employmentType };

    if (["internship", "project"].includes(employmentType)) {
      excludedPeriods.push({ ...period, reason: employmentType === "internship" ? "实习不计入正式工作年限" : "项目经历不等于任职年限" });
      continue;
    }
    if (!start || (!end && !["present", "至今", "now"].includes(endDate))) {
      excludedPeriods.push({ ...period, reason: "缺少可核验的起止年月" });
      continue;
    }

    const startMonth = Number(start[1]) * 12 + Number(start[2]) - 1;
    // Resume month ranges are conventionally inclusive at both ends. Set-based
    // aggregation below still counts a handover month only once.
    const endMonthExclusive = end ? Number(end[1]) * 12 + Number(end[2]) : referenceMonth + 1;
    if (Number(start[2]) < 1 || Number(start[2]) > 12 || (end && (Number(end[2]) < 1 || Number(end[2]) > 12)) || endMonthExclusive <= startMonth || startMonth > referenceMonth) {
      excludedPeriods.push({ ...period, reason: "起止年月异常或顺序冲突" });
      continue;
    }
    for (let month = startMonth; month < Math.min(endMonthExclusive, referenceMonth + 1); month += 1) coveredMonths.add(month);
    includedPeriods.push(period);
  }

  const totalMonths = coveredMonths.size;
  const uncertain = excludedPeriods.some((item) => item.reason.includes("缺少")) || includedPeriods.some((item) => item.employmentType === "unknown");
  return {
    asOf: capturedAt,
    method: "按任职起止年月（首尾月均计入）计算；重叠月份只计一次；实习和项目经历不计入正式工作年限",
    totalMonths,
    totalYears: totalMonths ? Math.round((totalMonths / 12) * 2) / 2 : null,
    includedPeriods,
    excludedPeriods,
    confidence: includedPeriods.length && !uncertain ? "high" : includedPeriods.length ? "medium" : "low",
  };
}
