import type { Metadata } from "next";
import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";
import { OperationsWorkspace } from "../operations/OperationsWorkspace";
import { returnToRecycle } from "../../lib/operations/recycleNavigation";
import "../operations/operations.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "待办事项｜FORGE HR OS" };
export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSingleUser("/inbox");
  const { capabilities } = await resolveAccessManifest(session);
  if (!capabilities.operations.canView) {
    return <PermissionState reason={capabilities.operations.reason} title="待办事项" />;
  }
  const aiAccess = capabilities["ai.runs"];
  const params = await searchParams;
  const owner = typeof params.owner === "string" ? params.owner : "all";
  const status = typeof params.status === "string" ? params.status : "pending";
  const period = typeof params.period === "string" ? params.period : "";
  const focus = typeof params.focus === "string" ? params.focus : "";
  return <OperationsWorkspace
    key={JSON.stringify([session.userId, session.accountGroup?.accountGroupId, owner, status, period, focus])}
    initialAiAccess={aiAccess}
    initialTab="inbox"
    initialFocus={focus}
    initialOwner={owner}
    initialStatus={status}
    initialPeriod={period}
    returnToTrash={returnToRecycle(params)}
  />;
}
