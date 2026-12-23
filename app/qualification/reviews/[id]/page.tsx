import { ReadableText } from "../../../components/ui/ReadableText";
import { env } from "cloudflare:workers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QualificationReviewWorkflow } from "../../QualificationReviewWorkflow";
import { resolveAccessManifest } from "../../../auth/accessManifest";
import { canUseQualificationReviews } from "../../../auth/qualificationFormalReview";
import { requireSingleUser } from "../../../auth/singleUserAuth";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { PageShell } from "../../../components/ui/PageShell";
import { TalentBreadcrumbs } from "../../../talent-development/TalentPageShell";
import { ButtonLink } from "../../../components/ui/Button";
import { PersonAvatar } from "../../../components/ui/PersonAvatar";
import { StatusTag } from "../../../components/ui/StatusTag";
import { employeeArchiveHref } from "../../../admin/employees/archiveLocation";
import { getFormalQualificationSource } from "../../../../db/employee/formalQualificationSources";
import { visibleEmployeeArchiveId } from "../../../../db/employeeGovernance";
import { listQualificationReviewWorkflow } from "../../../../db/qualificationReviewWorkflow";
import "../../../professional-workspace.css";
import "../../qualification.css";
import "../../qualification-center.css";
import "./source.css";

export const dynamic = "force-dynamic";
export const metadata = { title:"正式评审记录｜FORGE" };

export default async function QualificationSourcePage({params,searchParams}:{
  params: Promise<{id:string}>;
  searchParams: Promise<{employeeId?:string;archiveQ?:string;archivePage?:string}>;
}) {
  const [{id},q] = await Promise.all([params,searchParams]);
  const title = q.employeeId === undefined ? "正式评审案例" : "正式评审记录";
  const breadcrumbs = <TalentBreadcrumbs parent={<Link href="/qualification">任职资格</Link>}>{title}</TalentBreadcrumbs>;
  if (id.length > 120) notFound();
  if (q.employeeId === undefined) {
    const session = await requireSingleUser(`/qualification/reviews/${encodeURIComponent(id)}`);
    const { capabilities: { qualification } } = await resolveAccessManifest(session);
    if (!qualification.canView || !await canUseQualificationReviews(session)) notFound();
    const workflow = await listQualificationReviewWorkflow(session);
    const item = workflow.cases.find(candidate => candidate.id === id);
    if (!item) notFound();
    return <PageShell className="qualification-source-shell" title={title} breadcrumbs={breadcrumbs} actions={<ButtonLink href="/qualification?tab=reviews">返回评审队列</ButtonLink>}>
      <QualificationReviewWorkflow role={workflow.role} workspace={{ employees: [], standards: [], idps: [] }}
        standalone={{ caseId: id, workflow: { ...workflow, cases: [item] } }} />
    </PageShell>;
  }
  const employeeId = typeof q.employeeId === "string" ? q.employeeId : "";
  if (!employeeId || employeeId.length > 160) notFound();
  const filters = new URLSearchParams({employeeId});
  if (typeof q.archiveQ === "string") filters.set("archiveQ",q.archiveQ);
  if (typeof q.archivePage === "string") filters.set("archivePage",q.archivePage);
  const session = await requireSingleUser(`/qualification/reviews/${encodeURIComponent(id)}?${filters}`);
  const record = await getFormalQualificationSource(env.DB,requireTenantScope(session),employeeId,id);
  if (!record) notFound();
  const archiveId = await visibleEmployeeArchiveId(session, employeeId);
  const returned = archiveId && employeeArchiveHref(archiveId,filters.get("archiveQ") ?? "",Number(filters.get("archivePage"))) + "#qualification-case-" + encodeURIComponent(id);
  return <PageShell className="qualification-source-shell" title={title} breadcrumbs={breadcrumbs} actions={returned ? <ButtonLink href={returned}>返回员工档案</ButtonLink> : undefined}>
    <article className="qualification-final-source">
      <header><PersonAvatar name={record.employeeName} size="lg" /><h2>{record.employeeName} · {record.targetLevel}</h2></header>
      <dl>
        <div><dt>正式结论</dt><dd><StatusTag status={record.decision === "pass" ? "success" : "danger"}>{record.decision === "pass" ? "通过" : "未通过"}</StatusTag></dd></div>
        <div><dt>确认时间</dt><dd><time dateTime={record.decidedAt}>{new Date(record.decidedAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false})}</time></dd></div>
        <div><dt>用人部门确认人</dt><dd>{record.decidedBy}</dd></div>
        <div><dt>已发布标准</dt><dd>{record.standardTitle} · {record.standardVersion}</dd></div>
      </dl>
      <h3>用人部门决定说明</h3><ReadableText text={record.decisionNote || "原记录未填写"} />
      <h3>评审时的标准要求</h3>
      {record.summary && <ReadableText text={record.summary} />}
      {record.requirements.length > 0 ? <ul>{record.requirements.map((line,index) => <li key={index}>{line}</li>)}</ul> :
        !record.summary && <p>该版本未记录具体要求。</p>}
    </article>
  </PageShell>;
}
