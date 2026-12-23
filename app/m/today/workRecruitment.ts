import { activeRecruitmentApplications, positionActivity } from "../../recruitment/positionActivity";
import { beijingDate } from "../../recruitment/applicationNextAction";
import { prepareRecruitmentAnalytics, recruitmentMailResumesForRange } from "../../recruitment/recruitmentAnalyticsModel";
import { timestampMs } from "../../recruitment/recruitmentTime";
import type { RecruitmentWorkspace } from "../../recruitment/recruitmentTypes";
import { interviewerName, isMyInterviewerRef } from "../../recruitment/interviewerIdentity";
import { selectOpenPositions } from "../../../lib/mobile/recruitmentSelectors";

const DAY = 86_400_000;

export function workRecruitment(workspace: RecruitmentWorkspace, now: Date, canViewJobs: boolean) {
  const today = beijingDate(now.getTime());
  const midnight = timestampMs(today);
  const monday = midnight - (new Date(today).getUTCDay() + 6) % 7 * DAY;
  const previous = { start: beijingDate(monday - 7 * DAY), end: beijingDate(monday - DAY) };
  const current = { start: beijingDate(monday), end: today };
  const analytics = canViewJobs ? prepareRecruitmentAnalytics(workspace, now.getTime()) : null;
  const applications = new Map(workspace.applications.map(application => [application.id, application]));
  const candidates = new Map(workspace.candidates.map(candidate => [candidate.id, candidate]));
  const positions = new Map(workspace.positions.map(position => [position.id, position]));
  const requisitions = new Map(workspace.requisitions.map(req => [req.id, req]));
  const activity = new Map((canViewJobs ? positionActivity(workspace, activeRecruitmentApplications(workspace)) : []).map(row => [row.position.id, row]));

  const meetings = workspace.interviews.filter(interview => {
    if (interview.status === "cancelled" || interview.scheduledAt.trim().length <= 10) return false;
    const application = applications.get(interview.applicationId);
    if (application && candidates.get(application.candidateId)?.status === "deleted") return false;
    return canViewJobs || interview.interviewers.some(ref => isMyInterviewerRef(workspace, ref));
  }).map(interview => {
    const application = applications.get(interview.applicationId);
    const req = application && requisitions.get(application.requisitionId);
    const positionId = application?.positionId || req?.positionId || "";
    const candidateName = application && candidates.get(application.candidateId)?.name;
    const timestamp = timestampMs(interview.scheduledAt);
    return {
      id: interview.id, positionId, candidate: candidateName || "候选人", job: positions.get(positionId)?.title || req?.title || "岗位待确认",
      day: Number.isFinite(timestamp) ? beijingDate(timestamp) : "", timestamp,
      round: interview.roundNumber, topic: interview.roundName, duration: interview.durationMinutes, status: interview.status,
      interviewers: interview.interviewers.map(ref => interviewerName(workspace, interview, ref)),
    };
  }).filter(meeting => meeting.day).sort((a, b) => a.timestamp - b.timestamp);
  const latestByJob = new Map(meetings.filter(meeting => {
    const start = activity.get(meeting.positionId)?.recruitmentStartDate;
    return !start || meeting.day >= start;
  }).map(meeting => [meeting.positionId, meeting]));
  const jobs = analytics ? selectOpenPositions(workspace.positions).map(position => {
    const key = "position:" + position.id;
    const latest = latestByJob.get(position.id);
    const before = recruitmentMailResumesForRange(analytics, previous, key);
    const after = recruitmentMailResumesForRange(analytics, current, key);
    return {
      id: position.id, title: position.title, department: position.department, openDays: activity.get(position.id)?.openDays ?? null,
      candidates: activity.get(position.id)?.active ?? 0, lastInterview: latest ? `${latest.candidate} · 第 ${latest.round} 轮` : "",
      before: before.imported, after: after.imported,
    };
  }) : [];
  const schedule = meetings.filter(meeting => meeting.day >= today);
  return { jobs, schedule, today, canViewJobs, mailSource: analytics?.mailResumes ? "收件日期" : "申请创建日期" };
}
