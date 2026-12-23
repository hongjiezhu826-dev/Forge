import type { ReactNode } from "react";
import { requireSingleUser } from "../auth/singleUserAuth";
import { resolveAccessManifest } from "../auth/accessManifest";
import type { CapabilityAccess } from "../auth/accessTypes";
import { PermissionState } from "../components/access/AccessState";
import { ModuleConstructionCover } from "../components/access/ModuleConstructionCover";
export type Search = Record<string, string | string[] | undefined>;
export function listQuery(search: Search) {
  const params = new URLSearchParams();
  for (const key of [
    "page",
    "search",
    "stage",
    "department",
    "departmentId",
    "manager",
    "assignee",
    "from",
    "to",
    "overdue",
    "attention",
    "view",
    "employeeId",
  ]) {
    const val = search[key];
    if (typeof val === "string" && val) params.set(key, key==="stage" && val==="approval" ? "closing" : val);
  }
  return params.toString();
}
export async function protectedPage(
  path: string,
  render: (access: CapabilityAccess, session: Awaited<ReturnType<typeof requireSingleUser>>) => ReactNode | Promise<ReactNode>,
) {
  const session = await requireSingleUser(path);
  const access = (await resolveAccessManifest(session)).capabilities.probation;
  if (access.state === "temporarily-closed")
    return <ModuleConstructionCover title="试用期管理" />;
  if (!access.canView)
    return <PermissionState reason={access.reason} title="试用期管理" />;
  return render(access, session);
}
