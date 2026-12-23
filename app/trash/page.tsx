import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";
import { OperationsWorkspace } from "../operations/OperationsWorkspace";
import "../operations/operations.css";

export const dynamic = "force-dynamic";

export default async function TrashPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const session = await requireSingleUser("/trash");
  const { capabilities } = await resolveAccessManifest(session);
  if (!capabilities.operations.canView) {
    return <PermissionState reason={capabilities.operations.reason} title="回收站" />;
  }
  const aiAccess = capabilities["ai.runs"];
  const params=await searchParams;
  return <OperationsWorkspace initialAiAccess={aiAccess} key="trash" initialFocus={typeof params.focus === "string" ? params.focus : ""} initialTab="trash" />;
}
