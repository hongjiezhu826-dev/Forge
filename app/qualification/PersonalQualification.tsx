import type { getMyQualification } from "../../db/qualification";
import { EmptyState } from "../components/ui/EmptyState";
import { SectionHeader } from "../components/ui/SectionHeader";
import { TalentPageShell } from "../talent-development/TalentPageShell";
import { PersonalQualificationTrack } from "./PersonalQualificationTrack";
import { QualificationStandardDetail } from "./QualificationStandardDetail";

export function PersonalQualification({ data }: { data: Awaited<ReturnType<typeof getMyQualification>> | null }) {
  return <TalentPageShell module="qualification" title="我的任职资格" className="qualification-shell" density="compact">
    {data ? <div className="q-workspace-body">
      <section className="q-detail-section">
        <SectionHeader title="本人资格档案" />
        <PersonalQualificationTrack currentLevel={data.profile.currentLevel} />
        <dl className="q-result-rows">
          <div><dt>姓名</dt><dd>{data.profile.name}</dd></div>
          <div><dt>部门</dt><dd>{data.profile.department || "未登记"}</dd></div>
          <div><dt>岗位</dt><dd>{data.profile.position || "未登记"}</dd></div>
          <div><dt>职级</dt><dd>{data.profile.currentJobLevel || "未登记"}</dd></div>
          <div><dt>当前资格等级</dt><dd>{data.profile.currentLevel || "尚未认证"}</dd></div>
        </dl>
        {data.profile.summary && <p>{data.profile.summary}</p>}
      </section>
      <section className="q-detail-section">
        <SectionHeader title="岗位已发布标准" />
        {data.standards.length === 0 && <p>当前岗位还没有已发布标准。</p>}
        {data.standards.map(standard => <article className="q-standard-content-panel" key={standard.id}>
          <QualificationStandardDetail standard={standard} location={{
            center: standard.centerName || data.profile.centerName || "",
            department: standard.departmentName || data.profile.department,
          }} />
        </article>)}
      </section>
      <section className="q-detail-section">
        <SectionHeader title="我的发展计划（IDP）" />
        {data.idps.length === 0 && <p>当前没有个人发展计划。</p>}
        {data.idps.map(plan => <article key={plan.id}>
          <h3>{plan.strategyLabel || "发展计划"}</h3>
          {(plan.startDate || plan.endDate) && <p>{[plan.startDate, plan.endDate].filter(Boolean).join(" 至 ")}</p>}
          <ul>{plan.actions.map(action => <li key={action.id}>
            <strong>{action.title}</strong>
            {action.dueDate && <span> · 截止 {action.dueDate}</span>}
            {action.completionStandard && <p>{action.completionStandard}</p>}
          </li>)}</ul>
        </article>)}
      </section>
    </div> : <EmptyState title="暂无本人资格档案" description="请联系员工档案管理员核对账号与档案的绑定。" />}
  </TalentPageShell>;
}
