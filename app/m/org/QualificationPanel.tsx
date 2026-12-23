import { ReadableText } from "../../components/ui/ReadableText";
import type { AuthenticatedUser } from "../../auth/singleUserAuth";
import type { AccessManifest } from "../../auth/accessTypes";
import { getMyQualification } from "../../../db/qualification/selfView";
import { getScopedQualificationWorkspace } from "../../../db/qualificationScopedAccess";
import { hasQualificationOwnerAuthority } from "../../qualification/accessPolicy";
import type { QualificationStandard } from "../../qualification/types";
import { ExpectedHttpError } from "../../../lib/server/httpErrors";
import { DetailRow } from "./DetailRow";

function Standards({ standards }: { standards: QualificationStandard[] }) {
  return <><header className="m-org-heading"><h2>岗位资格标准</h2><small>{standards.length} 份</small></header>
    <div className="m-card m-org-group">{standards.map(s => <DetailRow key={s.id} title={s.position} badge="已发布"
      subtitle={[s.departmentName, s.version, s.levels.length + " 个等级"].filter(Boolean).join(" · ")}>
      {s.levels.map(level => <details key={level.level}><summary>{[level.level, level.title].filter(Boolean).join(" · ")}</summary>
        {level.summary && <ReadableText text={level.summary} />}
        {level.requirements.map(item => <div key={item.id}><b>{[item.dimension, item.name].filter(Boolean).join(" · ")}</b><ReadableText text={item.description} /></div>)}</details>)}
    </DetailRow>)}{!standards.length && <p className="m-org-empty">当前范围暂无已发布的岗位资格标准。</p>}</div></>;
}

export async function QualificationPanel({ session, manifest }: { session: AuthenticatedUser; manifest: AccessManifest }) {
  if (!manifest.capabilities.qualification.canView) return <p className="m-card">当前账号没有任职资格访问权限。</p>;
  if (hasQualificationOwnerAuthority(session.role) || manifest.scopeSummary.includes("qualification:managed-departments")) {
    const { workspace } = await getScopedQualificationWorkspace(session);
    return <Standards standards={workspace.standards.filter(s => s.status === "published")}/>;
  }
  if (manifest.scopeSummary.includes("qualification:assigned-reviews")) return <section className="m-card"><h2>我的评审</h2>
    <a href="/qualification?tab=reviews">打开分配给我的评审 ↗</a></section>;
  const mine = await getMyQualification(session).catch(error => {
    if (error instanceof ExpectedHttpError && error.kind === "resource_not_found") return null;
    throw error;
  });
  if (!mine) return <p className="m-card">尚未找到与当前账号绑定的资格档案。</p>;
  return <><section className="m-card m-org-personal"><small>我的任职资格</small><h2>{mine.profile.name} · {mine.profile.position}</h2>
    <p>当前资格等级 · {mine.profile.currentLevel || "尚未认证"}</p></section><Standards standards={mine.standards}/></>;
}
