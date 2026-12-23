import { redirect } from "next/navigation";
import { hasOwnerPermissions } from "../auth/roles";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";
import { legacyBusinessQuery, type BusinessSearchParams } from "../login/returnTo";
export const dynamic = "force-dynamic";
export default async function FilesPage({ searchParams }: { searchParams: Promise<BusinessSearchParams> } = { searchParams: Promise.resolve({}) }) {
  const params = legacyBusinessQuery(await searchParams);
  const session = await requireSingleUser(`/files${params.size ? `?${params.toString()}` : ""}`);
  if (hasOwnerPermissions(session.role)) {
    params.set("tab", "attachments");
    redirect(`/admin/users?${params.toString()}`);
  }
  return <PermissionState reason="当前账号暂无全局附件治理权限。" title="全局附件治理" />;
}
