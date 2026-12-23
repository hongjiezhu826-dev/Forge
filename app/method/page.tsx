import { House } from "lucide-react";
import { LogoutButton } from "../auth/LogoutButton";
import { resolveAccessManifest } from "../auth/accessManifest";
import { requireSingleUser } from "../auth/singleUserAuth";
import { PermissionState } from "../components/access/AccessState";
import { ButtonLink } from "../components/ui/Button";
import { PageShell } from "../components/ui/PageShell";
import "./method.css";

export const dynamic = "force-dynamic";

const workChain = [
  ["看结果", "从业务目标和当前结果之间找差距。"],
  ["判归因", "同时检验业务侧与组织人才侧的解释。"],
  ["找证据", "用经营、组织、流程和关键事件交叉验证。"],
  ["收问题", "明确主要问题及其优先级。"],
  ["定规则", "写清节奏、责任、触发、升级和应用。"],
  ["做工具", "把规则写进表单、台账和操作说明。"],
  ["试运行", "用真实数据试点，回收结果后再复制。"],
];

const routes = [
  ["A", "诊断与问题收敛", "真正的问题到底在哪里？", "证据链 / 根因 / 主要矛盾 / 优先级"],
  ["B", "体系架构与标准建模", "岗位和人才应该按什么标准？", "架构 / 分级 / 标准 / 证据"],
  ["C", "机制锻造与规则治理", "以后按什么规则持续运行？", "节奏 / 触发 / 升级 / 结果应用"],
  ["D", "参数建模与测算", "比例、区间、成本和收益怎么算？", "参数表 / 情景测算 / 敏感性"],
  ["E", "人才与干部发展", "关键岗位人员需要完成什么任务？", "关键任务 / 里程碑 / 验收"],
  ["F", "HRBP 解决方案集成", "多个抓手如何围绕同一问题协同？", "关键战役 / 项目组合 / 路线图"],
  ["G", "工具化与产品化交付", "怎样让业务不依赖作者也能运行？", "Excel / 表单 / SOP / 操作说明"],
  ["H", "外部研究与合规", "哪些边界必须由外部事实确认？", "法规事实 / 风险边界 / 建议"],
];

export default async function MethodPage() {
  const session = await requireSingleUser("/method");
  const { operations } = (await resolveAccessManifest(session)).capabilities;
  if (!operations.canView) {
    return <PermissionState reason={operations.reason} title="工作方法" />;
  }
  return (
    <PageShell
      actions={<>
        <ButtonLink
          actionId="return-home"
          href="/today"
          icon={<House />}
          variant="secondary"
        >
          返回我的工作台
        </ButtonLink>
        <LogoutButton />
      </>}
      className="method-page"
      density="comfortable"
      description="五个判断维度检查完整性，七步作业链推进工作，八类项目路径决定交付方式。"
      title="FORGE 作业方法"
    >
      <section className="method section-shell" data-motion="immersive">
        <div className="section-heading">
          <h2>七步作业链</h2>
        </div>
        <div className="loop-grid">
          {workChain.map(([title, description], index) => (
            <article className="loop-card" key={title}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <h3>{title}</h3>
              <p>{description}</p>
              <i aria-hidden="true">→</i>
            </article>
          ))}
        </div>
        <div className="formula">
          <span>业务事实</span><b>→</b><span>确认主要原因</span><b>→</b>
          <span>关键判断</span><b>→</b><span>管理动作</span><b>→</b>
          <span>运行机制</span><b>→</b><span className="formula-accent">可用工具</span>
        </div>
      </section>

      <section className="routes section-shell">
        <div className="section-heading horizontal">
          <div><p className="section-index">02 / PROJECT ROUTER</p><h2>项目路径</h2></div>
          <p>结论可以是“非 HR 问题”或“证据不足”。确认主要原因后，再选择一类主要项目路径和最多两类辅助路径。</p>
        </div>
        <div className="route-grid">
          {routes.map(([code, title, question, output]) => (
            <article className="route-card" key={code}>
              <div className="route-code">{code}</div>
              <h3>{title}</h3><p>{question}</p>
              <div className="route-output"><span>交付结果</span><b>{output}</b></div>
            </article>
          ))}
        </div>
      </section>

      <section className="principles">
        <div className="section-shell principles-inner">
          <div className="principle-statement">
            <p className="section-index light">03 / WORKING PRINCIPLES</p>
            <blockquote>“项目不能永远靠某个人<br />记得怎么做。”</blockquote>
            <p>能进入工具的规则，不只留在 PPT 里；能用试点验证的判断，不靠感觉争论。</p>
          </div>
          <div className="do-dont">
            <div><span>FORGE / 04</span><h3>坚持做实的四件事</h3>
              <ul><li>先讲业务结果，再讲 HR 动作</li><li>把事实、观点、假设分开</li><li>规则后面接动作，动作后面接结果</li><li>先跑样板，再固化复制</li></ul>
            </div>
            <div className="dont"><span>NEVER / 04</span><h3>明确拒绝的四种做法</h3>
              <ul><li>问题没看清，先套模型</li><li>列二十个问题，却没有主次</li><li>方案只有原则，没有责任和节奏</li><li>把其他项目的参数或结论直接套用</li></ul>
            </div>
          </div>
        </div>
      </section>

      <section className="start section-shell">
        <div className="start-label"><span>START HERE</span><i /></div>
        <div className="start-copy"><h2>开始判断</h2><p>先不用准备完整方案。把五个问题说清楚，就能开始判断。</p></div>
        <ol className="start-list">
          <li><span>01</span>现在的业务结果是什么？</li>
          <li><span>02</span>原来希望做到什么？</li>
          <li><span>03</span>差多少，集中在哪里？</li>
          <li><span>04</span>业务侧还有哪些替代解释和反证？</li>
          <li><span>05</span>组织、人和机制通过什么路径影响结果？</li>
        </ol>
      </section>
    </PageShell>
  );
}
