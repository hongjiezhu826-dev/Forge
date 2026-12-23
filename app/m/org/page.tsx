import type { Metadata } from "next";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { resolveAccessManifest } from "../../auth/accessManifest";
import { hasCompensationPermissions } from "../../auth/roles";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { MobileOrgClient } from "./MobileOrgClient";
import { MobileSectionFrame } from "./MobileSectionFrame";
import { ProbationPanel } from "./ProbationPanel";
import { QualificationPanel } from "./QualificationPanel";
import { TalentPanel } from "./TalentPanel";
import { readMobileRoster } from "./roster";
import "./mobile-org.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "组织与人才｜FORGE 移动工作台" };

export default async function MobileOrgPage({ searchParams }: {
  searchParams?: Promise<{ section?: string; page?: string; search?: string; employeeId?: string }>;
}) {
  const query = await searchParams;
  const key = query?.section;
  const section = key === "probation" || key === "qualification" || key === "talent" ? key : "roster";
  const session = await requireSingleUser("/m/org?section=" + section);
  const manifest = await resolveAccessManifest(session);
  const scope = requireTenantScope(session);
  let content;
  if (scope.effectiveRole === "visitor" || scope.effectiveRole === "recruitment_specialist") {
    content = <p className="m-card">当前账号没有员工档案和人才模块访问权限。</p>;
  } else if (section === "probation") {
    const page = Math.max(1, Number.parseInt(query?.page ?? "1", 10) || 1);
    content = manifest.capabilities.probation.canView ? <ProbationPanel scope={scope} page={page}/> : <p className="m-card">当前账号没有试用期访问权限。</p>;
  } else if (section === "qualification") {
    content = <QualificationPanel session={session} manifest={manifest}/>;
  } else if (section === "talent") {
    content = <TalentPanel scope={scope} manifest={manifest}/>;
  } else {
    const { employees, scopeLabel, canOpenArchive } = await readMobileRoster(session, manifest);
    content = <MobileOrgClient employees={employees} scopeLabel={scopeLabel} canOpenArchive={canOpenArchive} canReadPay={hasCompensationPermissions(scope.effectiveRole)} initialEmployeeId={query?.employeeId} focusSearch={query?.search === "1"}/>;
  }
  return <MobileSectionFrame canSearch={scope.effectiveRole !== "visitor" && scope.effectiveRole !== "recruitment_specialist"} section={section}>{content}</MobileSectionFrame>;
}
