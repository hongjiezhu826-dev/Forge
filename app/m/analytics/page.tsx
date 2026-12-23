import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireTenantScope } from "../../auth/accountGroupContext";
import { resolveAccessManifest } from "../../auth/accessManifest";
import { requireSingleUser } from "../../auth/singleUserAuth";
import { archiveStatusLabel } from "../../admin/employees/archiveFields";
import { MobileSectionFrame } from "../org/MobileSectionFrame";
import { readMobileRoster } from "../org/roster";
import { FunnelPanel } from "./FunnelPanel";
import { OrganizationPanel, type CertificationCenter } from "./OrganizationPanel";
import { PayrollPanel } from "./PayrollPanel";
import { readMonthlyPayroll } from "./payrollData";
import { analyticsSections } from "./sections";
import "./mobile-analytics.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "数据洞察｜FORGE 移动工作台" };

export default async function MobileAnalyticsPage({ searchParams }: {
  searchParams?: Promise<{ section?: string; position?: string }>;
}) {
  const query = await searchParams;
  const session = await requireSingleUser("/m/analytics");
  const manifest = await resolveAccessManifest(session);
  const scope = requireTenantScope(session);
  const sections = analyticsSections(scope.effectiveRole, manifest);
  const selected = sections.find(s => s.value === query?.section);
  if (query?.section && !selected && sections.length) redirect("/m/analytics?section=" + sections[0].value);
  const section = (selected ?? sections[0])?.value ?? "";
  const now = new Date();
  let content;
  if (section === "pay") {
    content = <PayrollPanel data={await readMonthlyPayroll(session, now)} scopeLabel="员工档案"/>;
  } else if (section === "funnel") {
    content = <FunnelPanel session={session} position={query?.position}/>;
  } else if (section === "org") {
    const { employees, scopeLabel } = await readMobileRoster(session, manifest, true);
    const centers = new Map<string, CertificationCenter>();
    for (const employee of employees) {
      const name = employee.centerName || "未分配中心";
      const center: CertificationCenter = centers.get(name) ?? { name, passed: 0, results: {}, people: [] };
      const certified = employee.qualificationResult === "pass";
      const label = certified ? "已认证" : employee.inReview ? "评审中" :
        employee.qualificationResult ? archiveStatusLabel(employee.qualificationResult) : "待认证";
      center.people.push({ id: employee.id, name: employee.name, position: employee.position, status: label });
      center.passed += Number(certified);
      center.results[label] = (center.results[label] || 0) + 1;
      centers.set(name, center);
    }
    content = <OrganizationPanel centers={[...centers.values()]} scopeLabel={scopeLabel}/>;
  } else {
    content = <section className="m-card">当前账号没有数据洞察访问权限。</section>;
  }
  return <MobileSectionFrame analyticsTabs={sections} section={section}>{content}</MobileSectionFrame>;
}
