import { isMyInterviewerRef } from "./interviewerIdentity";
import { applicationPosition } from "./applicationNextAction";
import type { RecruitmentApplication, RecruitmentCandidate, RecruitmentWorkspace } from "./recruitmentTypes";

export const unavailableCandidateMessage = "这份候选人档案不存在或当前账号无法查看。";

export function candidatePositionCategories(workspace: RecruitmentWorkspace, candidate: RecruitmentCandidate) {
  return (candidate.positionCategoryIds ?? []).flatMap(id => workspace.positions.find(position => position.id === id) ?? []);
}

export function positionsWithoutApplication(workspace: RecruitmentWorkspace, candidate: RecruitmentCandidate, applications: RecruitmentApplication[]) {
  const applied = new Set(applications.map(application => applicationPosition(workspace, application)?.id));
  return candidatePositionCategories(workspace, candidate).filter(position => !applied.has(position.id));
}

export function recruitmentWorkspaceApiHref(candidateId?: string | null) {
  return candidateId ? "/api/recruitment-os?" + new URLSearchParams({ candidateId }) : "/api/recruitment-os";
}

export function candidateCardRecords(workspace: RecruitmentWorkspace, candidateId: string, access?: "assignment" | "interview") {
  const applications = workspace.applications.filter(item => item.candidateId === candidateId);
  const applicationIds = new Set(applications.map(item => item.id));
  const interviews = workspace.interviews.filter(item => applicationIds.has(item.applicationId) && item.status !== "cancelled" &&
    (access !== "interview" || Boolean(item.feedbackMode) || item.interviewers.some(ref => isMyInterviewerRef(workspace, ref))));
  const visible = access === "interview" ? interviews.length > 0 : access === "assignment" ? applications.length > 0 : true;
  const candidate = visible ? workspace.candidates.find(item => item.id === candidateId && item.status !== "deleted") : undefined;
  return { candidate, applications, interviews };
}
