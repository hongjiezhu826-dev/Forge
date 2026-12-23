import { hasCapability } from "../auth/capabilities";
import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";
import { TalentPageShell } from "../talent-development/TalentPageShell";
import { TalentAssessmentWorkspace } from "./TalentAssessmentWorkspace";
import "../profile/assessment/assessment.css";
import "../admin/users/assessment-governance.css";
import "./talent-assessment.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "人才测评｜FORGE HR OS",
  description: "潜能发挥度测评、潜能上限与方向测评、双测综合报告及测评分发工作台。",
};

export default async function TalentAssessmentPage() {
  const session = await requireSingleUser("/talent-assessment");
  const { capabilities } = await resolveAccessManifest(session);
  if (session.role === "visitor" || !capabilities.operations.canView) {
    return <PermissionState reason={capabilities.operations.reason} title="人才测评" />;
  }
  const canDistribute = hasCapability(session.accountGroup?.effectiveRole, "assessment.governance");

  return (
    <TalentPageShell module="assessment" className="assessment-page ta-page" density="comfortable">
      <TalentAssessmentWorkspace canDistribute={canDistribute} />
    </TalentPageShell>
  );
}
