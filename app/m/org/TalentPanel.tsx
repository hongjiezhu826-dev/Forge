import { ReadableText } from "../../components/ui/ReadableText";
import { env } from "cloudflare:workers";
import type { AccessManifest } from "../../auth/accessTypes";
import type { TenantScope } from "../../../db/accountGroupTypes";
import { nineBoxEmployees } from "../../../db/talentMap/nineBox";
import { listMapRoles } from "../../../db/talentMap/roles";
import { listSuccessionRosterSummaries } from "../../../db/talentMap/successionRoster";
import { personalActions } from "../../../db/talentMap/internalPersonal";
import { NineBoxPanel } from "./NineBoxPanel";
import { SuccessionRow } from "./SuccessionRow";

export async function TalentPanel({ scope, manifest }: { scope: TenantScope; manifest: AccessManifest }) {
  if (!manifest.capabilities.talentMap.canView) return <section className="m-card"><h2>人才地图</h2><p>本账号暂无可查看的人才盘点和个人发展行动。</p></section>;
  if (manifest.scopeSummary.includes("talent-map:personal-actions")) {
    const actions = await personalActions(env.DB, scope);
    return <section className="m-card"><h2>我的发展行动</h2>{actions.map(a => <div key={a.id}><b>{a.task}</b><ReadableText text={a.acceptance} /><small>{a.due}</small></div>)}</section>;
  }
  const [{ employees, canEdit }, roles] = await Promise.all([nineBoxEmployees(env.DB, scope), listMapRoles(env.DB, scope)]);
  const internal = roles.filter(r => r.internal);
  const summaries = await listSuccessionRosterSummaries(env.DB, scope, internal, true);
  const pending = internal.filter(role => !summaries.has(role.id)).length;
  return <><NineBoxPanel canEdit={canEdit} people={employees.map(({id,name,departmentName,assessment})=>({
    id,name,department:departmentName,
    assessment:assessment && {version:assessment.version, performance:assessment.performance, potential:assessment.potential},
  }))}/>
    <header className="m-org-heading"><h2>关键岗继任梯队</h2><small>{internal.length} 个岗位{pending > 0 && " · 待盘点 " + pending + " 岗"}</small></header>
    <div className="m-card m-org-group">{internal.map(role => <SuccessionRow key={role.id} roleId={role.id} title={role.title}
      department={[role.centerName, role.departmentName].filter(Boolean).join(" / ")} count={summaries.get(role.id)?.successionRoster.successors}/>)}
      {!internal.length && <p className="m-org-empty">当前范围暂无关键岗位。</p>}</div></>;
}
