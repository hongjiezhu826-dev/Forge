import { ORG_STAGES, WORK_OBJECTS } from '../ceiling/traitsPool';
import { COMBINED_STRATEGY_LABELS, type CombinedAssessmentReport } from './contracts';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, ch =>
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;',
  );

const objLabel = (id: string) => WORK_OBJECTS.find(w => w.id === id)?.label ?? id;
const stageLabel = (id: string) => ORG_STAGES.find(s => s.id === id)?.label ?? id;

const BASE_CSS = `
  :root { color-scheme: light; }
  body { margin: 0; padding: 28px 20px 48px; background: #f4f1ea; color: #1c1917; font: 15px/1.75 "PingFang SC","Microsoft YaHei",sans-serif; }
  main { max-width: 900px; margin: 0 auto; background: #ffffff; border: 1px solid #e7e2d8; border-radius: 14px; padding: 32px 36px; }
  h1 { margin: 0 0 8px; font-size: 24px; line-height: 1.3; }
  h2 { margin: 28px 0 12px; padding-top: 16px; border-top: 1px solid #e7e2d8; font-size: 18px; }
  h3 { margin: 14px 0 6px; font-size: 16px; }
  .meta { color: #68625b; font-size: 13px; margin-bottom: 16px; }
  .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; background: #fbf0ea; color: #9e390e; font-weight: 600; font-size: 13px; margin-right: 8px; }
  .badge-alert { background: #fff1f2; color: #be123c; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; margin: 14px 0; }
  .card { border: 1px solid #e7e2d8; border-radius: 10px; padding: 14px 16px; background: #faf8f4; }
  .card-alert { border-left: 4px solid #be123c; background: #fff1f2; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px; }
  th, td { border: 1px solid #e7e2d8; padding: 9px 12px; text-align: left; vertical-align: top; }
  th { background: #faf8f4; font-weight: 600; }
  ul { margin: 8px 0 0; padding-left: 20px; }
  .prose p { margin: 0 0 12px; white-space: pre-wrap; }
  @media print { body { background: #fff; padding: 0; } main { border: 0; padding: 0; } }
`;

export function buildCombinedReportHtml(options: {
  report: CombinedAssessmentReport;
  completedAt: string;
  subjectLabel?: string;
}): string {
  const { report, completedAt, subjectLabel } = options;
  const { snapshot, profile, narrative } = report;
  const cross = snapshot.crossDiagnosis;

  const ceilingRows = snapshot.ceilingDimensions
    .map(d => `<tr><td>${esc(d.label)}</td><td>${d.score === null ? '信息不足' : `${d.score.toFixed(1)} / 5`}</td></tr>`)
    .join('');
  const fulfillRows = snapshot.fulfillmentDimensions
    .map(d => `<tr><td>${esc(d.label)}</td><td>${d.score === null ? '信息不足' : `${d.score.toFixed(1)} / 5`}</td></tr>`)
    .join('');

  const dirsHtml = profile.integratedDirections
    .map(
      (d, idx) => `<div class="card">
        <h3>${idx + 1}. ${esc(d.name)}</h3>
        <div class="meta">
          <span class="badge">${esc(COMBINED_STRATEGY_LABELS[d.strategy])}</span>
          工作对象：${esc(objLabel(d.workObject))} ｜ 适配阶段：${esc(stageLabel(d.bestStage))}
        </div>
        <p><strong>参考标准岗位：</strong>${esc(d.roles.join('、'))}</p>
        <p><strong>适配理由：</strong>${esc(d.synthesisRationale)}</p>
        <p><strong>避坑提示：</strong>${esc(d.pitfallWarning)}</p>
        <p><strong>30 天低成本试水：</strong>${esc(d.plan30Days)}</p>
        <p><strong>90 天验证目标：</strong>${esc(d.plan90Days)}</p>
        <p><strong>什么时候该停：</strong>${esc(d.stopSignal)}</p>
      </div>`,
    )
    .join('');

  const paragraphs = narrative
    .split(/\n{2,}/)
    .map(p => `<p>${esc(p.trim())}</p>`)
    .join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>人才双测综合诊断报告</title><style>${BASE_CSS}</style></head><body><main>
    <h1>人才双测综合诊断报告（潜能上限 × 潜能发挥度）</h1>
    <div class="meta">
      ${subjectLabel ? `${esc(subjectLabel)} ｜ ` : ''}综合生成时间：${esc(completedAt.slice(0, 19).replace('T', ' '))}
      ｜ 基于潜能发挥度（${esc(snapshot.fulfillmentCompletedAt.slice(0, 10))}）与潜能上限（${esc(snapshot.ceilingCompletedAt.slice(0, 10))}）独立报告联合分析
    </div>
    <div class="card ${cross.isMisfitAlert ? 'card-alert' : ''}">
      <div>
        <span class="badge ${cross.isMisfitAlert ? 'badge-alert' : ''}">${esc(cross.title)}</span>
        潜能上限：${esc(cross.ceilingLabel)}${cross.ceilingAverage !== null ? `（${cross.ceilingAverage.toFixed(2)}）` : ''}
        ｜ 潜能发挥度：${esc(cross.fulfillmentLabel)}${cross.fulfillmentAverage !== null ? `（${cross.fulfillmentAverage.toFixed(2)}）` : ''}
      </div>
      <p style="margin:10px 0 0">${esc(profile.executiveSummary)}</p>
    </div>

    <h2>一、双测原分全景对照（独立报告原分完整保留）</h2>
    <div class="grid">
      <div>
        <h3>工具二 · 潜能上限四维</h3>
        <table><thead><tr><th>维度</th><th>得分</th></tr></thead><tbody>${ceilingRows}</tbody></table>
      </div>
      <div>
        <h3>工具一 · 潜能发挥度八维</h3>
        <table><thead><tr><th>维度</th><th>得分</th></tr></thead><tbody>${fulfillRows}</tbody></table>
      </div>
    </div>

    <h2>二、两份测评对照：强项、空间与短板</h2>
    <div class="grid">
      <div class="card"><h3>两份都验证的稳定强项</h3><p>${esc(profile.gapAnalysis.activatedStrengths)}</p></div>
      <div class="card"><h3>还没完全用出来的空间</h3><p>${esc(profile.gapAnalysis.suppressedPotentials)}</p></div>
      <div class="card"><h3>靠熟练或硬撑维持的消耗项</h3><p>${esc(profile.gapAnalysis.roleDividendOrStretch)}</p></div>
      <div class="card"><h3>两份共同指出的短板</h3><p>${esc(profile.gapAnalysis.realCapabilityGaps)}</p></div>
    </div>

    <h2>三、适配的工作环境与协作方式</h2>
    <div class="card">
      <p><strong>最适合的工作对象与团队阶段：</strong>${esc(profile.environmentFit.idealStageAndObject)}</p>
      <p><strong>让你越干越顺的条件：</strong></p>
      <ul>${profile.environmentFit.highLeverageConditions.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      <p><strong>容易让你越干越累的情况：</strong></p>
      <ul>${profile.environmentFit.burnoutTriggers.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      <p><strong>合作与沟通建议：</strong>${esc(profile.environmentFit.managementAdvice)}</p>
    </div>

    <h2>四、基于能力与偏好的跨领域方向建议</h2>
    ${dirsHtml}

    <h2>五、综合解读全文</h2>
    <div class="prose">${paragraphs}</div>

    <div class="card" style="margin-top:20px"><h3>下一步行动</h3><p>${esc(profile.nextStep)}</p></div>
  </main></body></html>`;
}
