import type { Metadata } from "next";
import { activeUserRole, ROLE_DISPLAY_LABELS } from "../../auth/roles";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { resolveAccessManifest } from "../../auth/accessManifest";
import { canMonitorHrBot } from "../../../features/hrBotMonitoring/contracts";
import { hasCapability } from "../../auth/capabilities";
import { MobileMeClient } from "./MobileMeClient";
import { readMobileWork } from "../today/workData";
import "./mobile-me.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "更多与助手｜FORGE 移动工作台" };

export default async function MobileMePage({ searchParams }: { searchParams?: Promise<{ section?: string }> } = {}) {
  const query = await searchParams;
  const initialSection = query?.section === "site" || query?.section === "account" ? query.section : "ai";
  const session = await requireSingleUser(initialSection === "ai" ? "/m/me" : `/m/me?section=${initialSection}`);
  const manifest = await resolveAccessManifest(session);
  const role = session.displayRole ?? session.role;
  const roleLabel = ROLE_DISPLAY_LABELS[activeUserRole(role)];
  const capabilities = manifest.capabilities;
  const scopes = new Set(manifest.scopeSummary.split(", "));
  const recruitmentScope = scopes.has("recruitment:all-members") ? "本企业全部招聘业务"
    : scopes.has("recruitment:managed-departments") ? "负责部门的招聘业务"
    : scopes.has("recruitment:assigned-work") ? "分配给本人的岗位与任务"
    : scopes.has("recruitment:assigned-directory-interviews") ? "本人受邀面试" : "暂无招聘授权";
  const work = capabilities["ai.execute"].canView ? await readMobileWork(session, manifest) : null;
  return <MobileMeClient
    key={initialSection} initialSection={initialSection} roleLabel={roleLabel} recruitmentScope={recruitmentScope}
    displayName={session.displayName || session.username} username={session.username}
    canCheckHrBot={canMonitorHrBot(role)} canCheckLeave={hasCapability(role, "hrBot.leaveBalance.manage")}
    context={work ? {
      date: work.today, jobs: work.recruitment?.canViewJobs ? work.recruitment.jobs : undefined, schedule: work.recruitment?.schedule, mailSource: work.recruitment?.mailSource,
      tasks: work.tasks.map(({ title, detail, due, priority, approval }) => ({ title, detail, due, priority, approval })),
      staff: work.staff,
    } : null}
    siteModules={[
      ...(capabilities.projects.canView ? [{ title: "项目管理", href: "/projects", detail: "项目、任务与交付件" }] : []),
      ...(capabilities.operations.canView && session.role !== "visitor" ? [{ title: "物品领用", href: "/administration", detail: "领用申请与审批记录" }] : []),
      ...(capabilities.knowledge.canView ? [{ title: "知识中心", href: "/knowledge-hub", detail: "已授权的资料与制度" }] : []),
      ...(capabilities.operations.canView ? [{ title: "站内私信", href: "/m/inbox?section=messages", detail: "自己的消息与会话" }] : []),
      ...(capabilities.operations.canView && session.role !== "visitor" ? [{ title: "人才测评", href: "/talent-assessment", detail: "潜能发挥度、潜能上限与双测综合报告" }] : []),
      ...(capabilities["accounts.governance"].canView ? [{ title: "系统治理", href: "/admin/users", detail: "账号与权限、资料和测评管理" }] : []),
    ]}
  />;
}
