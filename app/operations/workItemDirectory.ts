import { tenantFetch } from "../../lib/client/tenantFetch";

type AssignmentData = {
  access: { canCreate: boolean; canEdit: boolean };
  session: { username: string };
  directory: { username: string; displayName: string }[];
};

export async function readWorkItemDirectory(signal: AbortSignal): Promise<AssignmentData> {
  const response = await tenantFetch("/api/operations?tab=inbox&owner=assigned&status=pending&limit=20", {
    cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("无法读取经办人名单。");
  return response.json();
}
