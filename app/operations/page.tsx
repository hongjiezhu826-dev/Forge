import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";
import { OperationsWorkspace } from "./OperationsWorkspace";
import "./operations.css";

export const dynamic = "force-dynamic";

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ focus?: string }> }) {
  const session = await requireSingleUser("/operations");
  const { operations } = (await resolveAccessManifest(session)).capabilities;
  if (!operations.canView) {
    return <PermissionState reason={operations.reason} title="事务管理" />;
  }
  const params = await searchParams;
  return <OperationsWorkspace initialFocus={params.focus ?? ""} initialTab="overview" />;
}
