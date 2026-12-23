import { ToneProgress } from "../../../vendor/tone/ui/progress";
import { getRecruitmentWorkspace } from "../../../db/recruitmentOperatingSystem";
import type { AuthenticatedUser } from "../../auth/singleUserAuth";
import { beijingDate } from "../../recruitment/applicationNextAction";
import { buildRecruitmentReport, formatAnalyticsDuration, formatConversion, prepareRecruitmentAnalytics } from "../../recruitment/recruitmentAnalyticsModel";
import type { RecruitmentWorkspace } from "../../recruitment/recruitmentTypes";
import { FunnelPositionSelect } from "./FunnelPositionSelect";

export async function FunnelPanel({ session, position }: { session: AuthenticatedUser; position?: string }) {
  const raw = await getRecruitmentWorkspace(session);
  const workspace = raw as unknown as RecruitmentWorkspace;
  const asOf = Date.parse(raw.generatedAt);
  const end = beijingDate(asOf);
  const quarter = Math.floor((Number(end.slice(5, 7)) - 1) / 3);
  const start = end.slice(0, 4) + "-" + String(quarter * 3 + 1).padStart(2, "0") + "-01";
  const source = prepareRecruitmentAnalytics(workspace, asOf);
  const key = source.choices.some(c => c.key === position) ? position : "";
  const { mailResumes, funnel, completionCycle, screeningRejection, positions } = buildRecruitmentReport(source, { start, end }, key);
  const stages = [{ id: "mail", label: "邮箱简历", count: mailResumes.total, conversion: null }, ...funnel];
  const max = Math.max(1, ...stages.map(s => s.count));
  return <>
    <div className="m-ax-between m-ax-scope"><span className="m-badge">Q{quarter + 1} · 截至 {end.slice(5).replace("-", "/")}</span>
      <FunnelPositionSelect choices={source.choices.map(({ key, title, organization }) => ({ key, label: [title, organization].filter(Boolean).join(" · ") }))} value={key ?? ""}/></div>
    <section className="m-card m-ax-card"><h2 className="m-ax-kicker">{mailResumes.source === "inbox" ? "招聘邮箱 · 按收件日期" : "邮箱来源申请 · 按创建日期"}</h2>
      <div className="m-ax-between"><span><strong className="m-ax-number">{mailResumes.total}</strong> 份</span>
        {mailResumes.source === "inbox" && <span className="m-badge m-badge--warning">待审核 {mailResumes.pending} 份</span>}</div>
      <p className="m-ax-note">已入库 {mailResumes.imported} 份。下列申请按创建日期归集，含其他来源。</p></section>
    <section className="m-card m-ax-card"><h2>招聘转化</h2>
      {stages.map((s, i) => <div className="m-ax-line" key={s.id}>
        <div className="m-ax-between"><span>{s.label}</span><b>{s.count} <small>{i > 1 ? formatConversion(s.conversion) : "份"}</small></b></div>
        <ToneProgress className="m-ax-stage-progress" size="sm" value={s.count} max={max} tone="neutral" ariaLabel={s.label + "数量"} /></div>)}
      <div className="m-tile m-ax-tile"><b>简历不通过</b><span className="m-badge m-badge--danger">{screeningRejection.count} / {screeningRejection.total} · {formatConversion(screeningRejection.rate)}</span></div>
    </section>
    <section className="m-card m-ax-card"><h2>岗位任务完成周期</h2><strong className="m-ax-number">{formatAnalyticsDuration(completionCycle.medianHours)}</strong>
      <p className="m-ax-note">从岗位招聘开始到实际入职，按 {completionCycle.samples} 份有效记录取中位数。岗位起始日期缺失或晚于入职时，采用申请的最早有效起点。</p>
      {positions.filter(p => p.completionCycle.samples > 0).map(p => <div key={p.key} className="m-ax-line m-ax-between"><span>{p.title}</span><b>{formatAnalyticsDuration(p.completionCycle.medianHours)}</b></div>)}</section>
  </>;
}
