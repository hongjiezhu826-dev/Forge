import { env } from "cloudflare:workers";
import Link from "next/link";
import { listCases } from "../../../db/probation/reads";
import type { TenantScope } from "../../../db/accountGroupTypes";
import { probationTaskLink } from "../../../lib/probation/taskLink";
import { ProbationHistory } from "./ProbationHistory";
import { DetailRow } from "./DetailRow";

const stageLabels = { goals: "目标确认", tracking: "目标执行", self: "员工自评", manager: "主管评估", approval: "结果办理", closing: "结果办理", archived: "已归档" };
export async function ProbationPanel({ scope, page }: { scope: TenantScope; page: number }) {
  const list = await listCases(env.DB, scope, new URLSearchParams({ view: "workbench", page: String(page), pageSize: "8" }));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
  const pages = Math.max(1, Math.ceil(list.total / 8));
  return <>
    <header className="m-org-heading"><h2>试用期跟进</h2><small>{list.total} 人</small></header>
    {list.cases.map(c => {
      const remaining = c.endsOn ? Math.round((Date.parse(c.endsOn) - Date.parse(today)) / 86_400_000) : null;
      const next = c.openTasks?.[0];
      return <DetailRow key={c.id} title={c.employeeName} subtitle={[c.position, c.manager.name && "主管 " + c.manager.name].filter(Boolean).join(" · ")}
        avatar={{ id: c.employeeId, name: c.employeeName }} badge={remaining === null ? "日期待定" : remaining < 0 ? "已逾期 " + -remaining + " 天" : "剩 " + remaining + " 天"}
        footline={[next?.title || stageLabels[c.stage], c.endsOn && c.endsOn + " 到期"].filter(Boolean).join(" · ")}
        footer={<a className="m-org-sheet-action" href={next ? probationTaskLink(c.id, next.key) : "/probation/" + encodeURIComponent(c.id)}>打开试用期个案 ↗</a>}>
        <p>所属部门 · {c.department}</p><p>试用期 · {c.startsOn} 至 {c.endsOn}</p><p>当前阶段 · {stageLabels[c.stage]}</p>
        {c.openTasks?.map(task => <p key={task.key}>{task.title}{task.dueOn && " · " + task.dueOn}</p>)}
        <ProbationHistory caseId={c.id} />
      </DetailRow>;
    })}
    {!list.cases.length && <p className="m-card">当前页暂无试用期个案。</p>}
    {pages > 1 && <nav className="m-org-pager" aria-label="试用期分页">
      {page > 1 && <Link href={"/m/org?section=probation&page=" + (page - 1)}>上一页</Link>}<span>第 {page} / {pages} 页</span>
      {page < pages && <Link href={"/m/org?section=probation&page=" + (page + 1)}>下一页</Link>}</nav>}
  </>;
}
