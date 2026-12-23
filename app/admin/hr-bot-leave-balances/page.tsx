import type { Metadata } from "next";
import { env } from "cloudflare:workers";
import { hasCapability } from "../../auth/capabilities";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { PermissionState } from "../../components/access/AccessState";
import { listLeaveSnapshots } from "../../../db/hrBotLeaveBalances";
import { LeaveBalanceWorkspace } from "./LeaveBalanceWorkspace";
import "./leave-balances.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "假期余额｜FORGE HR OS" };

export default async function LeaveBalancePage() {
  const session = await requireSingleUser("/admin/hr-bot-leave-balances");
  const scope = requireTenantScope(session);
  if (!hasCapability(scope.effectiveRole, "hrBot.leaveBalance.manage")) {
    return <PermissionState title="假期余额" reason="当前账号没有假期余额管理权限。" />;
  }
  return <LeaveBalanceWorkspace initialSnapshots={await listLeaveSnapshots(env.DB, scope)} />;
}
