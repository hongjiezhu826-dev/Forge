'use client';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, Layers, Sparkles } from 'lucide-react';
import { tenantFetch } from '../../../lib/client/tenantFetch';
import type { AssessmentSummary } from '../../../lib/assessment/contracts';
import type { CeilingSummary, CrossDiagnosis } from '../../../lib/assessment/ceiling/contracts';
import type { CombinedAssessmentSummary, CombinedEligibility } from '../../../lib/assessment/combined/contracts';
import { Button } from '../../components/ui/Button';
import { InlineNotice } from '../../components/ui/InlineNotice';
import { StatusTag } from '../../components/ui/StatusTag';
import { CeilingAssessment } from './CeilingAssessment';
import { CombinedAssessmentPanel } from './CombinedAssessmentPanel';
import { CrossDiagnosisCard } from './CrossDiagnosisCard';
import { PersonalAssessment } from './PersonalAssessment';

type ActiveTool = 'hub' | 'fulfillment' | 'ceiling' | 'combined';

type HubState = {
  fulfillment: { items: AssessmentSummary[]; total: number; activeId: string | null } | null;
  ceiling: { items: CeilingSummary[]; total: number; activeId: string | null; crossDiagnosis: CrossDiagnosis | null } | null;
  combined: { items: CombinedAssessmentSummary[]; total: number; activeId: string | null; eligibility: CombinedEligibility } | null;
};

function readInitialRoute(): { tool: ActiveTool; id: string | null; comboMode: boolean } {
  if (typeof window === 'undefined') return { tool: 'hub', id: null, comboMode: false };
  const params = new URLSearchParams(window.location.search);
  const tool = params.get('tool');
  const id = params.get('id');
  const comboMode = params.get('mode') === 'both';
  if (tool === 'ceiling') return { tool: 'ceiling', id, comboMode };
  if (tool === 'combined') return { tool: 'combined', id, comboMode };
  if (tool === 'fulfillment' || id) return { tool: 'fulfillment', id, comboMode };
  return { tool: 'hub', id: null, comboMode };
}

export function AssessmentHub({ basePath = '/profile/assessment' }: { basePath?: string }) {
  const [route, setRoute] = useState<{ tool: ActiveTool; id: string | null; comboMode: boolean }>(() => readInitialRoute());
  const [hub, setHub] = useState<HubState>({ fulfillment: null, ceiling: null, combined: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHub = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [fRes, cRes, cbRes] = await Promise.all([
        tenantFetch('/api/personal-assessment?offset=0'),
        tenantFetch('/api/ceiling-assessment?offset=0'),
        tenantFetch('/api/combined-assessment?offset=0'),
      ]);
      const fulfillment = fRes.ok ? ((await fRes.json()) as HubState['fulfillment']) : null;
      const ceiling = cRes.ok ? ((await cRes.json()) as HubState['ceiling']) : null;
      const combined = cbRes.ok ? ((await cbRes.json()) as HubState['combined']) : null;
      if (!fulfillment && !ceiling) {
        throw new Error('测评中心数据暂时无法加载，请稍后重试。');
      }
      setHub({ fulfillment, ceiling, combined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '测评中心数据暂时无法加载。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (route.tool !== 'hub') return;
    const timer = setTimeout(() => void loadHub(), 0);
    return () => clearTimeout(timer);
  }, [loadHub, route.tool]);

  const navigate = (tool: ActiveTool, id: string | null = null, comboMode = route.comboMode) => {
    setRoute({ tool, id, comboMode });
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams();
      if (tool !== 'hub') params.set('tool', tool);
      if (id) params.set('id', id);
      if (comboMode) params.set('mode', 'both');
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${basePath}?${qs}` : basePath);
    }
  };

  if (route.tool === 'fulfillment') {
    return (
      <div className="assessment-hub-subview">
        <div className="ceiling-hub-bar">
          <Button variant="quiet" icon={<ArrowLeft size={16} />} onClick={() => navigate('hub', null, route.comboMode)}>
            返回测评中心
          </Button>
          <span className="ceiling-muted">工具一 · 潜能发挥度测评（现岗行为兑现）</span>
          {route.comboMode && (
            <Button
              size="small"
              variant="secondary"
              icon={<ArrowRight size={15} />}
              onClick={() => navigate('ceiling', null, true)}
            >
              连做下一套：潜能上限与方向测评
            </Button>
          )}
        </div>
        <PersonalAssessment />
      </div>
    );
  }

  if (route.tool === 'ceiling') {
    return (
      <div className="assessment-hub-subview">
        {route.comboMode && (
          <div className="ceiling-combo-banner" role="region" aria-label="双套连做进度指引">
            <span>双套连做模式：完成后两份独立报告均会保留，并可在主页一键合参生成「双测综合诊断报告」。</span>
            <div className="assessment-actions">
              <Button size="small" variant="quiet" onClick={() => navigate('fulfillment', null, true)}>
                切换到工具一
              </Button>
              <Button size="small" variant="secondary" icon={<Sparkles size={14} />} onClick={() => navigate('combined', null, true)}>
                前往综合报告
              </Button>
            </div>
          </div>
        )}
        <CeilingAssessment initialId={route.id} onBackToHub={() => navigate('hub', null, route.comboMode)} />
      </div>
    );
  }

  if (route.tool === 'combined') {
    return (
      <CombinedAssessmentPanel
        initialId={route.id}
        onBackToHub={() => navigate('hub', null, false)}
        onOpenFulfillment={id => navigate('fulfillment', id ?? null, false)}
        onOpenCeiling={id => navigate('ceiling', id ?? null, false)}
      />
    );
  }

  const fCompleted = hub.fulfillment?.items.filter(i => i.status === 'completed').length ?? 0;
  const fActive = Boolean(hub.fulfillment?.activeId);
  const cCompleted = hub.ceiling?.items.filter(i => i.status === 'completed').length ?? 0;
  const cActive = Boolean(hub.ceiling?.activeId);
  const latestCeiling = hub.ceiling?.items.find(i => i.status === 'completed');
  const cross = hub.ceiling?.crossDiagnosis ?? hub.combined?.eligibility.crossDiagnosis ?? null;
  const bothDone = fCompleted > 0 && cCompleted > 0;
  const latestCombined = hub.combined?.items.find(i => i.status === 'completed');
  const combinedAnalyzing = Boolean(hub.combined?.activeId);

  const startComboSequence = () => {
    if (fCompleted === 0 || fActive) {
      navigate('fulfillment', null, true);
    } else if (cCompleted === 0 || cActive) {
      navigate('ceiling', null, true);
    } else {
      navigate('combined', latestCombined?.id ?? null, false);
    }
  };

  return (
    <div className="assessment-workspace assessment-hub">
      {error && (
        <InlineNotice tone="error" title="加载受限">
          {error}
          <Button onClick={() => void loadHub()}>重试</Button>
        </InlineNotice>
      )}

      {route.comboMode && (
        <section className="ceiling-combo-banner" aria-label="双套联合测评任务指引">
          <div>
            <strong>你收到的是「两套联合测评」邀请（可两套连着做，也可分次断点续答）</strong>
            <p className="ceiling-muted">
              当前进度：步骤 1 潜能发挥度测评（{fCompleted > 0 ? '已完成' : fActive ? '进行中' : '待开始'}） → 步骤 2 潜能上限与方向测评（
              {cCompleted > 0 ? '已完成' : cActive ? '进行中' : '待开始'}） → 步骤 3 生成双测综合诊断报告。
            </p>
          </div>
          <Button variant="primary" icon={<ArrowRight size={16} />} onClick={startComboSequence}>
            {bothDone ? '去查看/生成综合报告' : fCompleted === 0 ? '从第 1 套开始连做' : '继续第 2 套测评'}
          </Button>
        </section>
      )}

      {cross && (
        <CrossDiagnosisCard
          diagnosis={cross}
          action={
            <Button
              variant="primary"
              size="small"
              icon={<Sparkles size={15} />}
              onClick={() => navigate('combined', latestCombined?.id ?? null, false)}
            >
              {combinedAnalyzing ? '查看综合报告进度' : latestCombined ? '查看双测综合报告' : '生成双测综合报告'}
            </Button>
          }
        />
      )}

      <section className="assessment-hub-intro" aria-label="双轨测评体系说明">
        <div className="assessment-hub-intro-head">
          <Layers size={18} aria-hidden="true" />
          <h2>两套互补测评，可单独做，也可两套连着做并合参出综合报告</h2>
        </div>
        <p className="ceiling-muted">
          工具一衡量当前岗位中已经发挥出的八维行为水平，工具二剥离现岗履历、在陌生场景中测出潜能上限与更适配的方向。两套测评各自保留独立报告；当你两套都完成后，可以再结合两份问卷生成一份完整的「双测综合诊断报告」。
        </p>
        <div className="assessment-actions">
          <Button variant="primary" icon={<ArrowRight size={16} />} onClick={startComboSequence}>
            {bothDone
              ? latestCombined
                ? '查看双测综合诊断报告'
                : '两套已完成 · 立即生成综合报告'
              : fCompleted === 0
                ? '两套连着做（推荐：先做发挥度再做上限）'
                : '继续连做第二套 · 潜能上限测评'}
          </Button>
          {bothDone && (
            <Button variant="secondary" icon={<Sparkles size={16} />} onClick={() => navigate('combined', latestCombined?.id ?? null, false)}>
              {latestCombined ? '管理/重跑综合报告' : '去综合报告中心'}
            </Button>
          )}
        </div>
      </section>

      <div className="assessment-hub-grid">
        <article className="assessment-hub-card">
          <header className="assessment-hub-card-head">
            <div className="assessment-hub-card-title">
              <Compass size={20} aria-hidden="true" />
              <h3>工具一 · 潜能发挥度测评</h3>
            </div>
            <StatusTag status={fActive ? 'warning' : fCompleted > 0 ? 'success' : 'neutral'}>
              {loading ? '读取中…' : fActive ? '有未完成草稿' : fCompleted > 0 ? `已完成 ${fCompleted} 份` : '未开始'}
            </StatusTag>
          </header>
          <p className="assessment-hub-card-desc">
            基于近三个月的真实工作行为与深度访谈，从八个维度评估你在当前岗位土壤中已经兑现出的能力方法与发挥水平。
          </p>
          <ul className="assessment-hub-points">
            <li><strong>测什么：</strong>现岗八维行为发挥度（独立保留完整报告，可联动九宫格盘点）</li>
            <li><strong>题型结构：</strong>36 道情境选择 + AI 动态补盲访谈</li>
            <li><strong>预计时长：</strong>约 15–20 分钟，支持断点自动保存</li>
          </ul>
          <footer className="assessment-hub-card-foot">
            <Button
              variant={fActive ? 'primary' : 'secondary'}
              icon={<ArrowRight size={16} />}
              onClick={() => navigate('fulfillment', null, route.comboMode)}
            >
              {fActive ? '继续潜能发挥度测评' : fCompleted > 0 ? '查看独立报告或重测' : '单独做潜能发挥度测评'}
            </Button>
          </footer>
        </article>

        <article className="assessment-hub-card assessment-hub-card--highlight">
          <header className="assessment-hub-card-head">
            <div className="assessment-hub-card-title">
              <Sparkles size={20} aria-hidden="true" />
              <h3>工具二 · 潜能上限与方向测评</h3>
            </div>
            <StatusTag status={cActive ? 'warning' : cCompleted > 0 ? 'info' : 'neutral'}>
              {loading
                ? '读取中…'
                : cActive
                  ? '有未完成草稿'
                  : latestCeiling?.tierLabel
                    ? `${latestCeiling.tierLabel}${typeof latestCeiling.averageScore === 'number' ? ` · ${latestCeiling.averageScore.toFixed(2)}` : ''}`
                    : '硬核深度版'}
            </StatusTag>
          </header>
          <p className="assessment-hub-card-desc">
            完全不问当前岗位与履历。通过陌生微场景动态前提反转、等价值特质能量权衡与未被定价信号开放题，测出脱离岗位限制后的成长上限与跨赛道方向。
          </p>
          <ul className="assessment-hub-points">
            <li><strong>测什么：</strong>四维潜能上限 + 特质代价矩阵 + 3 条去履历职业方向（独立保留完整报告）</li>
            <li><strong>题型结构：</strong>3 套陌生微场景两步反转 + 30 道特质权衡 + 3 道深度开放题</li>
            <li><strong>预计时长：</strong>约 25–30 分钟，支持断点自动保存与随时续答</li>
          </ul>
          <footer className="assessment-hub-card-foot">
            <Button
              variant="primary"
              icon={<ArrowRight size={16} />}
              onClick={() => navigate('ceiling', null, route.comboMode)}
            >
              {cActive ? '继续潜能上限测评' : cCompleted > 0 ? '查看独立报告或重测' : '单独做潜能上限测评'}
            </Button>
          </footer>
        </article>
      </div>

      <section className="assessment-hub-combined-strip" aria-label="双测综合诊断报告入口">
        <div className="assessment-hub-combined-copy">
          <div className="assessment-hub-card-title">
            {bothDone ? <CheckCircle2 size={20} aria-hidden="true" /> : <Sparkles size={20} aria-hidden="true" />}
            <h3>双测综合诊断报告（两套均完成后解锁）</h3>
            <StatusTag status={combinedAnalyzing ? 'warning' : latestCombined ? 'success' : bothDone ? 'info' : 'draft'}>
              {combinedAnalyzing ? '综合报告生成中' : latestCombined ? '已生成综合报告' : bothDone ? '已满足生成条件' : '待完成两套'}
            </StatusTag>
          </div>
          <p className="ceiling-muted">
            完整保留上述两份独立报告的同时，由 AI 结合两套原始答卷与得分，深度解释「上限与现岗发挥落差」，给出整合版人岗土壤与 30/90 天三维职业验证路径。
          </p>
        </div>
        <Button
          variant={bothDone ? 'primary' : 'secondary'}
          icon={<Sparkles size={16} />}
          onClick={() => navigate('combined', latestCombined?.id ?? null, false)}
        >
          {combinedAnalyzing ? '查看生成进度' : latestCombined ? '查看综合报告' : bothDone ? '立即生成综合报告' : '查看解锁进度'}
        </Button>
      </section>
    </div>
  );
}

