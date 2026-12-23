import { canEnter, type AccessManifest } from "../../auth/accessTypes";
import type { UserRole } from "../../auth/roles";

export const recruitmentTabs = {
  candidates: "候选人", interviews: "面试管理", offers: "OFFER与背调",
  jobs: "岗位库", mail: "简历收件箱", bin: "回收站",
} as const;

export type RecruitmentTab = keyof typeof recruitmentTabs;
export function mobileRecruitmentAccess(manifest: AccessManifest, role: UserRole): { canView: boolean; allowed: RecruitmentTab[] } {
  const access = manifest.capabilities.recruitment;
  const canView = canEnter(manifest, "recruitment") && access.state !== "temporarily-closed" && access.canView && role !== "visitor";
  let allowed: RecruitmentTab[] = ["candidates", "interviews", "offers", "jobs", "mail", "bin"];
  if (!canView) allowed = [];
  else if (access.state === "read-only" && !manifest.scopeSummary.includes("recruitment:managed-departments")) allowed = ["interviews"];
  else if (manifest.scopeSummary.includes("recruitment:assigned-work")) allowed = ["candidates", "interviews", "jobs"];
  else if (role === "department_manager") allowed = ["candidates", "interviews", "offers", "jobs"];
  return { canView, allowed };
}

export type RecruitmentRoute = {
  tab: RecruitmentTab;
  candidateId?: string;
  applicationId?: string;
  interviewId?: string;
  task?: 'feedback';
  jobId?: string;
  mailId?: string;
  archiveId?: string;
};

export function recruitmentRoute(params: URLSearchParams): RecruitmentRoute {
  const raw = params.get("tab") || params.get("view") || "candidates";
  const aliases: Record<string, RecruitmentTab> = { applications: "candidates", inbox: "mail", recycle: "bin" };
  const tab = Object.hasOwn(recruitmentTabs, raw) ? raw as RecruitmentTab : Object.hasOwn(aliases, raw) ? aliases[raw] : "candidates";
  return {
    tab, candidateId: params.get("candidateId") || undefined, applicationId: params.get("applicationId") || undefined, interviewId: params.get("interviewId") || undefined,
    ...(tab === 'interviews' && params.get('interviewId') && params.get('task') === 'feedback' ? { task: 'feedback' } : {}),
    jobId: params.get("jobId") || undefined, mailId: params.get("mailId") || undefined, archiveId: params.get("archiveId") || undefined,
  };
}

export function mobileRecruitmentHref(route: RecruitmentRoute) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(route)) if (value) params.set(key, value);
  return "/m/recruitment?" + params;
}

export function recruitmentWorkspaceHref(view: string, fields: Record<string, string> = {}, candidateId?: string) {
  return "/recruitment?" + new URLSearchParams({ view, workspace: "full", ...fields, ...(candidateId && { candidateId }) });
}
