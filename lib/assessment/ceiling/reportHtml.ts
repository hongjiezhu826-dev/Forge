import { CEILING_OPEN_QUESTIONS } from './openQuestions';
import { CEILING_SCENARIO_MAP } from './scenarios';
import { CEILING_TRAIT_MAP, ORG_STAGES, WORK_OBJECTS } from './traitsPool';
import { CEILING_DIMENSIONS, type CeilingAnswers, type CeilingReport, type CrossDiagnosis } from './contracts';

const esc = (s: string) => s.replace(/[&<>"']/g, ch => (
  ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
));

const objLabel = (id: string) => WORK_OBJECTS.find(w => w.id === id)?.label ?? id;
const stageLabel = (id: string) => ORG_STAGES.find(s => s.id === id)?.label ?? id;

const BASE_CSS = `
  :root { color-scheme: light; }
  body { margin: 0; padding: 28px 20px 48px; background: #f4f1ea; color: #1c1917; font: 15px/1.75 "PingFang SC","Microsoft YaHei",sans-serif; }
  main { max-width: 880px; margin: 0 auto; background: #ffffff; border: 1px solid #e7e2d8; border-radius: 14px; padding: 32px 36px; }
  h1 { margin: 0 0 8px; font-size: 24px; line-height: 1.3; }
  h2 { margin: 28px 0 12px; padding-top: 16px; border-top: 1px solid #e7e2d8; font-size: 18px; }
  h3 { margin: 16px 0 6px; font-size: 16px; }
  .meta { color: #68625b; font-size: 13px; margin-bottom: 18px; }
  .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; background: #fbf0ea; color: #9e390e; font-weight: 600; font-size: 13px; margin-right: 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; margin: 14px 0; }
  .card { border: 1px solid #e7e2d8; border-radius: 10px; padding: 14px 16px; background: #faf8f4; }
  .score { font-size: 22px; font-weight: 700; color: #c24d18; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px; }
  th, td { border: 1px solid #e7e2d8; padding: 10px 12px; text-align: left; vertical-align: top; }
  th { background: #faf8f4; font-weight: 600; }
  .prose p { margin: 0 0 12px; white-space: pre-wrap; }
  .q-block { padding: 14px 0; border-bottom: 1px solid #e7e2d8; }
  .ans { white-space: pre-wrap; background: #faf8f4; padding: 10px 14px; border-radius: 8px; margin-top: 8px; }
  @media print { body { background: #fff; padding: 0; } main { border: 0; padding: 0; } }
`;

export function buildCeilingReportHtml(options: {
  report: CeilingReport;
  completedAt: string;
  subjectLabel?: string;
  crossDiagnosis?: CrossDiagnosis | null;
}): string {
  const { report, completedAt, subjectLabel, crossDiagnosis } = options;
  const { profile, tier, narrative } = report;
  const dimsHtml = profile.dimensions.map(d => {
    const meta = CEILING_DIMENSIONS.find(x => x.id === d.id)!;
    return `<div class="card">
      <div><strong>${esc(meta.label)}</strong></div>
      <div class="score">${d.score === null ? '信息不足' : `${d.score.toFixed(1)} / 5`}</div>
      <p style="margin:6px 0 0">${esc(d.judgment)}</p>
    </div>`;
  }).join('');

  const traitsHtml = profile.traitMatrix.map(t => `<tr>
    <td><strong>${esc(t.trait)}</strong></td>
    <td>${esc(t.value)}</td>
    <td>${esc(t.cost)}</td>
    <td>${esc(t.bestEnvironment)}</td>
  </tr>`).join('');

  const dirsHtml = profile.workDirections.map((d, idx) => `<div class="card">
    <h3>${idx + 1}. ${esc(d.name)}</h3>
    <div class="meta">核心工作对象：${esc(objLabel(d.workObject))} ｜ 最适配阶段：${esc(stageLabel(d.bestStage))}</div>
    <p><strong>推荐标准岗位：</strong>${esc(d.roles.join('、'))}</p>
    <p><strong>适配分析：</strong>${esc(d.fit)}</p>
    <p><strong>避坑岗位提醒：</strong>${esc(d.pitfallRoles)}</p>
    <p><strong>四周验证实验：</strong>${esc(d.experiment)}</p>
    <p><strong>成功信号：</strong>${esc(d.successSignal)} ｜ <strong>停止信号：</strong>${esc(d.stopSignal)}</p>
  </div>`).join('');

  const crossHtml = crossDiagnosis ? `<h2>双测交叉诊断（潜能上限 × 潜能发挥度）</h2>
    <div class="card">
      <div><span class="badge">${esc(crossDiagnosis.title)}</span>
        潜能上限：${esc(crossDiagnosis.ceilingLabel)}${crossDiagnosis.ceilingAverage !== null ? `（${crossDiagnosis.ceilingAverage}）` : ''} ｜
        潜能发挥度：${esc(crossDiagnosis.fulfillmentLabel)}${crossDiagnosis.fulfillmentAverage !== null ? `（${crossDiagnosis.fulfillmentAverage}）` : ''}
      </div>
      <p><strong>交叉解读：</strong>${esc(crossDiagnosis.diagnosis)}</p>
      <p><strong>行动建议：</strong>${esc(crossDiagnosis.actionAdvice)}</p>
    </div>` : '';

  const paragraphs = narrative.split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>潜能上限与方向测评报告</title><style>${BASE_CSS}</style></head><body><main>
    <h1>潜能上限与方向测评报告</h1>
    <div class="meta">${subjectLabel ? `${esc(subjectLabel)} ｜ ` : ''}完成时间：${esc(completedAt.slice(0, 19).replace('T', ' '))}</div>
    <div class="card">
      <span class="badge">${esc(tier.label)}</span>
      ${tier.averageScore !== null ? `<strong>四维均分 ${tier.averageScore.toFixed(2)} / 5</strong>` : ''}
      <p style="margin:8px 0 0">${esc(profile.summary)}</p>
    </div>
    <h2>一、四项核心潜力评估</h2>
    <div class="grid">${dimsHtml}</div>
    ${crossHtml}
    <h2>二、你的性格与工作习惯：优势、代价和适合的环境</h2>
    <table><thead><tr><th>工作习惯</th><th>放对地方的好处</th><th>放错地方的代价</th><th>最适合的环境与配合</th></tr></thead><tbody>${traitsHtml}</tbody></table>
    <div class="grid">
      <div class="card"><h3>让你越做越有劲的事</h3><p>${esc(profile.energyFormula.energizers)}</p></div>
      <div class="card"><h3>能干但越干越累的事</h3><p>${esc(profile.energyFormula.learnedTraps)}</p></div>
      <div class="card"><h3>适合的上级与协作方式</h3><p>${esc(profile.energyFormula.managerFit)}</p></div>
    </div>
    <h2>三、基于能力与偏好的跨领域方向与避坑建议</h2>
    ${dirsHtml}
    <h2>四、完整深度解读</h2>
    <div class="prose">${paragraphs}</div>
    <div class="card" style="margin-top:20px"><h3>下一步行动</h3><p>${esc(profile.nextStep)}</p></div>
  </main></body></html>`;
}

export function buildCeilingAnswersHtml(options: {
  answers: CeilingAnswers;
  completedAt: string;
  subjectLabel?: string;
}): string {
  const { answers, completedAt, subjectLabel } = options;
  const scenariosHtml = answers.scenarioIds.map((id, idx) => {
    const spec = CEILING_SCENARIO_MAP.get(id);
    const st = answers.scenarios[id];
    if (!spec || !st) return '';
    return `<div class="q-block">
      <h3>场景 ${idx + 1} · ${esc(spec.categoryLabel)}：${esc(spec.title)}</h3>
      <p>${esc(spec.background)}</p>
      <p><strong>第一步推演作答：</strong></p>
      <div class="ans">${esc(st.step1Answer || '未填写')}</div>
      <p><strong>第二步前提反转题：</strong>${esc(st.step2Prompt || spec.fallbackStep2Prompt)}</p>
      <div class="ans">${esc(st.step2Answer || '未填写')}</div>
    </div>`;
  }).join('');

  const traitsHtml = answers.traitIds.map((id, idx) => {
    const q = CEILING_TRAIT_MAP.get(id);
    if (!q) return '';
    const chosen = answers.traitChoices[id];
    const opt = q.options.find(o => o.value === chosen);
    return `<tr><td>${idx + 1}</td><td>${esc(q.blockLabel)}</td><td>${esc(q.text)}</td><td>${esc(opt ? `${opt.value}. ${opt.label}` : '未选')}</td></tr>`;
  }).join('');

  const openHtml = CEILING_OPEN_QUESTIONS.map((q, idx) => {
    const st = answers.openAnswers[q.id];
    const hasSubParts = Boolean(q.parts && st?.subAnswers && q.parts.some(p => (st.subAnswers?.[p.key] ?? '').trim().length > 0));
    const bodyHtml = hasSubParts
      ? q.parts!
          .map(
            part =>
              `<p><strong>${esc(part.label)}：</strong></p><div class="ans">${esc(st?.subAnswers?.[part.key] || '未填写')}</div>`,
          )
          .join('')
      : `<div class="ans">${esc(st?.answer || '未填写')}</div>`;
    return `<div class="q-block">
      <h3>开放题 ${idx + 1} · ${esc(q.title)}</h3>
      <p>${esc(q.prompt)}</p>
      ${bodyHtml}
      ${st?.followUpPrompt ? `<p><strong>补充追问：</strong>${esc(st.followUpPrompt)}</p><div class="ans">${esc(st.followUpAnswer || '未填写')}</div>` : ''}
    </div>`;
  }).join('');

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>潜能上限与方向测评 · 原始答卷</title><style>${BASE_CSS}</style></head><body><main>
    <h1>潜能上限与方向测评 · 原始答卷</h1>
    <div class="meta">${subjectLabel ? `${esc(subjectLabel)} ｜ ` : ''}完成时间：${esc(completedAt.slice(0, 19).replace('T', ' '))}</div>
    <h2>模块 A · 陌生微场景动态两步推演</h2>
    ${scenariosHtml}
    <h2>模块 B · 30 题特质、能量与价值权衡</h2>
    <table><thead><tr><th>#</th><th>子块</th><th>题干</th><th>已选答案</th></tr></thead><tbody>${traitsHtml}</tbody></table>
    <h2>模块 C · 未被定价信号深度开放题</h2>
    ${openHtml}
  </main></body></html>`;
}
