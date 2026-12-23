import { redirect } from "next/navigation";
import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";

export const dynamic = "force-dynamic";
export const metadata = { title: "人才发展中心｜FORGE HR OS" };

export default async function TalentDevelopmentPage() {
  const session = await requireSingleUser("/talent-development");
  const { capabilities, scopeSummary } = await resolveAccessManifest(session);
  if (scopeSummary.includes("qualification:assigned-reviews")) redirect("/qualification?tab=reviews");
  if (scopeSummary.includes("qualification:self")) redirect("/qualification");
  if (capabilities.qualification.canView) redirect("/qualification?tab=standards");
  if (scopeSummary.includes("talent-map:personal-actions")) redirect("/talent-map?view=actions");
  if (capabilities.talentMap.canView) redirect("/talent-map");
  if (capabilities.probation.canView) redirect("/probation");
  return <PermissionState title="人才发展中心" reason="当前账号没有可查看的人才发展模块。" />;
}
