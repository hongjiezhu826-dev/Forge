import { beijingDate } from "./applicationNextAction";
import type { RecruitmentApplication, RecruitmentWorkspace } from "./recruitmentTypes";
import { timestampMs } from "./recruitmentTime";

export function activeRecruitmentApplications(workspace: RecruitmentWorkspace) {
  const visibleCandidates = new Set(workspace.candidates.filter(candidate => candidate.status !== "deleted").map(candidate => candidate.id));
  const archived = new Set(workspace.candidateArchives.filter(archive => archive.status === "active").map(archive => archive.applicationId));
  return workspace.applications.filter(app => !app.duplicateScreeningCard && visibleCandidates.has(app.candidateId) && !archived.has(app.id)
    && !["rejected", "withdrawn", "talent_pool", "hired"].includes(app.stage));
}

export function positionActivity(workspace: RecruitmentWorkspace, applications: RecruitmentApplication[]) {
  const requisitions = new Map(workspace.requisitions.map(req => [req.id, req.positionId]));
  const jobs = new Map(workspace.jobs.map(job => [job.id, job.requisitionId]));
  const opened = new Map<string, number>();
  const asOf = timestampMs(workspace.generatedAt);
  for (const job of workspace.jobs) {
    const positionId = requisitions.get(job.requisitionId);
    const start = timestampMs(job.openedAt);
    if (positionId && job.status === "active" && Number.isFinite(start) && start <= asOf) {
      opened.set(positionId, Math.min(start, opened.get(positionId) ?? start));
    }
  }
  const counts = new Map<string, {active: number; interviewing: number}>();
  for (const application of applications) {
    const requisitionId = application.requisitionId || jobs.get(application.jobId || "");
    const positionId = application.positionId || requisitions.get(requisitionId || "");
    if (!positionId) continue;
    const count = counts.get(positionId) ?? {active: 0, interviewing: 0};
    count.active++;
    if (application.stage === "interview") count.interviewing++;
    counts.set(positionId, count);
  }
  return workspace.positions.map(position => {
    const configuredDate = position.recruitmentStartDate?.trim() || "";
    const configuredStart = configuredDate ? timestampMs(configuredDate) : Number.NaN;
    const jobStart = opened.get(position.id);
    const effectiveStart = Number.isFinite(configuredStart) ? configuredStart : jobStart;
    const recruitmentStartDate = configuredDate || (jobStart !== undefined ? beijingDate(jobStart) : "");
    return {
      position,
      active: counts.get(position.id)?.active ?? 0,
      interviewing: counts.get(position.id)?.interviewing ?? 0,
      recruitmentStartDate,
      openDays: position.status === "active" && effectiveStart !== undefined && Number.isFinite(asOf) && effectiveStart <= asOf
        ? Math.floor((asOf - effectiveStart) / 86_400_000) : null,
    };
  });
}

export type PositionActivity = ReturnType<typeof positionActivity>[number];

export function needsApplicants(row: PositionActivity) {
  return row.position.status === "active" && row.position.availableHeadcount > 0 && row.active === 0;
}
