import type { Metadata } from "next";

import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { requireTenantScope } from "../auth/accountGroupContext";
import {
  PermissionState,
  ReadOnlyState,
  TemporarilyClosedState,
} from "../components/access/AccessState";
import "../specialists/specialists.css";
import "./recruitment.css";
import "./recruitment-review.css";
import "./recruitment-workbench.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "招聘工作台｜FORGE HR",
  description:
    "贯通招聘需求、负责人分配、候选人申请、面试反馈、逐字稿分析和人工录用决策。",
};

export default async function RecruitmentPage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams ?? {})) if (typeof value === "string") query.set(key, value);
  const session = await requireSingleUser("/recruitment" + (query.size ? "?" + query : ""));
  const manifest = await resolveAccessManifest(session);
  const access = manifest.capabilities.recruitment;
  if (access.state === "request-access") {
    return <PermissionState reason={access.reason} title="招聘管理" />;
  }
  if (access.state === "temporarily-closed") {
    return <TemporarilyClosedState detail={access.reason} title="招聘管理" />;
  }
  if (access.state === "read-only") {
    const { RecruitmentOperatingSystem } = await import("./RecruitmentOperatingSystem");
    return (
      <ReadOnlyState reason={access.reason}>
        <RecruitmentOperatingSystem accountRole={session.role} companyName={session.accountGroup?.accountGroupName}
          organizationDirectory={{centers:[],departments:[],positions:[]}} personalAccess={manifest.scopeSummary.includes("recruitment:managed-departments") ? undefined : "interview"}
          readOnlyAccess suppressReadOnlyBanner username={session.username} />
      </ReadOnlyState>
    );
  }
  if (manifest.scopeSummary.includes("recruitment:assigned-work")) {
    const { RecruitmentOperatingSystem } = await import("./RecruitmentOperatingSystem");
    return <RecruitmentOperatingSystem accountRole={session.role} companyName={session.accountGroup?.accountGroupName}
      organizationDirectory={{centers:[],departments:[],positions:[]}} personalAccess="assignment" username={session.username}/>;
  }
  const [{ listOrganizationDirectory }, { RecruitmentOperatingSystem }] = await Promise.all([
    import("../../db/organizationDirectory"),
    import("./RecruitmentOperatingSystem"),
  ]);
  const organizationDirectory = await listOrganizationDirectory(requireTenantScope(session));
  return <RecruitmentOperatingSystem accountRole={session.role} companyName={session.accountGroup?.accountGroupName} organizationDirectory={organizationDirectory} username={session.username} />;
}
