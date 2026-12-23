'use client';
import { Download } from 'lucide-react';
import {
  COMBINED_STRATEGY_LABELS,
  type CombinedAssessmentReport,
} from '../../../lib/assessment/combined/contracts';
import { buildCombinedReportHtml } from '../../../lib/assessment/combined/reportHtml';
import { ORG_STAGES, WORK_OBJECTS } from '../../../lib/assessment/ceiling/traitsPool';
import { Button } from '../../components/ui/Button';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { StatusTag } from '../../components/ui/StatusTag';
import { Prose } from './AssessmentReport';
import { CrossDiagnosisCard } from './CrossDiagnosisCard';

const objLabel = (id: string) => WORK_OBJECTS.find(w => w.id === id)?.label ?? id;
const stageLabel = (id: string) => ORG_STAGES.find(s => s.id === id)?.label ?? id;

function safeFileName(raw: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, '_');
}

export function downloadCombinedReportHtml(options: {
  report: CombinedAssessmentReport;
  completedAt: string;
  subjectLabel?: string;
  filePrefix?: string;
}) {
  const html = buildCombinedReportHtml({
    report: options.report,
    completedAt: options.completedAt,
    subjectLabel: options.subjectLabel,
  });
  const datePart = options.completedAt.slice(0, 10);
  const prefix = options.filePrefix ? `${safeFileName(options.filePrefix)}-` : '';
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${prefix}人才双测综合诊断报告-${datePart}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CombinedReportView({
  reportId,
  report,
  completedAt,
  subjectLabel,
  filePrefix,
  onOpenFulfillment,
  onOpenCeiling,
}: {
  reportId?: string;
  report: CombinedAssessmentReport;
  completedAt: string;
  subjectLabel?: string;
  filePrefix?: string;
  onOpenFulfillment?: (id: string) => void;
  onOpenCeiling?: (id: string) => void;
}) {
  const { snapshot, profile, narrative } = report;

  return (
    <article className="assessment-report combined-report" data-combined-report={reportId ?? 'true'}>
      <SectionHeader
        title="人才双测综合诊断报告"
        description={
          <span className="ceiling-report-meta">
            <span>
              联合潜能发挥度测评（{snapshot.fulfillmentCompletedAt.slice(0, 10)}）与潜能上限与方向测评（
              {snapshot.ceilingCompletedAt.slice(0, 10)}）深度交叉分析 · 两份独立报告原分完整保留
            </span>
          </span>
        }
      />

      <div className="assessment-actions">
        <Button
          variant="primary"
          icon={<Download size={16} />}
          onClick={() => downloadCombinedReportHtml({ report, completedAt, subjectLabel, filePrefix })}
        >
          导出综合报告 HTML
        </Button>
        {onOpenFulfillment && (
          <Button variant="secondary" onClick={() => onOpenFulfillment(snapshot.fulfillmentAssessmentId)}>
            查看关联潜能发挥度独立报告
          </Button>
        )}
        {onOpenCeiling && (
          <Button variant="secondary" onClick={() => onOpenCeiling(snapshot.ceilingAssessmentId)}>
            查看关联潜能上限独立报告
          </Button>
        )}
      </div>

      <CrossDiagnosisCard diagnosis={snapshot.crossDiagnosis} />

      <section className="ceiling-summary-box" aria-label="综合总判断">
        <p className="ceiling-summary-lead">{profile.executiveSummary}</p>
      </section>

      <section className="ceiling-section" aria-label="双测原分全景对照">
        <SectionHeader
          headingLevel={3}
          title="一、双测独立原分全景对照"
          description="以下完整保留两套独立测评原始得分，综合分析仅做交叉归因与路径整合，不改写原始分值。"
        />
        <div className="ceiling-trait-viz-grid">
          <div className="ceiling-viz-card">
            <h4>
              工具二 · 潜能上限四维（{snapshot.ceilingTier.label}
              {snapshot.ceilingTier.averageScore !== null ? ` · ${snapshot.ceilingTier.averageScore.toFixed(2)}` : ''}）
            </h4>
            <ul className="ceiling-share-list">
              {snapshot.ceilingDimensions.map(dim => (
                <li key={dim.id}>
                  <div className="ceiling-share-row">
                    <span>{dim.label}</span>
                    <strong>{dim.score === null ? '信息不足' : `${dim.score.toFixed(1)} / 5`}</strong>
                  </div>
                  <div className="ceiling-bar-track" aria-hidden="true">
                    <div
                      className="ceiling-bar-fill"
                      style={{ width: `${dim.score === null ? 0 : Math.min(100, (dim.score / 5) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="ceiling-viz-card">
            <h4>
              工具一 · 潜能发挥度八维（{snapshot.fulfillmentTier.label}
              {snapshot.fulfillmentTier.basis.averageScore !== null
                ? ` · ${snapshot.fulfillmentTier.basis.averageScore.toFixed(2)}`
                : ''}
              ）
            </h4>
            <ul className="ceiling-share-list">
              {snapshot.fulfillmentDimensions.map(dim => (
                <li key={dim.id}>
                  <div className="ceiling-share-row">
                    <span>{dim.label}</span>
                    <strong>{dim.score === null ? '信息不足' : `${dim.score.toFixed(1)} / 5`}</strong>
                  </div>
                  <div className="ceiling-bar-track" aria-hidden="true">
                    <div
                      className="ceiling-bar-fill"
                      style={{ width: `${dim.score === null ? 0 : Math.min(100, (dim.score / 5) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="ceiling-section" aria-label="两份测评对照：强项、空间与短板">
        <SectionHeader
          headingLevel={3}
          title="二、两份测评对照：强项、空间与短板"
          description="把「稳定强项」「还没用出来的空间」「靠硬撑维持的消耗项」和「两份共同指出的短板」分开看清。"
        />
        <div className="ceiling-dim-grid">
          <div className="ceiling-dim-card">
            <h4>两份都验证的稳定强项</h4>
            <p className="ceiling-dim-judgment">{profile.gapAnalysis.activatedStrengths}</p>
          </div>
          <div className="ceiling-dim-card">
            <h4>还没完全用出来的空间</h4>
            <p className="ceiling-dim-judgment">{profile.gapAnalysis.suppressedPotentials}</p>
          </div>
          <div className="ceiling-dim-card">
            <h4>靠熟练或硬撑维持的消耗项</h4>
            <p className="ceiling-dim-judgment">{profile.gapAnalysis.roleDividendOrStretch}</p>
          </div>
          <div className="ceiling-dim-card">
            <h4>两份共同指出的短板</h4>
            <p className="ceiling-dim-judgment">{profile.gapAnalysis.realCapabilityGaps}</p>
          </div>
        </div>
      </section>

      <section className="ceiling-section" aria-label="适配的工作环境与协作方式">
        <SectionHeader headingLevel={3} title="三、适配的工作环境与协作方式" />
        <div className="ceiling-energy-grid">
          <div className="ceiling-energy-card">
            <h4>让你越干越顺的条件</h4>
            <p>{profile.environmentFit.idealStageAndObject}</p>
            <ul className="combined-bullet-list">
              {profile.environmentFit.highLeverageConditions.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="ceiling-energy-card">
            <h4>容易让你越干越累的情况</h4>
            <ul className="combined-bullet-list">
              {profile.environmentFit.burnoutTriggers.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="ceiling-energy-card">
            <h4>合作与沟通建议</h4>
            <p>{profile.environmentFit.managementAdvice}</p>
          </div>
        </div>
      </section>

      <section className="ceiling-section" aria-label="基于能力与偏好的跨领域方向建议">
        <SectionHeader
          headingLevel={3}
          title="四、基于能力与偏好的跨领域方向建议"
          description="完全依据两份测评的能力分数与偏好结构盲推，不照搬你正在做的工作；每条方向附带 30 天低成本试水与止损判断。"
        />
        <div className="ceiling-directions-grid">
          {profile.integratedDirections.map((dir, idx) => (
            <div className="ceiling-direction-card" key={idx}>
              <header className="ceiling-direction-head">
                <h4>
                  {idx + 1}. {dir.name}
                </h4>
                <div className="ceiling-direction-tags">
                  <StatusTag status={dir.strategy === 'pivot_track' ? 'warning' : dir.strategy === 'adjacent_stretch' ? 'info' : 'success'}>
                    {COMBINED_STRATEGY_LABELS[dir.strategy]}
                  </StatusTag>
                  <StatusTag status="neutral">{objLabel(dir.workObject)}</StatusTag>
                  <StatusTag status="neutral">{stageLabel(dir.bestStage)}</StatusTag>
                </div>
              </header>
              <p className="ceiling-direction-roles">
                <strong>参考标准岗位：</strong>
                {dir.roles.join(' · ')}
              </p>
              <p>
                <strong>适配理由：</strong>
                {dir.synthesisRationale}
              </p>
              <p className="ceiling-pitfall">
                <strong>避坑提示：</strong>
                {dir.pitfallWarning}
              </p>
              <div className="ceiling-experiment-box">
                <p>
                  <strong>30 天低成本试水：</strong>
                  {dir.plan30Days}
                </p>
                <p>
                  <strong>90 天验证目标：</strong>
                  {dir.plan90Days}
                </p>
                <p>
                  <strong>什么时候该停：</strong>
                  {dir.stopSignal}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="ceiling-section" aria-label="综合解读全文">
        <SectionHeader headingLevel={3} title="五、综合解读全文" />
        <Prose text={narrative} />
      </section>

      <aside className="assessment-next-action" aria-label="下一步行动建议">
        <strong>下一步行动建议：</strong>
        <span>{profile.nextStep}</span>
      </aside>
    </article>
  );
}
