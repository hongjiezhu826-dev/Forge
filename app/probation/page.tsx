import { Workspace } from "./Workspace";
import { env } from "cloudflare:workers";
import { redirect } from "next/navigation";
import { requireTenantScope } from "../auth/accountGroupContext";
import { employeeProbationTargets } from "../../db/probation/people";
import { TalentPageShell } from "../talent-development/TalentPageShell";
import { protectedPage, listQuery, type Search } from "./entry";
import "./probation.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "试用期管理｜FORGE HR OS" };
export default async function ProbationPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const query = await searchParams;
  const returnQuery = listQuery(query);
  return protectedPage(
    "/probation" + (returnQuery ? "?" + returnQuery : ""),
    async (access, session) => {
      const employeeId = typeof query.employeeId === "string" ? query.employeeId : "";
      if (employeeId) {
        const [target] = await employeeProbationTargets(env.DB, requireTenantScope(session), [employeeId]);
        if (target && "caseId" in target) redirect("/probation/" + encodeURIComponent(target.caseId));
        if (!target) return <TalentPageShell module="probation"><p role="status">这名员工当前没有可办理的试用档案。</p></TalentPageShell>;
      }
      return <Workspace
        key={returnQuery}
        initialQuery={returnQuery}
        initialCanCreate={access.canCreate}
      />;
    },
  );
}
