import type { Metadata } from "next";
import Link from "next/link";
import { returnToRecycle } from "../../lib/operations/recycleNavigation";
import { ButtonLink } from "../components/ui/Button";

import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import {listTenantUserDirectory} from '../../db/tenantDirectory';
import { PermissionState } from "../components/access/AccessState";
import { BreadcrumbSeparator, PageShell } from "../components/ui/PageShell";
import { listReadableProjectHubs } from "../../db/projectHubs";
import { ProjectHubWorkspace } from "./ProjectHubWorkspace";
import "./projects.css";
import "./delivery.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "项目管理｜FORGE HR OS",
  description: "统一推进项目目标、责任人、关键里程碑与下一步行动。",
};

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    actionId?: string;
    create?: string;
    template?: string;
    stakeholder?: string;
    stakeholderView?: string;
    from?: string;
  }>;
}) {
  const query = await searchParams;
  const session = await requireSingleUser(query.id && query.actionId
    ? `/projects?id=${encodeURIComponent(query.id)}&actionId=${encodeURIComponent(query.actionId)}`
    : "/projects");
  const access = (await resolveAccessManifest(session)).capabilities.projects;
  if (!access.canView) {
    return <PermissionState reason={access.reason} title="项目管理" />;
  }
  const trashHref = returnToRecycle(query);
  const [projects, activeAccounts] = await Promise.all([
    listReadableProjectHubs(session.username, session.role, session.accountGroup),
    listTenantUserDirectory(session),
  ]);
  const accountOptions = activeAccounts.map(({ username, displayName }) => ({
    username,
    displayName,
  }));
  if (trashHref && query.id && !projects.some(project => project.id === query.id)) {
    return <PageShell title="项目管理" breadcrumbs={<><Link href="/today">工作台</Link><BreadcrumbSeparator /><span aria-current="page">项目管理</span></>} actions={<ButtonLink href={trashHref}>返回回收站</ButtonLink>}><p role="status">项目已移除或不在当前可见范围。</p></PageShell>;
  }
  if (query.actionId && !projects.find(project => project.id === query.id)?.actions.some(action => action.id === query.actionId)) {
    return <PageShell title="项目管理" actions={<ButtonLink href="/projects">查看项目列表</ButtonLink>}>
      <p role="status">任务已移除或不在当前可见范围。</p>
    </PageShell>;
  }
  return <ProjectHubWorkspace
    initialNow={new Date()}
    returnToTrash={trashHref}
    initialActionId={query.actionId}
    accountOptions={accountOptions}
    currentDisplayName={session.displayName}
    currentUsername={session.username}
    initialCreate={query.create === "direct" ? "direct" : query.create === "draft" ? "draft" : ""}
    initialId={query.id ?? ""}
    initialProjects={projects}
    initialTemplateId={query.template ?? ""}
    initialStakeholderId={query.stakeholder ?? ""}
    initialStakeholderView={query.stakeholderView ?? ""}
    role={session.role}
  />;
}
