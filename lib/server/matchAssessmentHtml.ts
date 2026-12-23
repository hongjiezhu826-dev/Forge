import { WEB_FONT_FAMILY } from '../uiTypography';
import type { MatchAssessmentInput } from './matchAssessmentPoster';
import type { RecruitmentMatchDimension, RecruitmentMatchRating } from '../recruitment/matchRating';

export const MATCH_ASSESSMENT_ATTACHMENT_VERSION = 'hr-preparation-v2';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function validStars(value: number | null): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 5;
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/：/gu, ':').replace(/[\s。，,；;、.!?！？"'“”‘’()（）[\]【】]/gu, '');
}

function mergeUnique(...lists: Array<string[] | undefined>): string[] {
  const keys: string[] = [];
  const out: string[] = [];
  for (const list of lists) {
    if (!list?.length) continue;
    for (const raw of list) {
      const clean = raw.trim();
      const key = normalizeKey(clean);
      if (!key) continue;
      if (keys.some(existing => existing === key || (key.length >= 8 && existing.includes(key)))) continue;
      const idx = keys.findIndex(existing => existing.length >= 8 && key.includes(existing));
      if (idx >= 0) {
        keys[idx] = key;
        out[idx] = clean;
      } else {
        keys.push(key);
        out.push(clean);
      }
    }
  }
  return out;
}

function scoreText(value: number | null | undefined, fallback = '本报告未生成综合评分'): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value} 分` : fallback;
}

function starsText(value: number | null, fallback: string, overall = false): string {
  return validStars(value) ? `${overall ? value.toFixed(1) : value} / 5 星` : fallback;
}

function starsGraphic(value: number | null): string {
  return validStars(value)
    ? `<div class="rating-stars" aria-hidden="true">★★★★★<i style="clip-path:inset(0 ${(100 - value * 20).toFixed(1)}% 0 0)">★★★★★</i></div>`
    : '';
}

function toneClass(stars: number | null): string {
  if (!validStars(stars)) return 'is-missing';
  if (stars >= 4) return 'is-strong';
  if (stars >= 3) return 'is-mid';
  return 'is-low';
}

function judgeToneClass(value: string): string {
  const clean = value.trim();
  if (/不满足|未达标|未证明|缺失|明显不足|不符合/u.test(clean)) return 'is-danger';
  if (/部分|基本|接近/u.test(clean)) return 'is-info';
  if (/待核验|待确认|待补证|未知|需核实/u.test(clean)) return 'is-warn';
  if (/满足|达标|符合|匹配|具备|通过/u.test(clean)) return 'is-pos';
  return 'is-neutral';
}

function recToneClass(recommendation: string, overallStars: number | null): string {
  if (!validStars(overallStars) || /待补证/u.test(recommendation)) return 'is-pending';
  if (/不推荐|暂不|淘汰|明显不足/u.test(recommendation) || overallStars < 2.5) return 'is-gap';
  if (/核验|谨慎|待确认|部分|保留/u.test(recommendation) || overallStars < 3.8) return 'is-caution';
  return 'is-strong';
}

function coverageRingSvg(coverage: number): string {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(coverage) ? Math.round(coverage) : 0));
  const r = 18;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  return `<div class="coverage-pill"><svg width="42" height="42" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="${r}" fill="none" stroke="#e7e2d8" stroke-width="5"/><circle cx="24" cy="24" r="${r}" fill="none" stroke="#c24d18" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 24 24)"/></svg><span>证据覆盖度 ${clamped}%</span></div>`;
}

function shortAxisLabel(label: string): string {
  const clean = label.trim();
  return clean.length <= 6 ? clean : clean.replace(/能力$/u, '').slice(0, 6);
}

function radarChartSvg(dimensions: RecruitmentMatchDimension[]): string {
  if (dimensions.length < 3) return '';
  const count = dimensions.length;
  const cx = 175;
  const cy = 134;
  const maxR = 80;
  const pointAt = (index: number, level: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    const r = (level / 5) * maxR;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, angle };
  };
  const ringPoly = (level: number) =>
    dimensions.map((_, i) => {
      const p = pointAt(i, level);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
  const scoredCount = dimensions.filter(d => validStars(d.stars)).length;
  const dataPoly = dimensions.map((d, i) => {
    const p = pointAt(i, validStars(d.stars) ? d.stars : 0.45);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');
  const grids = [1, 2, 3, 4, 5].map(level =>
    `<polygon points="${ringPoly(level)}" fill="${level === 5 ? '#ffffff' : 'none'}" stroke="${level === 5 ? '#d6cfc2' : '#e7e2d8'}" stroke-width="1"/>`
  ).join('');
  const axes = dimensions.map((_, i) => {
    const p = pointAt(i, 5);
    return `<line x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="#e7e2d8" stroke-width="1"/>`;
  }).join('');
  const ticks = [2, 4, 5].map(level =>
    `<text x="${cx + 5}" y="${(cy - (level / 5) * maxR + 3).toFixed(1)}" font-size="10" fill="#8b8378">${level}</text>`
  ).join('');
  const area = scoredCount > 0
    ? `<polygon points="${dataPoly}" fill="rgba(194,77,24,0.16)" stroke="#c24d18" stroke-width="2" stroke-linejoin="round"/>`
    : '';
  const points = dimensions.map((d, i) => {
    const starValue = validStars(d.stars) ? d.stars : null;
    const p = pointAt(i, starValue ?? 0.45);
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    const lp = pointAt(i, Math.sin(angle) < -0.65 ? 6.5 : 6.22);
    const cos = Math.cos(lp.angle);
    const sin = Math.sin(lp.angle);
    const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
    const by = lp.y + (sin > 0.65 ? 8 : sin < -0.65 ? -8 : 2);
    const dot = starValue !== null
      ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.2" fill="#c24d18" stroke="#ffffff" stroke-width="1.5"/>`
      : `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="#ffffff" stroke="#bdb5a6" stroke-width="1.5" stroke-dasharray="2 2"/>`;
    return `${dot}<text x="${lp.x.toFixed(1)}" y="${by.toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="600" fill="#1c1917">${escapeHtml(shortAxisLabel(d.label))}</text><text x="${lp.x.toFixed(1)}" y="${(by + 13).toFixed(1)}" text-anchor="${anchor}" font-size="10.5" fill="#68625b">${starValue !== null ? `${starValue.toFixed(1)} · ${d.weight}%` : `— · ${d.weight}%`}</text>`;
  }).join('');
  return `<figure class="radar-card" aria-hidden="true"><figcaption>五维能力雷达图</figcaption><svg viewBox="0 0 350 268" role="presentation">${grids}${axes}${ticks}${area}${points}</svg></figure>`;
}

function weightBarsHtml(dimensions: RecruitmentMatchDimension[]): string {
  const rows = dimensions.map(d => {
    const starValue = validStars(d.stars) ? d.stars : null;
    const pct = starValue !== null ? Math.max(4, Math.min(100, (starValue / 5) * 100)) : 0;
    return `<li class="bar-row ${toneClass(d.stars)}"><div class="bar-label"><span>${escapeHtml(d.label)}</span><small>${d.weight}%</small></div><div class="bar-track">${starValue !== null ? `<i style="width:${pct.toFixed(1)}%"></i>` : ''}</div><div class="bar-val"><b>${starValue !== null ? starValue.toFixed(1) : '—'}</b></div></li>`;
  }).join('');
  return `<div class="bars-card" aria-hidden="true"><div class="bars-head"><span>维度权重与得分对比</span><span>满分 5.0</span></div><ul>${rows}</ul></div>`;
}

function explanationHtml(explanation: string, followupKeys: string[]): string {
  const trimmed = explanation.trim();
  if (!trimmed) return '';
  const isDup = (text: string) => {
    const key = normalizeKey(text);
    return !key || followupKeys.some(other => other === key || (key.length >= 6 && other.includes(key)));
  };
  const colonMatch = /^([^：:；;]{2,18})[：:]\s*([\s\S]+)$/u.exec(trimmed);
  const hasSemi = /[；;]/u.test(trimmed);
  if (!hasSemi && !(colonMatch && /需确认|待核验|待确认/u.test(colonMatch[1]))) {
    return isDup(trimmed)
      ? `<p class="visually-hidden">${escapeHtml(trimmed)}</p>`
      : `<p class="lead-note">${escapeHtml(trimmed)}</p>`;
  }
  const prefix = colonMatch ? colonMatch[1].trim() : '推荐前需确认';
  const body = colonMatch ? colonMatch[2] : trimmed;
  const parts = mergeUnique(body.split(/[；;]+/u).map(item => item.replace(/^[。\s]+|[。\s]+$/gu, '').trim())).filter(item => !isDup(item));
  if (!parts.length) {
    return `<p class="visually-hidden">${escapeHtml(trimmed)}</p>`;
  }
  if (parts.length === 1) {
    return `<p class="lead-note">${escapeHtml(prefix)}：${escapeHtml(parts[0])}</p><p class="visually-hidden">${escapeHtml(trimmed)}</p>`;
  }
  return `<div class="checklist-box"><div class="box-head"><strong>${escapeHtml(prefix)}</strong><span>${parts.length} 项</span></div><ol class="num-list">${parts.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ol><p class="visually-hidden">${escapeHtml(trimmed)}</p></div>`;
}

function ratingSections(rating: RecruitmentMatchRating): string {
  const confidence = { high: '高', medium: '中', low: '低' };
  const gaps = mergeUnique(rating.criticalGaps);
  const unknowns = mergeUnique(rating.criticalUnknowns);
  const followupKeys = [...gaps, ...unknowns].map(normalizeKey).filter(Boolean);
  const cards = [
    ...(gaps.length ? [`<article class="followup-card is-gap"><h3><i class="dot" aria-hidden="true"></i>关键缺口 <span>${gaps.length}</span></h3><ol class="num-list">${gaps.map(value => `<li>${escapeHtml(value)}</li>`).join('')}</ol></article>`] : []),
    ...(unknowns.length ? [`<article class="followup-card is-unknown"><h3><i class="dot" aria-hidden="true"></i>关键待核验 <span>${unknowns.length}</span></h3><ol class="num-list">${unknowns.map(value => `<li>${escapeHtml(value)}</li>`).join('')}</ol></article>`] : []),
  ];
  const followups = cards.length ? `<div class="followup-grid${cards.length === 1 ? ' is-single' : ''}">${cards.join('')}</div>` : '';
  const radar = radarChartSvg(rating.dimensions);
  const bars = weightBarsHtml(rating.dimensions);
  return `<section class="card-section">
  <div class="section-head"><div class="head-inline"><h2>匹配推荐</h2><span class="rec-badge ${recToneClass(rating.recommendation, rating.overallStars)}">${escapeHtml(rating.recommendation)}</span></div>${coverageRingSvg(rating.evidenceCoverage)}</div>
  <div class="visual-board${radar ? '' : ' is-single'}">${radar}${bars}</div>
  ${explanationHtml(rating.explanation, followupKeys)}
  ${followups}
</section>
<section class="card-section">
  <div class="section-head"><h2>五星维度评估</h2><span class="muted">共 ${rating.dimensions.length} 个加权维度</span></div>
  <div class="rating-dimensions">${rating.dimensions.map(dimension => {
    const starValue = validStars(dimension.stars) ? dimension.stars : null;
    const pct = starValue !== null ? Math.max(4, Math.min(100, (starValue / 5) * 100)) : 0;
    return `<article class="rating-dimension ${toneClass(dimension.stars)}">
      <div class="dim-meter" aria-hidden="true">${starValue !== null ? `<i style="width:${pct.toFixed(1)}%"></i>` : ''}</div>
      <div class="heading"><h3>${escapeHtml(dimension.label)}</h3><div class="dim-score"><strong>${starsText(dimension.stars, '待核验')}</strong>${starsGraphic(dimension.stars)}</div></div>
      <p class="dim-meta">权重 ${dimension.weight}% · 证据可信度 ${confidence[dimension.confidence] || '待核验'}</p>
      <dl>
        <div><dt>判断</dt><dd>${escapeHtml(dimension.judgment || '待核验')}</dd></div>
        <div><dt>岗位要求</dt><dd>${escapeHtml(dimension.requirement || '待补证')}</dd></div>
        <div><dt>候选人证据</dt><dd>${escapeHtml(dimension.evidence || '待补证')}</dd></div>
        <div><dt>评分依据</dt><dd>${escapeHtml(dimension.reason || '待核验')}</dd></div>
        ${dimension.verificationQuestion ? `<div class="verify-box"><dt>核验问题</dt><dd>${escapeHtml(dimension.verificationQuestion)}</dd></div>` : ''}
      </dl>
    </article>`;
  }).join('')}</div>
</section>`;
}

function companyContextSectionHtml(items: string[]): string {
  let overallFit = '';
  const summaryParts: string[] = [];
  type ContextCard = {
    title: string;
    importance: string;
    judgment: string;
    question: string;
    details: Array<{ label: string; value: string }>;
  };
  const cards: ContextCard[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    if (/^总体适配[：:]/u.test(clean) && !clean.includes('\n')) {
      overallFit = clean.replace(/^总体适配[：:]\s*/u, '').trim();
      continue;
    }
    const lines = clean.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 1) {
      summaryParts.push(lines[0]);
      continue;
    }
    const [headLine, ...restLines] = lines;
    const headParts = headLine.split(/\s*·\s*/u);
    const title = headParts[0] || headLine;
    const importance = headParts.slice(1).join(' · ');
    let judgment = '';
    let question = '';
    const details: Array<{ label: string; value: string }> = [];
    for (const line of restLines) {
      const m = /^([^：:]{1,16})[：:]\s*([\s\S]+)$/u.exec(line);
      if (!m) {
        details.push({ label: '说明', value: line });
        continue;
      }
      const label = m[1].trim();
      const value = m[2].trim();
      if (label === '适配判断') judgment = value;
      else if (label === '核验问题') question = value;
      else details.push({ label, value });
    }
    cards.push({ title, importance, judgment, question, details });
  }

  const distCats = [
    { label: '匹配', tone: 'is-pos', count: cards.filter(c => c.judgment === '匹配').length },
    { label: '部分匹配', tone: 'is-info', count: cards.filter(c => c.judgment === '部分匹配').length },
    { label: '待核验', tone: 'is-warn', count: cards.filter(c => c.judgment === '待核验').length },
    { label: '不匹配', tone: 'is-danger', count: cards.filter(c => c.judgment === '不匹配').length },
  ];
  const hasDist = distCats.some(c => c.count > 0);
  const barHtml = hasDist
    ? `<div class="ctx-dist"><div class="ctx-bar" aria-hidden="true">${distCats.filter(c => c.count > 0).map(c => `<i class="${c.tone}" style="flex-grow:${c.count}"></i>`).join('')}</div><div class="ctx-legend">${distCats.map(c => `<span class="judge-pill ${c.tone}">${c.label} ${c.count}</span>`).join('')}</div></div>`
    : '';
  const summaryHtml = summaryParts.length
    ? `<p class="lead-note">${escapeHtml(summaryParts.join('\n'))}</p>`
    : '';
  const cardsHtml = cards.length
    ? `<div class="ctx-grid">${cards.map(card => {
      const tone = card.judgment ? judgeToneClass(card.judgment) : 'is-neutral';
      return `<article class="ctx-card ${tone}">
        <div class="ctx-card-head">
          <h3>${escapeHtml(card.title)}</h3>
          <div class="ctx-card-badges">
            ${card.importance ? `<span class="judge-pill is-neutral">${escapeHtml(card.importance)}</span>` : ''}
            ${card.judgment ? `<span class="judge-pill ${tone}">${escapeHtml(card.judgment)}</span>` : ''}
          </div>
        </div>
        ${card.question ? `<div class="verify-box"><dt>核验问题</dt><dd>${escapeHtml(card.question)}</dd></div>` : ''}
        ${card.details.length ? `<dl class="ctx-dl">${card.details.map(d => `<div><dt>${escapeHtml(d.label)}</dt><dd>${escapeHtml(d.value)}</dd></div>`).join('')}</dl>` : ''}
      </article>`;
    }).join('')}</div>`
    : '';

  return `<section class="card-section">
  <div class="section-head"><div class="head-inline"><h2>公司情境分析</h2>${overallFit ? `<span class="judge-pill ${judgeToneClass(overallFit)}">总体适配：${escapeHtml(overallFit)}</span>` : ''}</div><span class="muted">${cards.length ? `共 ${cards.length} 个维度` : `${items.length} 项`}</span></div>
  ${barHtml}${summaryHtml}${cardsHtml}
</section>`;
}

function quadCard(title: string, values: string[], tone: string, badge: string): string {
  const count = values.length ? `<span class="quad-count">${values.length}</span>` : '';
  return `<section class="insight-card ${tone}"><div class="quad-head"><h3><i aria-hidden="true">${badge}</i>${title}</h3>${count}</div>${values.length ? `<ul class="dot-list">${values.map(value => `<li>${escapeHtml(value)}</li>`).join('')}</ul>` : '<p class="muted">暂无明确证据</p>'}</section>`;
}

/** A self-contained, printable visual HTML report; supplied prose is never truncated or interpreted as markup. */
export function buildMatchAssessmentHtml(input: MatchAssessmentInput): string {
  const { analysis } = input;
  const score = typeof analysis.overallScore === 'number' && Number.isFinite(analysis.overallScore) ? analysis.overallScore : analysis.matchScore;
  const date = new Date(input.generatedAt);
  const dateText = Number.isFinite(date.getTime()) ? date.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) : input.generatedAt;
  const meta = [['候选人', input.candidateName], ['岗位', input.positionTitle], ['轮次', input.interviewTitle], ['评估日期', dateText]];
  const criteria = analysis.criteria ?? [];
  const scoredCriteria = criteria.some(row => typeof row.score === 'number' && Number.isFinite(row.score));
  const title = input.reportTitle || '简历匹配度评估';
  const showScore = !input.assessmentKind || input.assessmentKind === 'match';
  const rating = showScore && analysis.matchRating?.version === 'five-star-v1' ? analysis.matchRating : undefined;
  const scoreBlock = !showScore ? '' : rating
    ? `<div class="score-panel"><strong>${starsText(rating.overallStars, '待补证', true)}</strong>${starsGraphic(rating.overallStars)}<span>综合匹配星级</span></div>`
    : `<div class="score-panel"><strong>${scoreText(score)}</strong>${analysis.grade ? `<span>${escapeHtml(analysis.grade)}</span>` : '<span>岗位匹配参考</span>'}</div>`;

  const rawSections = input.sections || [];
  const swotTitles = new Set(['优势', '短板与待补证', '机会', '风险']);
  const byTitle = new Map(rawSections.map(section => [section.title, section.items.filter(v => v.trim())]));
  const mergedStrengths = mergeUnique(byTitle.get('优势'), analysis.strengths);
  const mergedGaps = mergeUnique(byTitle.get('短板与待补证'), analysis.gaps);
  const mergedOpps = mergeUnique(byTitle.get('机会'));
  const mergedRisks = mergeUnique(byTitle.get('风险'), analysis.risks);
  const otherSections = rawSections.filter(section => !swotTitles.has(section.title) && section.items.some(v => v.trim()));

  const footerMode = input.assessmentKind === 'preliminary'
    ? '简历初步分析'
    : input.assessmentKind === 'preparation'
      ? '后续面试准备'
      : input.summaryMode === 'ai'
        ? 'AI 提炼'
        : '完整可视化评估';

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(title)}</title><style>
*{box-sizing:border-box}
html{background:#f4f1ea;color:#1c1917;font-family:${WEB_FONT_FAMILY};font-size:15px;line-height:1.7;-webkit-font-smoothing:antialiased}
body{margin:0;padding:28px 18px 48px}
main{max-width:1000px;margin:0 auto;display:grid;gap:18px}
.hero{background:linear-gradient(180deg,#faf8f4 0%,#ffffff 100%);border:1px solid #e7e2d8;border-radius:16px;padding:28px 32px;box-shadow:0 4px 16px rgba(28,25,23,.04)}
.brand{display:inline-flex;align-items:center;gap:8px;margin:0 0 10px;font-size:12px;font-weight:600;color:#68625b}
.brand i{display:inline-block;width:7px;height:7px;border-radius:999px;background:#c24d18}
.heading{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;flex-wrap:wrap}
h1{font-size:26px;line-height:1.32;margin:0;font-weight:700;color:#1c1917}
h2{font-size:18px;line-height:1.4;margin:0;font-weight:700;color:#1c1917}
h3{font-size:15px;line-height:1.45;margin:0;font-weight:700;color:#1c1917}
p{margin:0;white-space:pre-wrap}
.score-panel{flex:0 0 auto;min-width:186px;padding:14px 20px;border-radius:12px;background:#fbf0ea;border:1px solid #eed2c3;text-align:right;font-variant-numeric:tabular-nums}
.score-panel strong{display:block;font-size:24px;line-height:1.25;font-weight:700;color:#9e390e}
.score-panel span{display:block;margin-top:4px;font-size:12px;color:#68625b}
.meta-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:20px 0 0;padding-top:16px;border-top:1px solid #ece7dc}
.meta-strip div{min-width:0;padding:10px 12px;border-radius:10px;background:#ffffff;border:1px solid #ece7dc}
.meta-strip dt{font-size:12px;color:#68625b}
.meta-strip dd{margin:3px 0 0;font-weight:600;color:#1c1917}
.card-section{background:#ffffff;border:1px solid #e7e2d8;border-radius:14px;padding:24px 28px;box-shadow:0 2px 8px rgba(28,25,23,.03)}
.section-head{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid #ece7dc}
.head-inline{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.coverage-pill{display:inline-flex;align-items:center;gap:10px;padding:4px 12px 4px 6px;border-radius:999px;background:#faf8f4;border:1px solid #e7e2d8;font-size:13px;font-weight:600;color:#1c1917;font-variant-numeric:tabular-nums}
.rec-badge{display:inline-flex;align-items:center;padding:3px 12px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid transparent}
.rec-badge.is-strong{background:#ecfdf3;color:#15803d;border-color:#bbf7d0}
.rec-badge.is-caution{background:#fef8ec;color:#b45309;border-color:#fde68a}
.rec-badge.is-gap{background:#fff1f2;color:#be123c;border-color:#fecdd3}
.rec-badge.is-pending{background:#faf8f4;color:#57534e;border-color:#d6cfc2}
.visual-board{display:grid;grid-template-columns:minmax(250px,340px) minmax(0,1fr);gap:20px;align-items:center;margin-bottom:16px;padding:16px;border-radius:12px;background:#faf8f4;border:1px solid #ece7dc}
.visual-board.is-single{grid-template-columns:minmax(0,1fr)}
.radar-card{margin:0;text-align:center}
.radar-card figcaption{font-size:12px;font-weight:600;color:#68625b;margin-bottom:4px}
.radar-card svg{display:block;width:100%;max-width:336px;height:auto;margin:0 auto}
.bars-card{min-width:0}
.bars-head{display:flex;justify-content:space-between;font-size:12px;font-weight:600;color:#68625b;margin-bottom:12px}
.bars-card ul{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.bar-row{display:grid;grid-template-columns:minmax(96px,140px) minmax(0,1fr) 42px;gap:10px;align-items:center}
.bar-label{display:flex;justify-content:space-between;gap:6px;font-size:13px;font-weight:600;color:#1c1917;min-width:0}
.bar-label small{color:#68625b;font-weight:500;font-variant-numeric:tabular-nums;flex-shrink:0}
.bar-track{height:9px;border-radius:999px;background:#ece7dc}
.bar-track i{display:block;height:100%;border-radius:999px;background:#c24d18}
.bar-row.is-strong .bar-track i{background:#15803d}
.bar-row.is-low .bar-track i{background:#be123c}
.bar-val{text-align:right;font-size:13px;font-variant-numeric:tabular-nums;color:#1c1917}
.lead-note{margin:12px 0 0;padding:12px 16px;border-radius:10px;background:#faf8f4;border:1px solid #ece7dc;color:#3f3a34;font-size:14px}
.checklist-box{margin:12px 0 0;padding:14px 18px;border-radius:12px;background:#fefaf0;border:1px solid #f0dfb4}
.box-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.box-head strong{font-size:13.5px;color:#92400e}
.box-head span{font-size:12px;color:#92400e;font-weight:600}
.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;clip-path:inset(50%);white-space:nowrap;border:0;font-size:0;line-height:0}
.followup-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:14px}
.followup-grid.is-single{grid-template-columns:minmax(0,1fr)}
.followup-card{padding:16px 18px;border-radius:12px;border:1px solid #e7e2d8;background:#faf8f4}
.followup-card.is-gap{background:#fff8f9;border-color:#f9cdd4}
.followup-card.is-unknown{background:#fefaf0;border-color:#f0dfb4}
.followup-card h3{display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:14px}
.followup-card .dot{display:inline-block;width:7px;height:7px;border-radius:999px;background:#68625b}
.followup-card.is-gap .dot{background:#be123c}
.followup-card.is-unknown .dot{background:#b45309}
.followup-card h3 span{display:inline-flex;align-items:center;justify-content:center;min-width:20px;padding:0 7px;border-radius:999px;font-size:11.5px;background:rgba(28,25,23,.07);font-variant-numeric:tabular-nums}
.num-list{counter-reset:item;list-style:none;margin:0;padding:0;display:grid;gap:8px;font-size:13.5px;color:#292524}
.num-list li{counter-increment:item;display:grid;grid-template-columns:20px minmax(0,1fr);gap:8px;align-items:baseline;white-space:pre-wrap}
.num-list li::before{content:counter(item);display:inline-grid;place-items:center;width:19px;height:19px;border-radius:999px;background:rgba(28,25,23,.08);color:#57534e;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}
.dot-list{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:8px;font-size:13.5px;color:#292524}
.dot-list li{position:relative;padding-left:14px;white-space:pre-wrap}
.dot-list li::before{content:'';position:absolute;left:0;top:.62em;width:5px;height:5px;border-radius:999px;background:#8b8378}
.insight-card.is-pos .dot-list li::before{background:#15803d}
.insight-card.is-warn .dot-list li::before{background:#b45309}
.insight-card.is-info .dot-list li::before{background:#1d4ed8}
.insight-card.is-danger .dot-list li::before{background:#be123c}
.rating-dimensions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.rating-dimension{position:relative;border:1px solid #e7e2d8;border-radius:12px;padding:18px 20px;background:#ffffff;break-inside:avoid;overflow:clip}
.rating-dimension:last-child:nth-child(odd){grid-column:1 / -1}
.rating-dimension:last-child:nth-child(odd) dl{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 24px}
.rating-dimension:last-child:nth-child(odd) .verify-box{grid-column:1 / -1}
.dim-meter{position:absolute;top:0;left:0;right:0;height:3px;background:#ece7dc}
.dim-meter i{display:block;height:100%;background:#c24d18}
.rating-dimension.is-strong .dim-meter i{background:#15803d}
.rating-dimension.is-low .dim-meter i{background:#be123c}
.rating-dimension h3{font-size:15.5px}
.dim-score{text-align:right;font-variant-numeric:tabular-nums}
.dim-score strong{display:block;font-size:13.5px;white-space:nowrap;color:#1c1917}
.dim-meta{margin:6px 0 12px;font-size:12.5px;color:#68625b}
.rating-dimension dl{display:grid;gap:10px;margin:0}
.rating-dimension dt{font-size:12px;font-weight:600;color:#68625b}
.rating-dimension dd{margin:2px 0 0;font-size:13.5px;color:#292524;white-space:pre-wrap}
.verify-box{padding:10px 12px;border-radius:8px;background:#fbf0ea;border:1px solid #f0d7c9}
.verify-box dt{color:#9e390e}
.rating-stars{position:relative;display:inline-block;color:#d6cfc2;font-size:18px;line-height:1.1;letter-spacing:1.5px;white-space:nowrap}
.rating-stars i{position:absolute;left:0;top:0;color:#c24d18;font-style:normal}
.swot-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.insight-card{padding:16px 18px;border-radius:12px;background:#faf8f4;border:1px solid #e7e2d8;break-inside:avoid}
.insight-card.is-pos{background:#f6fcf8;border-color:#cdebd7}
.insight-card.is-warn{background:#fefaf0;border-color:#f0dfb4}
.insight-card.is-info{background:#f5f9ff;border-color:#cfe0fc}
.insight-card.is-danger{background:#fff7f8;border-color:#f9cdd4}
.quad-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.quad-head h3{display:flex;align-items:center;gap:8px;font-size:14.5px}
.quad-head i{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:6px;font-style:normal;font-size:12px;font-weight:700;color:#ffffff;background:#57534e}
.insight-card.is-pos .quad-head i{background:#15803d}
.insight-card.is-warn .quad-head i{background:#b45309}
.insight-card.is-info .quad-head i{background:#1d4ed8}
.insight-card.is-danger .quad-head i{background:#be123c}
.quad-count{font-size:12px;font-weight:600;color:#68625b;font-variant-numeric:tabular-nums}
.summary-text{font-size:14.5px;color:#292524;line-height:1.8}
.muted{font-size:13px;color:#68625b}
.judge-pill{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid transparent}
.judge-pill.is-pos{background:#ecfdf3;color:#15803d;border-color:#bbf7d0}
.judge-pill.is-info{background:#eff6ff;color:#1d4ed8;border-color:#bfdbfe}
.judge-pill.is-warn{background:#fef8ec;color:#b45309;border-color:#fde68a}
.judge-pill.is-danger{background:#fff1f2;color:#be123c;border-color:#fecdd3}
.judge-pill.is-neutral{background:#faf8f4;color:#57534e;border-color:#e7e2d8}
.ctx-dist{display:grid;gap:10px;margin-bottom:14px}
.ctx-bar{display:flex;gap:3px;height:8px;border-radius:999px;overflow:hidden;background:#ece7dc}
.ctx-bar i{display:block;height:100%}
.ctx-bar i.is-pos{background:#15803d}
.ctx-bar i.is-info{background:#c24d18}
.ctx-bar i.is-warn{background:#b45309}
.ctx-bar i.is-danger{background:#be123c}
.ctx-legend{display:flex;flex-wrap:wrap;gap:8px}
.ctx-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:14px}
.ctx-card{display:grid;align-content:start;gap:10px;padding:16px 18px;border:1px solid #e7e2d8;border-left-width:3px;border-radius:12px;background:#ffffff;break-inside:avoid}
.ctx-card.is-pos{border-left-color:#15803d}
.ctx-card.is-info{border-left-color:#c24d18}
.ctx-card.is-warn{border-left-color:#b45309}
.ctx-card.is-danger{border-left-color:#be123c}
.ctx-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.ctx-card-head h3{font-size:14.5px;line-height:1.45}
.ctx-card-badges{display:flex;flex-wrap:wrap;gap:6px;flex-shrink:0}
.ctx-dl{display:grid;gap:8px;margin:0}
.ctx-dl dt{font-size:11.5px;font-weight:600;color:#68625b}
.ctx-dl dd{margin:2px 0 0;font-size:13px;color:#292524;white-space:pre-wrap;line-height:1.55}
table{width:100%;border-collapse:collapse;table-layout:fixed;text-align:left;font-size:13.5px;margin-top:4px}
th,td{padding:12px 10px;border-bottom:1px solid #ece7dc;vertical-align:top;white-space:pre-wrap}
thead th{font-size:12px;font-weight:600;color:#68625b;background:#faf8f4;border-bottom:1px solid #e7e2d8}
tbody th{font-weight:600;color:#1c1917}
tbody tr:last-child th,tbody tr:last-child td{border-bottom:0}
th:first-child{width:24%}th:nth-child(2){width:15%}th:last-child{width:${scoredCriteria ? '12%' : '61%'}}
main,td,th,li,dd,p,h1,h2,h3{overflow-wrap:anywhere;word-break:normal}
footer{padding:12px 4px;font-size:12.5px;color:#68625b;text-align:center}
@media (max-width:680px){
  body{padding:14px 10px 28px}
  .hero,.card-section{padding:18px 16px}
  .meta-strip{grid-template-columns:repeat(2,minmax(0,1fr))}
  .visual-board,.rating-dimensions,.swot-grid,.followup-grid,.ctx-grid{grid-template-columns:minmax(0,1fr)}
  .score-panel{width:100%;text-align:left}
  .bar-row{grid-template-columns:minmax(84px,112px) minmax(0,1fr) 38px}
}
@page{size:A4;margin:12mm}
@media print{
  html{background:#ffffff;font-size:13px}
  body{padding:0}
  main{max-width:none;gap:12px}
  .hero,.card-section,.insight-card,.rating-dimension{box-shadow:none;break-inside:avoid}
  .card-section:has(.rating-dimensions),.card-section:has(table){break-inside:auto}
  h1,h2,dt{break-after:avoid}
  thead{display:table-header-group}
  tr,p,li{orphans:3;widows:3}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
</style></head><body><main>
<header class="hero">
  <p class="brand"><i aria-hidden="true"></i>FORGE HR OS · 招聘决策可视化报告</p>
  <div class="heading"><h1>${escapeHtml(title)}</h1>${scoreBlock}</div>
  <dl class="meta-strip">${meta.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value || '未提供')}</dd></div>`).join('')}</dl>
</header>
<section class="card-section"><div class="section-head"><h2>综合判断</h2></div><p class="summary-text">${escapeHtml(analysis.summary || '未提供')}</p></section>
${rating ? ratingSections(rating) : ''}
<section class="card-section"><div class="section-head"><h2>SWOT 综合评估矩阵</h2><span class="muted">已综合优势、待核实、机会与风险</span></div><div class="swot-grid">${quadCard('候选人优势', mergedStrengths, 'is-pos', 'S')}${quadCard('待核实事项', mergedGaps, 'is-warn', 'W')}${quadCard('机会与潜力', mergedOpps, 'is-info', 'O')}${quadCard('风险与核验', mergedRisks, 'is-danger', 'T')}</div></section>
${criteria.length ? `<section class="card-section"><div class="section-head"><h2>岗位要求匹配</h2><span class="muted">共 ${criteria.length} 项</span></div><table><thead><tr><th scope="col">岗位要求</th><th scope="col">判断</th><th scope="col">依据与核验</th>${scoredCriteria ? '<th scope="col">评分</th>' : ''}</tr></thead><tbody>${criteria.map(row => {
    const jText = row.judgment || '待核验';
    return `<tr><th scope="row">${escapeHtml(row.criterion || '未提供')}</th><td><span class="judge-pill ${judgeToneClass(jText)}">${escapeHtml(jText)}</span></td><td>${escapeHtml(row.evidence || '未提供')}${row.missingEvidence ? `<p>待补证：${escapeHtml(row.missingEvidence)}</p>` : ''}${row.verificationQuestion ? `<p>核验问题：${escapeHtml(row.verificationQuestion)}</p>` : ''}</td>${scoredCriteria ? `<td>${scoreText(row.score, '待核验')}</td>` : ''}</tr>`;
  }).join('')}</tbody></table></section>` : ''}
${otherSections.map(section => section.title === '公司情境分析'
  ? companyContextSectionHtml(section.items)
  : `<section class="card-section"><div class="section-head"><h2>${escapeHtml(section.title)}</h2><span class="muted">${section.items.length} 项</span></div><ul class="dot-list">${section.items.map(value => `<li>${escapeHtml(value)}</li>`).join('')}</ul></section>`).join('\n')}
<footer>${footerMode} · FORGE HR OS · 仅供招聘评估与面试参考</footer>
</main></body></html>`;
}
