'use client';
import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  CEILING_DIMENSIONS,
  type CeilingAnswers,
  type CeilingRecord,
  type CeilingReport as CeilingReportData,
  type CrossDiagnosis,
} from '../../../lib/assessment/ceiling/contracts';
import { CEILING_OPEN_QUESTIONS } from '../../../lib/assessment/ceiling/openQuestions';
import { CEILING_SCENARIO_MAP } from '../../../lib/assessment/ceiling/scenarios';
import { CEILING_TRAIT_MAP, ORG_STAGES, WORK_OBJECTS } from '../../../lib/assessment/ceiling/traitsPool';
import { buildCeilingAnswersHtml, buildCeilingReportHtml } from '../../../lib/assessment/ceiling/reportHtml';
import { Button } from '../../components/ui/Button';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { StatusTag, type StatusTagProps } from '../../components/ui/StatusTag';
import { Prose } from './AssessmentReport';
import { CrossDiagnosisCard } from './CrossDiagnosisCard';
import { ShockPromptContent } from './ShockPromptContent';

const objLabel = (id: string) => WORK_OBJECTS.find(w => w.id === id)?.label ?? id;
const stageLabel = (id: string) => ORG_STAGES.find(s => s.id === id)?.label ?? id;

const TIER_STATUS: Record<CeilingReportData['tier']['tier'], NonNullable<StatusTagProps['status']>> = {
  high: 'success',
  upper_mid: 'info',
  steady: 'neutral',
  foundation: 'warning',
  insufficient: 'draft',
};

function readableSourceLabel(sourceId: string): string {
  if (CEILING_SCENARIO_MAP.has(sourceId)) {
    const s = CEILING_SCENARIO_MAP.get(sourceId)!;
    return `微场景 · ${s.title}`;
  }
  const open = CEILING_OPEN_QUESTIONS.find(q => q.id === sourceId);
  if (open) return `开放题 · ${open.title}`;
  if (sourceId.includes('step1')) {
    const base = sourceId.replace(/_?step1$/i, '');
    const s = CEILING_SCENARIO_MAP.get(base);
    if (s) return `微场景初判 · ${s.title}`;
  }
  if (sourceId.includes('step2')) {
    const base = sourceId.replace(/_?step2$/i, '');
    const s = CEILING_SCENARIO_MAP.get(base);
    if (s) return `微场景反转 · ${s.title}`;
  }
  return '作答实证';
}

function safeFileName(raw: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, '_');
}

function triggerHtmlDownload(html: string, filename: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCeilingReportHtml(options: {
  report: CeilingReportData;
  completedAt: string;
  subjectLabel?: string;
  crossDiagnosis?: CrossDiagnosis | null;
  filePrefix?: string;
}) {
  const html = buildCeilingReportHtml({
    report: options.report,
    completedAt: options.completedAt,
    subjectLabel: options.subjectLabel,
    crossDiagnosis: options.crossDiagnosis,
  });
  const datePart = options.completedAt.slice(0, 10);
  const prefix = options.filePrefix ? `${safeFileName(options.filePrefix)}-` : '';
  triggerHtmlDownload(html, `${prefix}潜能上限与方向测评报告-${datePart}.html`);
}

export function downloadCeilingAnswersHtml(options: {
  answers: CeilingAnswers;
  completedAt: string;
  subjectLabel?: string;
  filePrefix?: string;
}) {
  const html = buildCeilingAnswersHtml({
    answers: options.answers,
    completedAt: options.completedAt,
    subjectLabel: options.subjectLabel,
  });
  const datePart = options.completedAt.slice(0, 10);
  const prefix = options.filePrefix ? `${safeFileName(options.filePrefix)}-` : '';
  triggerHtmlDownload(html, `${prefix}潜能上限与方向测评答卷-${datePart}.html`);
}

export function CeilingAnswersView({ answers }: { answers: CeilingAnswers }) {
  return (
    <div className="ceiling-raw-sheet">
      <section className="ceiling-raw-group">
        <h4>模块 A · 陌生微场景两步推演</h4>
        {answers.scenarioIds.map((id, idx) => {
          const spec = CEILING_SCENARIO_MAP.get(id);
          const st = answers.scenarios[id];
          if (!spec || !st) return null;
          return (
            <div className="assessment-evidence" key={id}>
              <h5>场景 {idx + 1} · {spec.categoryLabel}：{spec.title}</h5>
              <p className="ceiling-muted">{spec.background}</p>
              <p><strong>第一步初判作答：</strong></p>
              <p>{st.step1Answer || '未填写'}</p>
              <p><strong>第二步前提反转题{st.step2Source === 'ai' ? '（AI 动态生成）' : '（标准反事实）'}：</strong></p>
              <ShockPromptContent prompt={st.step2Prompt || spec.fallbackStep2Prompt} />
              <p><strong>第二步反转重构作答：</strong></p>
              <p>{st.step2Answer || '未填写'}</p>
            </div>
          );
        })}
      </section>

      <section className="ceiling-raw-group">
        <h4>模块 B · 30 题特质、能量与价值权衡</h4>
        <div className="assessment-reading-table">
          <table>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">子块</th>
                <th scope="col">题干</th>
                <th scope="col">已选倾向</th>
              </tr>
            </thead>
            <tbody>
              {answers.traitIds.map((id, idx) => {
                const q = CEILING_TRAIT_MAP.get(id);
                if (!q) return null;
                const opt = q.options.find(o => o.value === answers.traitChoices[id]);
                return (
                  <tr key={id}>
                    <td>{idx + 1}</td>
                    <td>{q.blockLabel}</td>
                    <td>{q.text}</td>
                    <td>{opt ? `${opt.value}. ${opt.label}` : '未选'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ceiling-raw-group">
        <h4>模块 C · 未被定价信号深度开放题</h4>
        {CEILING_OPEN_QUESTIONS.map((q, idx) => {
          const st = answers.openAnswers[q.id];
          const hasSubParts = Boolean(
            q.parts && st?.subAnswers && q.parts.some(p => (st.subAnswers?.[p.key] ?? '').trim().length > 0),
          );
          return (
            <div className="assessment-evidence" key={q.id}>
              <h5>开放题 {idx + 1} · {q.title}</h5>
              <p className="ceiling-muted">{q.prompt}</p>
              {hasSubParts ? (
                q.parts!.map(part => (
                  <div key={part.key}>
                    <p><strong>{part.label}：</strong></p>
                    <p>{st?.subAnswers?.[part.key] || '未填写'}</p>
                  </div>
                ))
              ) : (
                <p>{st?.answer || '未填写'}</p>
              )}
              {st?.followUpPrompt && (
                <div className="ceiling-raw-followup">
                  <p><strong>{st.followUpSource === 'fallback' ? '标准补充追问' : 'AI 补充追问'}：</strong>{st.followUpPrompt}</p>
                  <p>{st.followUpAnswer || '未补充'}</p>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}

export function CeilingReport({
  item,
  crossDiagnosis,
  subjectLabel,
  filePrefix,
  hideRawToggle = false,
}: {
  item: Pick<CeilingRecord, 'id' | 'answers' | 'report' | 'updatedAt' | 'createdAt'>;
  crossDiagnosis?: CrossDiagnosis | null;
  subjectLabel?: string;
  filePrefix?: string;
  hideRawToggle?: boolean;
}) {
  const [showAnswers, setShowAnswers] = useState(false);
  const report = item.report;
  if (!report) return null;
  const { profile, tier, narrative } = report;

  return (
    <article className="assessment-report ceiling-report" data-ceiling-report={item.id}>
      <SectionHeader
        title="潜能上限与方向测评报告"
        description={
          <span className="ceiling-report-meta">
            <StatusTag status={TIER_STATUS[tier.tier]}>{tier.label}</StatusTag>
            <span>上限分值仅由陌生场景推演与真实经历开放题评定，性格与偏好题只用于匹配工作方向</span>
          </span>
        }
        actions={
          <div className="assessment-total" aria-label="潜能上限综合均分">
            <span>上限均分</span>
            <strong>{tier.averageScore !== null ? tier.averageScore.toFixed(2) : '--'}</strong>
            <span> / 5</span>
          </div>
        }
      />

      <div className="assessment-actions">
        <Button
          variant="secondary"
          icon={<Download size={16} />}
          onClick={() => downloadCeilingReportHtml({ report, completedAt: item.updatedAt, subjectLabel, crossDiagnosis, filePrefix })}
        >
          导出 HTML 报告
        </Button>
        <Button
          icon={<Download size={16} />}
          onClick={() => downloadCeilingAnswersHtml({ answers: item.answers, completedAt: item.updatedAt, subjectLabel, filePrefix })}
        >
          导出原始答卷 HTML
        </Button>
      </div>

      <section className="ceiling-summary-box" aria-label="核心画像摘要">
        <p className="ceiling-summary-lead">{profile.summary}</p>
        <p className="ceiling-muted">{tier.assertion}</p>
      </section>

      {crossDiagnosis && <CrossDiagnosisCard diagnosis={crossDiagnosis} />}

      <section className="ceiling-section" aria-label="潜能上限四维画像">
        <SectionHeader
          headingLevel={3}
          title="一、四项核心潜力评估"
          description="满分 5 分（允许半分）。基于陌生场景推演和真实经历，看你拆解难题、随机应变、直面反例和自我驱动的潜力。"
        />
        <div className="ceiling-dim-grid">
          {profile.dimensions.map(dim => {
            const meta = CEILING_DIMENSIONS.find(d => d.id === dim.id)!;
            const pct = dim.score === null ? 0 : Math.min(100, Math.max(0, (dim.score / 5) * 100));
            return (
              <div className="ceiling-dim-card" key={dim.id}>
                <header className="ceiling-dim-head">
                  <div>
                    <h4>{meta.label}</h4>
                    <span className="ceiling-muted">{meta.focus}</span>
                  </div>
                  <strong className="ceiling-dim-score">
                    {dim.score === null ? '信息不足' : `${dim.score.toFixed(1)} / 5`}
                  </strong>
                </header>
                <div className="ceiling-bar-track" aria-hidden="true">
                  <div className="ceiling-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                <p className="ceiling-dim-judgment">{dim.judgment}</p>
                {dim.evidence.length > 0 && (
                  <ul className="ceiling-evidence-list">
                    {dim.evidence.map((ev, idx) => (
                      <li key={idx}>
                        <span className="ceiling-evidence-tag">{readableSourceLabel(ev.sourceId)}</span>
                        <span>{ev.observation}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="ceiling-section" aria-label="特质与工作对象确定性分布">
        <SectionHeader
          headingLevel={3}
          title="二、你的工作内容、团队阶段与习惯偏好"
          description="由 30 道偏好权衡题客观统计得出，没有好坏高低之分，只反映你更顺手的工作内容和团队阶段。"
        />
        <div className="ceiling-trait-viz-grid">
          <div className="ceiling-viz-card">
            <h4>核心工作对象偏好</h4>
            <ul className="ceiling-share-list">
              {profile.traitSummary.workObjects.map(wo => (
                <li key={wo.id}>
                  <div className="ceiling-share-row">
                    <span>{wo.label}</span>
                    <strong>{wo.share}%</strong>
                  </div>
                  <div className="ceiling-bar-track" aria-hidden="true">
                    <div className="ceiling-bar-fill" style={{ width: `${Math.min(100, wo.share)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="ceiling-viz-card">
            <h4>最适配组织阶段</h4>
            <ul className="ceiling-share-list">
              {profile.traitSummary.orgStages.map(st => (
                <li key={st.id}>
                  <div className="ceiling-share-row">
                    <span>{st.label}</span>
                    <strong>{st.share}%</strong>
                  </div>
                  <div className="ceiling-bar-track" aria-hidden="true">
                    <div className="ceiling-bar-fill" style={{ width: `${Math.min(100, st.share)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="ceiling-viz-card">
          <h4>六维双极特质天平</h4>
          <ul className="ceiling-bipolar-list">
            {profile.traitSummary.bipolarAxes.map(axis => {
              const markerLeft = Math.round(((axis.balance + 100) / 200) * 100);
              return (
                <li key={axis.id} className="ceiling-bipolar-item">
                  <div className="ceiling-bipolar-labels">
                    <span>{axis.leftLabel}</span>
                    <span className="ceiling-muted">{axis.leaning}</span>
                    <span>{axis.rightLabel}</span>
                  </div>
                  <div className="ceiling-bipolar-track" aria-hidden="true">
                    <span className="ceiling-bipolar-center" />
                    <span className="ceiling-bipolar-dot" style={{ left: `${markerLeft}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="ceiling-section" aria-label="性格习惯与工作状态对照">
        <SectionHeader
          headingLevel={3}
          title="三、你的性格与工作习惯：优势、代价和适合的环境"
          description="每种明显的性格习惯都有两面：放对地方能帮你出彩，放错地方容易让你吃亏，关键在于选对环境和配合方式。"
        />
        <div className="assessment-reading-table">
          <table>
            <thead>
              <tr>
                <th scope="col">工作习惯</th>
                <th scope="col">放对地方的好处</th>
                <th scope="col">放错地方的代价</th>
                <th scope="col">最适合的环境与配合</th>
              </tr>
            </thead>
            <tbody>
              {profile.traitMatrix.map((row, idx) => (
                <tr key={idx}>
                  <td><strong>{row.trait}</strong></td>
                  <td>{row.value}</td>
                  <td>{row.cost}</td>
                  <td>{row.bestEnvironment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="ceiling-energy-grid">
          <div className="ceiling-energy-card">
            <h4>让你越做越有劲的事</h4>
            <p>{profile.energyFormula.energizers}</p>
          </div>
          <div className="ceiling-energy-card">
            <h4>能干但越干越累的事</h4>
            <p>{profile.energyFormula.learnedTraps}</p>
          </div>
          <div className="ceiling-energy-card">
            <h4>适合的上级与协作方式</h4>
            <p>{profile.energyFormula.managerFit}</p>
          </div>
        </div>
      </section>

      <section className="ceiling-section" aria-label="基于能力与偏好的跨领域方向">
        <SectionHeader
          headingLevel={3}
          title="四、基于能力与偏好的跨领域方向和 4 周试水"
          description="完全依据你的潜力分数与偏好结构跨行业盲推，不照搬你正在做的工作，每条方向均附避坑提醒和低成本试水办法。"
        />
        <div className="ceiling-directions-grid">
          {profile.workDirections.map((dir, idx) => (
            <div className="ceiling-direction-card" key={idx}>
              <header className="ceiling-direction-head">
                <h4>{idx + 1}. {dir.name}</h4>
                <div className="ceiling-direction-tags">
                  <StatusTag status="info">{objLabel(dir.workObject)}</StatusTag>
                  <StatusTag status="neutral">{stageLabel(dir.bestStage)}</StatusTag>
                </div>
              </header>
              <p className="ceiling-direction-roles">
                <strong>推荐标准岗位：</strong>{dir.roles.join(' · ')}
              </p>
              <p><strong>适配分析：</strong>{dir.fit}</p>
              <p className="ceiling-pitfall"><strong>避坑岗位提醒：</strong>{dir.pitfallRoles}</p>
              <div className="ceiling-experiment-box">
                <p><strong>四周低成本实验：</strong>{dir.experiment}</p>
                <p><strong>成功信号：</strong>{dir.successSignal}</p>
                <p><strong>停止信号：</strong>{dir.stopSignal}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="ceiling-section" aria-label="完整深度解读">
        <SectionHeader headingLevel={3} title="五、完整深度解读" />
        <Prose text={narrative} />
      </section>

      <aside className="assessment-next-action" aria-label="下一步行动建议">
        <strong>下一步行动建议：</strong>
        <span>{profile.nextStep}</span>
      </aside>

      {!hideRawToggle && (
        <section className="assessment-raw-answers">
          <Button
            aria-expanded={showAnswers}
            aria-controls="ceiling-original-answers"
            onClick={() => setShowAnswers(v => !v)}
          >
            {showAnswers ? '收起原始作答' : '查看原始作答'}
          </Button>
          {showAnswers && (
            <div id="ceiling-original-answers">
              <CeilingAnswersView answers={item.answers} />
            </div>
          )}
        </section>
      )}
    </article>
  );
}
