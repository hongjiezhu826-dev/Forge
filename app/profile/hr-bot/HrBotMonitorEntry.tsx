'use client';
import { lazy, Suspense, useState } from 'react';
import Link from '../../components/ui/MotionLink';
import { hasCapability } from '../../auth/capabilities';
import { ButtonLink } from '../../components/ui/Button';
import { DialogPresence, Drawer, OverlayHeader, OverlayBody } from '../../components/ui/Dialog';
import { Bot } from 'lucide-react';
import { ToneTooltip } from '../../../vendor/tone/ui/tooltip';
import { canMonitorHrBot } from '../../../features/hrBotMonitoring/contracts';

const HrBotMonitorPreview = lazy(async () => ({
  default: (await import('./HrBotMonitor')).HrBotMonitorPreview,
}));

export function HrBotMonitorEntry({ role, active = false, collapsed = false }: { role: unknown; active?: boolean; collapsed?: boolean }) {
  const [open, setOpen] = useState(false);
  const canViewLogs = canMonitorHrBot(role);
  const canManageLeaveBalance = hasCapability(role, 'hrBot.leaveBalance.manage');
  if (!canViewLogs && !canManageLeaveBalance) return null;
  return <div className="global-app-nav-footer">
    <ToneTooltip content="HR 问答日志" side="right" disabled={!collapsed}>
      <Link href="/profile/hr-bot" className={`global-app-link${active ? ' is-active' : ''}`}
        aria-label="HR 问答日志" title={collapsed ? undefined : "HR 问答日志"} aria-current={active ? 'page' : undefined}
        aria-haspopup={canViewLogs && !active ? 'dialog' : undefined} onClick={event => {
          if (!canViewLogs || active || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.focus();
          setOpen(true);
        }}>
        <Bot aria-hidden="true" size={16} strokeWidth={1.8} />{!collapsed && <span>HR 问答日志</span>}
      </Link>
    </ToneTooltip>
    <DialogPresence>{open && canViewLogs && <Drawer open size="xl" ariaLabel="HR 问答日志" className="hr-monitor-preview" onClose={() => setOpen(false)}>
      <Suspense fallback={<>
        <OverlayHeader title="HR 问答日志" deepLinkHref="/profile/hr-bot" onClose={() => setOpen(false)} />
        <OverlayBody><p role="status">正在加载日志…</p></OverlayBody>
      </>}>
        <HrBotMonitorPreview onClose={() => setOpen(false)}
          actions={canManageLeaveBalance && <ButtonLink size="small" href="/admin/hr-bot-leave-balances">假期余额</ButtonLink>} />
      </Suspense>
    </Drawer>}</DialogPresence>
  </div>;
}
