import type { Metadata } from 'next';
import Link from 'next/link';
import { hasCapability } from '../../auth/capabilities';
import { requireSingleUser } from '../../auth/singleUserAuth';
import { PermissionState } from '../../components/access/AccessState';
import { BreadcrumbSeparator, PageShell } from '../../components/ui/PageShell';
import { ButtonLink } from '../../components/ui/Button';
import { canMonitorHrBot, parseMonitorQuery } from '../../../features/hrBotMonitoring/contracts';
import { listMonitorRecords } from '../../../db/hrBotMonitoring';
import { HrBotMonitor } from './HrBotMonitor';
import './hr-bot.css';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'HR 问答日志｜FORGE'};
export default async function HrBotMonitorPage() {
  const session = await requireSingleUser('/profile/hr-bot');
  const role = session.displayRole ?? session.role;
  const canViewLogs = canMonitorHrBot(role);
  const canManageLeaveBalance = hasCapability(role, 'hrBot.leaveBalance.manage');
  if (!canViewLogs && !canManageLeaveBalance) {
    return <PermissionState title="HR 问答日志" reason="仅所有者和站点管理员可以查看本企业员工问答记录。" />;
  }
  const initialData = canViewLogs ? await listMonitorRecords(session, parseMonitorQuery(new URLSearchParams())) : null;
  return <PageShell className="hr-monitor-shell" density="compact" title="HR 问答日志"
    breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><Link href="/profile">个人中心</Link><BreadcrumbSeparator /><span aria-current="page">HR 问答日志</span></>}
    actions={<>
      {canManageLeaveBalance && <ButtonLink href="/admin/hr-bot-leave-balances" variant={canViewLogs ? "secondary" : "primary"}>假期余额</ButtonLink>}
      <ButtonLink href="/profile" variant="secondary">返回个人中心</ButtonLink>
    </>}>
    {initialData && <HrBotMonitor initialData={initialData} />}
  </PageShell>;
}
