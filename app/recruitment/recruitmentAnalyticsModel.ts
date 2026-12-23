import { analysisHasOutput, beijingDate } from "./applicationNextAction";
import { activeRecruitmentApplications } from "./positionActivity";
import { timestampMs } from "./recruitmentTime";
import type {
  ApplicationStage,
  ApplicationStageEvent,
  InterviewFeedback,
  RecruitmentApplication,
  RecruitmentInterview,
  RecruitmentWorkspace,
} from "./recruitmentTypes";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAIL_APPLICATION_SOURCES = new Set(["resume_inbox", "feishu_mail", "feishu-mail"]);
const MAIL_IMPORTED_STATUSES = new Set(["approved", "merged"]);
const MAIL_PENDING_STATUSES = new Set(["needs_review", "duplicate", "blocked", "error"]);

export type AnalyticsPreset = "7" | "30" | "90" | "year";
export type AnalyticsDateRange = { start: string; end: string };

export function analyticsDateRange(preset: AnalyticsPreset, asOf: number): AnalyticsDateRange {
  const end = beijingDate(asOf);
  const start = preset === "year" ? end.slice(0, 4) + "-01-01" : beijingDate(asOf - (Number(preset) - 1) * DAY);
  return { start, end };
}

const stages = [
  { id: "application", label: "申请入库" },
  { id: "interview", label: "进入面试" },
  { id: "completed", label: "完成面试" },
  { id: "offer", label: "发放录用通知书" },
  { id: "accepted", label: "接受录用" },
  { id: "hired", label: "确认入职" },
] as const;

type Milestone = Exclude<(typeof stages)[number]["id"], "application">;
type TimeSample = { samples: number; medianHours: number | null };

function timeSample(values: number[]): TimeSample {
  if (!values.length) return { samples: 0, medianHours: null };
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const medianHours = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { samples: sorted.length, medianHours };
}

function firstAtOrAfter(values: number[], from: number) {
  return values.reduce((first, at) => at >= from && at < first ? at : first, Infinity);
}

function groupBy<T>(items: readonly T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

function applicationFacts(
  app: RecruitmentApplication, asOf: number, events: ApplicationStageEvent[],
  interviews: RecruitmentInterview[], feedbackByInterview: Map<string, InterviewFeedback[]>, active: boolean,
) {
  const created = timestampMs(app.createdAt);
  const entered = timestampMs(app.stageEnteredAt);
  const observations: Record<Milestone, number[]> = { interview: [], completed: [], offer: [], accepted: [], hired: [] };
  const seenBy: Partial<Record<Milestone, number>> = {};
  const dispatches: number[] = [];
  const acceptances: number[] = [];
  const bookings: number[] = [];
  const completions: number[] = [];
  const feedbackHours: number[] = [];
  const offlineDates = events.filter(event => event.recordSource === "offline").map(event => timestampMs(event.occurredOn))
    .filter(at => Number.isFinite(at) && at <= asOf);
  const start = Math.min(Number.isFinite(created) ? created : Infinity, ...offlineDates);
  const inRecord = (at: number) => Number.isFinite(at) && at <= asOf && (!Number.isFinite(start) || at >= start);
  let hasRejectionEvent = false;
  let rejectedDuringScreening = false;

  function recordStage(stage: ApplicationStage | "", at: number, presenceOnly = false) {
    if (stage === "interview_passed" && inRecord(at)) {
      if (presenceOnly) seenBy.completed = Math.min(seenBy.completed ?? Infinity, at);
      else observations.completed.push(at);
      stage = "interview";
    }
    if ((stage === "interview" || stage === "offer" || stage === "accepted" || stage === "hired") && inRecord(at)) {
      if (presenceOnly) seenBy[stage] = Math.min(seenBy[stage] ?? Infinity, at);
      else observations[stage].push(at);
    }
  }

  // A current status is evidence by the snapshot date. Only dated entries can start or end a measured duration.
  recordStage(app.stage, Number.isFinite(entered) ? entered : asOf, true);
  for (const event of events) {
    const at = timestampMs(event.recordSource === "offline" ? event.occurredOn : event.createdAt);
    if (event.toStage === "rejected") hasRejectionEvent = true;
    if (!inRecord(at)) continue;
    if (event.toStage === "rejected" && ["", "new", "screening"].includes(event.fromStage)) rejectedDuringScreening = true;
    recordStage(event.fromStage, at, true);
    recordStage(event.toStage, at);
    if (event.toStage === "offer" && event.recordSource !== "offline") dispatches.push(at);
    if (event.toStage === "accepted") acceptances.push(at);
  }
  const sentAt = timestampMs(app.legacyOfferDispatch?.sentAt);
  if (app.canViewOffer !== false && inRecord(sentAt)) {
    observations.offer.push(sentAt);
    if (app.legacyOfferDispatch!.sentAt.length > 10) dispatches.push(sentAt);
  }
  if (app.canViewOffer !== false && app.offer && ["sent", "accepted", "declined"].includes(app.offer.status)) {
    const updated = timestampMs(app.offer.updatedAt);
    const observedAt = Number.isFinite(updated) ? updated : asOf;
    recordStage("offer", observedAt, true);
    if (app.offer.status === "accepted") recordStage("accepted", observedAt, true);
  }

  for (const interview of interviews) {
    if (interview.status === "cancelled") continue;
    const booked = timestampMs(interview.createdAt);
    if (inRecord(booked)) bookings.push(booked);
    recordStage("interview", Number.isFinite(booked) ? booked : asOf);
    if (interview.status !== "completed") continue;
    const completed = timestampMs(interview.completedAt);
    const observedAt = Number.isFinite(completed) ? completed : asOf;
    if (!inRecord(observedAt)) continue;
    observations.interview.push(observedAt);
    observations.completed.push(observedAt);
    if (!Number.isFinite(completed)) continue;
    completions.push(completed);
    const submissions = (feedbackByInterview.get(interview.id) ?? []).map(f => timestampMs(f.submittedAt)).filter(inRecord);
    const first = firstAtOrAfter(submissions, completed);
    if (Number.isFinite(first)) feedbackHours.push((first - completed) / HOUR);
  }

  // Stage presence supports funnel counts. Completion cycles require a dated hire.
  const hiredAt = Math.min(
    firstAtOrAfter(observations.hired, -Infinity),
    app.stage === "hired" && inRecord(entered) ? entered : Infinity,
  );
  for (const stage of stages) {
    if (stage.id === "application") continue;
    // Leaving a stage or reading its current status cannot redate a known, earlier entry.
    const bound = seenBy[stage.id];
    if (bound !== undefined && bound < firstAtOrAfter(observations[stage.id], -Infinity)) observations[stage.id].push(bound);
  }
  let previous = start;
  let reached = 1;
  for (const stage of stages) {
    if (stage.id === "application") continue;
    const next = firstAtOrAfter(observations[stage.id], previous);
    if (!Number.isFinite(next)) break;
    previous = next;
    reached++;
  }
  const skipped = stages.slice(reached).some(s => s.id !== "application" && observations[s.id].length > 0);
  const firstSent = firstAtOrAfter(observations.offer, -Infinity);
  const accepted = Number.isFinite(firstAtOrAfter(observations.accepted, firstSent));
  const firstDispatch = firstAtOrAfter(dispatches, -Infinity);
  const acceptedAt = firstAtOrAfter(acceptances, firstDispatch);
  const firstBooking = firstAtOrAfter(bookings, created);
  const firstCompletion = firstAtOrAfter(completions, created);
  // Only records with no rejection event can use the current stage as evidence of rejection.
  const screeningRejected = app.stage === "rejected"
    && Object.values(observations).every(times => times.length === 0)
    && (hasRejectionEvent ? rejectedDuringScreening : !Number.isFinite(entered) || entered <= asOf);
  return {
    app, created, start, hiredAt, reached, skipped, screeningRejected,
    interviewed: observations.interview.length > 0, hired: observations.hired.length > 0,
    sent: Number.isFinite(firstSent), accepted,
    stayHours: active && inRecord(entered) ? [(asOf - entered) / HOUR] : [],
    bookingHours: Number.isFinite(firstBooking) ? [(firstBooking - created) / HOUR] : [],
    completionHours: Number.isFinite(firstCompletion) ? [(firstCompletion - created) / HOUR] : [],
    acceptanceHours: Number.isFinite(acceptedAt) ? [(acceptedAt - firstDispatch) / HOUR] : [],
    feedbackHours,
  };
}

type ApplicationFacts = ReturnType<typeof applicationFacts>;

function offerAcceptance(facts: ApplicationFacts[]) {
  return { sent: facts.filter(item => item.sent).length, accepted: facts.filter(item => item.accepted).length };
}

function positionResolver(workspace: RecruitmentWorkspace) {
  const positions = new Map(workspace.positions.map(item => [item.id, item]));
  const requisitions = new Map(workspace.requisitions.map(item => [item.id, item]));
  const jobs = new Map(workspace.jobs.map(item => [item.id, item]));
  const jobsByRequisition = new Map(workspace.jobs.map(item => [item.requisitionId, item]));
  const keyFor = (positionId?: string, requisitionId?: string, jobId?: string) =>
    positionId ? "position:" + positionId : requisitionId ? "requisition:" + requisitionId : jobId ? "job:" + jobId : "unlinked";
  const firstOpenings = new Map<string, number>();
  for (const job of workspace.jobs) {
    const openedAt = timestampMs(job.openedAt);
    if (!Number.isFinite(openedAt)) continue;
    const req = requisitions.get(job.requisitionId);
    const position = positions.get(req?.positionId || "");
    const key = keyFor(position?.id, req?.id, job.id);
    firstOpenings.set(key, Math.min(openedAt, firstOpenings.get(key) ?? Infinity));
  }
  return (app: RecruitmentApplication) => {
    const job = jobs.get(app.jobId || "") || jobsByRequisition.get(app.requisitionId);
    const req = requisitions.get(app.requisitionId || job?.requisitionId || "");
    const position = positions.get(app.positionId || req?.positionId || "");
    const key = keyFor(position?.id, req?.id, job?.id);
    const source = position || req || job;
    const recruitmentStartDate = position?.recruitmentStartDate || "";
    const configuredStart = timestampMs(recruitmentStartDate);
    const recruitmentStartMs = Number.isFinite(configuredStart) ? configuredStart
      : firstAtOrAfter([firstOpenings.get(key) ?? Infinity, timestampMs(job?.openedAt)], -Infinity);
    return {
      key, positionId: position?.id || "", title: source?.title || "岗位待确认",
      organization: [source?.businessUnit, source?.department].filter(Boolean).join(" · "),
      recruitmentStartDate, recruitmentStartMs,
    };
  };
}

function linkedJobKeyMap(workspace: RecruitmentWorkspace) {
  const map = new Map<string, string>();
  for (const position of workspace.positions) map.set(position.id, "position:" + position.id);
  const requisitions = new Map(workspace.requisitions.map(item => [item.id, item]));
  for (const req of workspace.requisitions) {
    map.set(req.id, req.positionId ? "position:" + req.positionId : "requisition:" + req.id);
  }
  for (const job of workspace.jobs) {
    const req = requisitions.get(job.requisitionId);
    map.set(job.id, req?.positionId ? "position:" + req.positionId : req ? "requisition:" + req.id : "job:" + job.id);
  }
  return map;
}

type PreparedMailResume = {
  id: string;
  receivedAt: number;
  status: string;
  positionKeys: string[];
};

export type MailResumeSummary = {
  total: number;
  imported: number;
  pending: number;
  source: "inbox" | "applications";
};

function isMailApplication(app: RecruitmentApplication) {
  return MAIL_APPLICATION_SOURCES.has((app.source || "").trim().toLowerCase());
}

function summarizeMailResumes(
  mailResumes: PreparedMailResume[] | null,
  cohort: ApplicationFacts[],
): MailResumeSummary {
  if (mailResumes !== null) {
    let imported = 0;
    let pending = 0;
    for (const item of mailResumes) {
      if (MAIL_IMPORTED_STATUSES.has(item.status)) imported++;
      else if (MAIL_PENDING_STATUSES.has(item.status)) pending++;
    }
    return { total: mailResumes.length, imported, pending, source: "inbox" };
  }
  const total = cohort.filter(item => isMailApplication(item.app)).length;
  return { total, imported: total, pending: 0, source: "applications" };
}

function positionBreakdown(
  cohort: ApplicationFacts[],
  resolvePosition: ReturnType<typeof positionResolver>,
  mailResumes: PreparedMailResume[] | null,
) {
  const mailByPosition = new Map<string, number>();
  if (mailResumes !== null) {
    for (const item of mailResumes) {
      for (const key of item.positionKeys) mailByPosition.set(key, (mailByPosition.get(key) ?? 0) + 1);
    }
  }
  const groups = new Map<string, {
    key: string; positionId: string; title: string; organization: string; recruitmentStartDate: string; mailResumes: number; applications: number;
    screeningRejections: number; interviews: number; hires: number; completionHours: number[];
  }>();
  for (const item of cohort) {
    const { app, hiredAt, start } = item;
    const { recruitmentStartMs, ...assignment } = resolvePosition(app);
    const { key } = assignment;
    let group = groups.get(key);
    if (!group) {
      group = {
        ...assignment,
        mailResumes: mailResumes !== null ? (mailByPosition.get(key) ?? 0) : 0,
        applications: 0, screeningRejections: 0, interviews: 0, hires: 0, completionHours: [],
      };
      groups.set(key, group);
    }
    group.applications++;
    if (mailResumes === null && isMailApplication(app)) group.mailResumes++;
    if (item.screeningRejected) group.screeningRejections++;
    if (item.interviewed) group.interviews++;
    if (item.hired) group.hires++;
    if (Number.isFinite(hiredAt)) {
      const startAt = recruitmentStartMs <= hiredAt ? recruitmentStartMs : start;
      group.completionHours.push((hiredAt - startAt) / HOUR);
    }
  }
  const rows = [...groups.values()];
  return {
    completionCycle: timeSample(rows.flatMap(row => row.completionHours)),
    positions: rows.map(({ completionHours, ...group }) => ({ ...group, completionCycle: timeSample(completionHours) }))
      .sort((a, b) => b.applications - a.applications || a.title.localeCompare(b.title, "zh-CN") || a.key.localeCompare(b.key)),
  };
}

export function prepareRecruitmentAnalytics(workspace: RecruitmentWorkspace, asOf: number) {
  const visibleCandidates = new Set(workspace.candidates.filter(item => item.status !== "deleted").map(item => item.id));
  const activeIds = new Set(activeRecruitmentApplications(workspace).map(item => item.id));
  const events = groupBy(workspace.stageEvents, item => item.applicationId);
  const interviews = groupBy(workspace.interviews, item => item.applicationId);
  const feedback = groupBy(workspace.feedback, item => item.interviewId);
  const facts = workspace.applications.filter(app => visibleCandidates.has(app.candidateId))
    .map(app => applicationFacts(app, asOf, events.get(app.id) ?? [], interviews.get(app.id) ?? [], feedback, activeIds.has(app.id)));
  const resolvePosition=positionResolver(workspace);
  const jobKeys = linkedJobKeyMap(workspace);
  const mailResumes: PreparedMailResume[] | null = Array.isArray(workspace.mailResumes)
    ? workspace.mailResumes.map(item => ({
      id: item.id,
      receivedAt: timestampMs(item.receivedAt),
      status: item.status,
      positionKeys: [...new Set((item.linkedJobIds ?? []).map(id => jobKeys.get(id)).filter((value): value is string => Boolean(value)))],
    }))
    : null;
  const choices=new Map(workspace.positions.map(position=>["position:"+position.id,
    {key:"position:"+position.id,title:position.title,organization:[position.businessUnit,position.department].filter(Boolean).join(" · ")}]));
  for(const {app} of facts) {
    const choice=resolvePosition(app);
    if(!choices.has(choice.key)) choices.set(choice.key,choice);
  }
  return {workspace,asOf,facts,mailResumes,activeCount:activeIds.size,resolvePosition,choices:[...choices.values()].sort((a,b)=>a.title.localeCompare(b.title,"zh-CN") || a.organization.localeCompare(b.organization,"zh-CN"))};
}

type ReportSource = ReturnType<typeof prepareRecruitmentAnalytics>;

function applicationsInRange({ asOf, facts }: ReportSource, range: AnalyticsDateRange) {
  const start = range.start ? timestampMs(range.start) : -Infinity;
  const end = range.end ? timestampMs(range.end) + DAY : Infinity;
  return facts.filter(({ created }) => Number.isFinite(created) && created >= start && created < end && created <= asOf);
}

function mailResumesInRange({ asOf, mailResumes }: ReportSource, range: AnalyticsDateRange, positionKey = "") {
  if (mailResumes === null) return null;
  const start = range.start ? timestampMs(range.start) : -Infinity;
  const end = range.end ? timestampMs(range.end) + DAY : Infinity;
  return mailResumes.filter(item =>
    Number.isFinite(item.receivedAt) && item.receivedAt >= start && item.receivedAt < end && item.receivedAt <= asOf
    && (!positionKey || item.positionKeys.includes(positionKey)),
  );
}

function cohortFunnel(cohort: ApplicationFacts[]) {
  const counts = stages.map((_, index) => cohort.filter(item => item.reached > index).length);
  return stages.map((stage, index) => ({
    ...stage, count: counts[index], conversion: index && counts[index - 1] ? counts[index] / counts[index - 1] : null,
  }));
}

export function recruitmentFunnelForRange(source: ReportSource, range: AnalyticsDateRange) {
  return cohortFunnel(applicationsInRange(source, range));
}

function cohortScreeningRejection(cohort: ApplicationFacts[]) {
  const count = cohort.filter(item => item.screeningRejected).length;
  const total = cohort.length;
  return { count, total, rate: total ? count / total : null };
}

export function recruitmentScreeningRejectionForRange(source: ReportSource, range: AnalyticsDateRange) {
  return cohortScreeningRejection(applicationsInRange(source, range));
}

export function recruitmentMailResumesForRange(source: ReportSource, range: AnalyticsDateRange, positionKey = "") {
  const reportSource = positionKey ? { ...source, facts: source.facts.filter(item => source.resolvePosition(item.app).key === positionKey) } : source;
  return summarizeMailResumes(mailResumesInRange(source, range, positionKey), applicationsInRange(reportSource, range));
}

function previousPeriodIntake(source: ReportSource, range: AnalyticsDateRange) {
  if (!range.start || !range.end || range.start > range.end || range.end > beijingDate(source.asOf)) return null;
  const start = timestampMs(range.start);
  const days = (timestampMs(range.end) - start) / DAY + 1;
  const previous = { start: beijingDate(start - days * DAY), end: beijingDate(start - DAY) };
  return { ...previous, days, count: applicationsInRange(source, previous).length };
}

export function buildRecruitmentReport(source: ReportSource, range: AnalyticsDateRange, positionKey = "") {
  const { workspace, asOf, facts } = source;
  const selected=source.choices.find(item=>item.key===positionKey);
  const reportSource=positionKey ? {...source,facts:facts.filter(item=>source.resolvePosition(item.app).key===positionKey)} : source;
  const cohort = applicationsInRange(reportSource, range);
  const rangedMailResumes = mailResumesInRange(source, range, positionKey);
  const allMailResumes = source.mailResumes === null
    ? null
    : source.mailResumes.filter(item => Number.isFinite(item.receivedAt) && item.receivedAt <= asOf);
  const funnel = cohortFunnel(cohort);
  const { completionCycle, positions } = positionBreakdown(cohort, source.resolvePosition, rangedMailResumes);
  const durations = [
    { id: "booking", label: "首次排期", definition: "申请入库至创建首场有效面试安排", unit: "份申请", ...timeSample(cohort.flatMap(item => item.bookingHours)) },
    { id: "completion", label: "完成首场面试", definition: "申请入库至首场面试结束", unit: "份申请", ...timeSample(cohort.flatMap(item => item.completionHours)) },
    { id: "feedback", label: "面试反馈", definition: "面试结束至首份可见反馈", unit: "场面试", ...timeSample(cohort.flatMap(item => item.feedbackHours)) },
    { id: "acceptance", label: "录用确认", definition: "首次记录发放至接受录用", unit: "份申请", ...timeSample(cohort.flatMap(item => item.acceptanceHours)) },
  ] as const;
  return {
    asOf, range, funnel, durations, scopeLabel:selected ? [selected.title,selected.organization].filter(Boolean).join(" · ") : "", previousIntake: previousPeriodIntake(reportSource, range),
    mailResumes: summarizeMailResumes(rangedMailResumes, cohort),
    screeningRejection: cohortScreeningRejection(cohort),
    skippedApplications: cohort.filter(item => item.skipped).length,
    offerAcceptance: offerAcceptance(cohort), completionCycle, positions,
    snapshot: {
      positions: workspace.positions.length, activePositions: workspace.positions.filter(item => item.status === "active").length,
      activeApplications: source.activeCount, activeStay: timeSample(facts.flatMap(item => item.stayHours)),
      mailResumes: summarizeMailResumes(allMailResumes, facts),
      screeningRejections: facts.filter(item => item.screeningRejected).length,
      feedback: timeSample(facts.flatMap(item => item.feedbackHours)), offerAcceptance: offerAcceptance(facts),
      completedAnalyses: workspace.analyses.filter(analysisHasOutput).length,
      pendingDocuments: workspace.documents.filter(item => item.status === "needs_review").length,
      failedAnalyses: workspace.analyses.filter(item => item.status === "failed").length,
      incompletePositions: workspace.positions.filter(item =>
        !item.title?.trim() || item.title === "待确认岗位" || !item.businessUnit?.trim() || item.businessUnit === "待确认中心"
        || !item.department?.trim() || item.department === "待确认部门").length,
    },
  };
}

export type RecruitmentAnalyticsReport = ReturnType<typeof buildRecruitmentReport>;

export function formatConversion(ratio: number | null) {
  if (ratio === null) return "—";
  if (ratio > 0 && ratio < 0.001) return "不足 0.1%";
  if (ratio > 0.999 && ratio < 1) return "超过 99.9%";
  return Number((ratio * 100).toFixed(1)) + "%";
}

export function formatAnalyticsDuration(hours: number | null) {
  if (hours === null) return "—";
  if (hours > 0 && hours < 1 / 60) return "不足 1 分钟";
  if (hours < 1) return Math.round(hours * 60) + " 分钟";
  if (hours < 24) return Number(hours.toFixed(1)) + " 小时";
  return Number((hours / 24).toFixed(1)) + " 天";
}

export function recruitmentAnalyticsCsv(report: RecruitmentAnalyticsReport) {
  const { range, funnel, durations, positions, mailResumes, screeningRejection, offerAcceptance: offers, completionCycle, previousIntake } = report;
  const rows: Array<Array<string | number>> = [
    ["招聘数据分析", "按申请创建日期归集（北京时间）"],
    ["数据范围", "当前工作区已载入的可见申请和阶段记录。数据量较大时，较早记录可能不全。"],
    ...(report.scopeLabel ? [["岗位范围",report.scopeLabel]] : []),
    ["开始日期", range.start || "不限"], ["结束日期", range.end || "不限"],
    ["统计截至", new Date(report.asOf).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })],
    ...(previousIntake ? [["此前等长区间", previousIntake.start, previousIntake.end, "入库申请数", previousIntake.count]] : []), [],
    ["指标", "结果", "样本"],
    ["邮箱简历数", mailResumes.total, mailResumes.source === "inbox" ? `已入库 ${mailResumes.imported} 份 · 待处理 ${mailResumes.pending} 份` : `来自招聘邮箱的入库申请 / 共 ${funnel[0].count} 份`],
    ["简历不通过率", formatConversion(screeningRejection.rate), `${screeningRejection.count} 份简历不通过 / ${funnel[0].count} 份申请`],
    ["面试转化率", formatConversion(funnel[1].conversion), funnel[0].count + " 份申请"],
    ["录用通知书接受率", formatConversion(offers.sent ? offers.accepted / offers.sent : null), offers.sent + " 份有发放记录的申请"],
    ["任务完成周期", formatAnalyticsDuration(completionCycle.medianHours), completionCycle.samples + " 份已入职申请"],
    ["面试反馈中位数", formatAnalyticsDuration(durations[2].medianHours), durations[2].samples + " 场面试"], [],
    ["招聘转化漏斗", "数量", "上一步数量", "上一步转化率"],
    ["邮箱简历", mailResumes.total, "", mailResumes.source === "inbox" ? "收件入口" : "邮箱来源"],
    ...funnel.map((stage, index) => {
      if (index === 0) {
        const showMailRate = mailResumes.source === "inbox" && mailResumes.total > 0;
        return [stage.label, stage.count, showMailRate ? mailResumes.total : "", showMailRate ? formatConversion(mailResumes.imported / mailResumes.total) : "基准"];
      }
      return [stage.label, stage.count, funnel[index - 1].count, formatConversion(stage.conversion)];
    }),
    ["简历不通过（初筛流失）", screeningRejection.count, funnel[0].count, formatConversion(screeningRejection.rate)],
    ["缺少连续环节记录的申请", report.skippedApplications], [],
    ["阶段耗时", "计算区间", "中位数（小时）", "样本数", "样本单位"],
    ...durations.map(stage => [stage.label, stage.definition, stage.medianHours === null ? "" : Number(stage.medianHours.toFixed(4)), stage.samples, stage.unit]), [],
    ["岗位", "组织", "邮箱简历", "入库申请", "简历不通过", "简历不通过率", "进入面试", "面试转化率", "实际入职", "任务完成周期（小时）", "完成样本数"],
    ...positions.map(p => [p.title, p.organization, p.mailResumes, p.applications, p.screeningRejections, formatConversion(p.screeningRejections / p.applications),
      p.interviews, formatConversion(p.interviews / p.applications), p.hires,
      p.completionCycle.medianHours === null ? "" : Number(p.completionCycle.medianHours.toFixed(4)), p.completionCycle.samples]),
  ];
  return rows.map(row => row.map(value => {
    const raw = String(value);
    const cell = /^[\s\uFEFF]*[=+@-]/u.test(raw) ? "'" + raw : raw;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
}
