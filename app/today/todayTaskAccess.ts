import type { TodayWorkItem } from "../../db/todaySummary";
import { isWorkflowWorkItem } from "../../lib/operations/workItemPolicy";
import type { AccessManifest } from "../auth/accessTypes";
import { canAdminEditProject, hasOwnerPermissions } from "../auth/roles";
import type { ProjectHub } from "../projects/projectHubTypes";

export function todayTaskAccess(item: TodayWorkItem, manifest: AccessManifest, project: ProjectHub | undefined) {
  const access = manifest.capabilities.operations;
  if (!item.canCompleteHere || !access.canEdit || manifest.role === "visitor" ||
    item.sourceType === "approval" || item.sourceType === "performance" || isWorkflowWorkItem(item.sourceType ?? "")) return null;

  const owner = hasOwnerPermissions(manifest.role);
  const managesProject = owner || Boolean(project && ["sponsor", "pm", "pmo"].includes(project.accessRole) &&
    canAdminEditProject(manifest.role, project.accessRole));
  const creator = item.createdBy.toLowerCase() === item.assignedTo.toLowerCase();
  return {
    canTransfer: !item.projectId || managesProject,
    canRemove: access.canDelete && (owner || creator || Boolean(item.projectId && managesProject)),
  };
}
