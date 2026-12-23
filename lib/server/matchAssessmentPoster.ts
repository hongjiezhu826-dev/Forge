import type { RecruitmentMatchRating } from '../recruitment/matchRating';

/** Match-assessment poster input reuses the stored application_match analysis output. */
export type MatchAssessmentInput = {
  candidateName: string;
  positionTitle: string;
  interviewTitle: string;
  generatedAt: string;
  summaryMode?: 'ai' | 'original';
  reportTitle?: string;
  assessmentKind?: 'preliminary' | 'match' | 'preparation';
  sections?: Array<{ title: string; items: string[] }>;
  analysis: {
    matchScore: number | null;
    matchRating?: RecruitmentMatchRating;
    overallScore?: number | null;
    grade?: string;
    summary: string;
    strengths: string[];
    gaps: string[];
    risks: string[];
    criteria?: Array<{ criterion?: string; judgment?: string; evidence?: string; score?: number | null; missingEvidence?: string; verificationQuestion?: string }>;
  };
};

const WIDTH = 1600, MARGIN = 96, GAP = 32, PADDING = 36;
const COLUMN = (WIDTH - MARGIN * 2 - GAP) / 2;
const BODY_TOP = 126, BODY_BOTTOM = 34;
const FONT_SANS = "'Microsoft YaHei', 'PingFang SC', Helvetica, Arial, sans-serif";
const FONT_MONO = FONT_SANS;
type PosterLine = { text: string; heading: boolean };
type PosterCard = { title: string; lines: PosterLine[] };
const lineHeight = (line: PosterLine) => line.heading ? 46 : 42;

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character] ?? character);
}

function displayWidth(character: string) {
  return /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/u.test(character) ? 1 : 0.56;
}

function wrapText(text: string, maxWidth: number, fontSize: number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/u)) {
    let line = '', width = 0;
    for (const character of Array.from(paragraph)) {
      const characterWidth = displayWidth(character) * fontSize;
      if (line && width + characterWidth > maxWidth) {
        // Move the preceding character with closing punctuation instead of orphaning it.
        if (/[。，；：！？、）】》」』]/u.test(character)) {
          const previous = Array.from(line);
          let carry = previous.pop() ?? '';
          while (previous.length > 1 && /^[。，；：！？、）】》」』]/u.test(carry)) carry = previous.pop() + carry;
          lines.push(previous.join('')); line = carry + character;
          width = Array.from(line).reduce((sum, part) => sum + displayWidth(part) * fontSize, 0);
        } else {
          lines.push(line); line = character; width = characterWidth;
        }
      } else {
        line += character; width += characterWidth;
      }
    }
    lines.push(line);
  }
  return lines;
}

function buildColumns(input: MatchAssessmentInput): PosterCard[][] {
  const analysis = input.analysis;
  const list = (values: string[]): PosterLine[] => values.filter(value => value.trim()).map(text => ({ text: `• ${text}`, heading: false }));
  const criteria: PosterLine[] = (analysis.criteria ?? []).flatMap(row => {
    const heading = [row.criterion, typeof row.score === 'number' && Number.isFinite(row.score) ? `${row.score} 分` : ''].filter(Boolean).join(' · ');
    return [
      ...(heading ? [{ text: heading, heading: true }] : []),
      ...(row.judgment ? [{ text: `判断：${row.judgment}`, heading: false }] : []),
      ...(row.evidence ? [{ text: `依据：${row.evidence}`, heading: false }] : []),
    ];
  });
  return [
    [{ title: '候选人优势', lines: list(analysis.strengths) }, { title: '劣势与待补证', lines: list(analysis.gaps) }],
    [{ title: '风险点与核验问题', lines: list(analysis.risks) }, { title: '岗位要求匹配', lines: criteria }],
  ].map(column => column.filter(card => card.lines.length));
}

function measureCard(card: PosterCard, width: number) {
  const lines = card.lines.flatMap(row => wrapText(row.text, width - PADDING * 2, row.heading ? 32 : 30)
    .map(text => ({ text, heading: row.heading })));
  const height = BODY_TOP + lines.slice(0, -1).reduce((sum, line) => sum + lineHeight(line), 0) + BODY_BOTTOM;
  return { ...card, lines, height };
}

function renderCard(card: ReturnType<typeof measureCard>, x: number, y: number, width: number) {
  const elements = [
    `<g data-poster-card="${escapeXml(card.title)}">`,
    `<rect x="${x + 1}" y="${y + 1}" width="${width - 2}" height="${card.height - 2}" fill="none" stroke="#D6D6D2" stroke-width="2"/>`,
    `<rect x="${x}" y="${y}" width="8" height="${card.height}" fill="#EA580C"/>`,
    `<rect x="${x + 9}" y="${y + 2}" width="${width - 11}" height="84" fill="#F4F4F2"/>`,
    `<text x="${x + PADDING}" y="${y + 57}" font-family="${FONT_SANS}" font-size="38" font-weight="700" fill="#111111">${escapeXml(card.title)}</text>`,
  ];
  let baseline = y + BODY_TOP;
  for (const line of card.lines) {
    elements.push(`<text x="${x + PADDING}" y="${baseline}" font-family="${FONT_SANS}" font-size="${line.heading ? 32 : 30}" font-weight="${line.heading ? 700 : 400}" fill="#111111">${escapeXml(line.text)}</text>`);
    baseline += lineHeight(line);
  }
  elements.push('</g>');
  return elements.join('\n');
}

function renderHeaderStars(stars: number | null): string {
  if (typeof stars !== 'number' || !Number.isFinite(stars) || stars < 1 || stars > 5) return '';
  const paths = Array.from({ length: 5 }, (_, index) => {
    const x = WIDTH - MARGIN - 210 + index * 42, y = 105;
    const path = `M ${x + 16},${y} ${x + 20},${y + 11} ${x + 32},${y + 12} ${x + 23},${y + 20} ${x + 26},${y + 32} ${x + 16},${y + 25} ${x + 6},${y + 32} ${x + 9},${y + 20} ${x},${y + 12} ${x + 12},${y + 11} Z`;
    const fillWidth = Math.max(0, Math.min(1, stars - index)) * 32;
    return `<defs><clipPath id="header-star-${index}"><rect x="${x}" y="${y}" width="${fillWidth}" height="32"/></clipPath></defs><path d="${path}" fill="#D6D6D2"/><path d="${path}" fill="#EA580C" clip-path="url(#header-star-${index})"/>`;
  }).join('');
  return `<g role="img" aria-label="${stars.toFixed(1)} / 5 星">${paths}</g>`;
}

/** Full text at readable sizes; the canvas grows with the supplied assessment. */
export function buildMatchAssessmentPosterSvg(input: MatchAssessmentInput): string {
  const score = input.analysis.overallScore ?? input.analysis.matchScore;
  const showScore = !input.assessmentKind || input.assessmentKind === 'match';
  const rating = showScore && input.analysis.matchRating?.version === 'five-star-v1' ? input.analysis.matchRating : undefined;
  const date = new Date(input.generatedAt);
  const dateText = Number.isFinite(date.getTime()) ? date.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) : input.generatedAt;
  const meta = `候选人 ${input.candidateName || '待确认'} · 目标岗位 ${input.positionTitle || '待确认'} · ${input.interviewTitle || '面试'} · ${dateText}`;
  const metaLines = wrapText(meta, WIDTH - MARGIN * 2, 28);
  const elements: string[] = [];
  let top = 306 + (metaLines.length - 1) * 40 + 54;
  if (input.analysis.summary.trim()) {
    const summary = measureCard({ title: '综合判断', lines: [{ text: input.analysis.summary, heading: false }] }, WIDTH - MARGIN * 2);
    elements.push(renderCard(summary, MARGIN, top, WIDTH - MARGIN * 2));
    top += summary.height + GAP;
  }
  if (rating) {
    const ratingCards: PosterCard[] = [
      { title: '匹配推荐', lines: [
        { text: rating.recommendation, heading: true },
        { text: rating.explanation, heading: false },
        { text: `证据覆盖度 ${rating.evidenceCoverage}%`, heading: false },
        ...rating.criticalGaps.map(text => ({ text: `关键缺口：${text}`, heading: false })),
        ...rating.criticalUnknowns.map(text => ({ text: `关键待核验：${text}`, heading: false })),
      ].filter(line => line.text.trim()) },
      { title: '五星维度评估', lines: rating.dimensions.flatMap(dimension => [
        { text: `${dimension.label} · 权重 ${dimension.weight}% · ${typeof dimension.stars === 'number' && Number.isFinite(dimension.stars) && dimension.stars >= 1 && dimension.stars <= 5 ? `${dimension.stars} / 5 星` : '待核验'}`, heading: true },
        ...(dimension.judgment ? [{ text: `判断：${dimension.judgment}`, heading: false }] : []),
        ...(dimension.requirement ? [{ text: `岗位要求：${dimension.requirement}`, heading: false }] : []),
        { text: `候选人证据：${dimension.evidence || '待补证'}`, heading: false },
        ...(dimension.reason ? [{ text: `评分依据：${dimension.reason}`, heading: false }] : []),
        ...(dimension.verificationQuestion ? [{ text: `核验问题：${dimension.verificationQuestion}`, heading: false }] : []),
      ]) },
    ];
    for (const source of ratingCards.filter(card => card.lines.length)) {
      const card = measureCard(source, WIDTH - MARGIN * 2);
      elements.push(renderCard(card, MARGIN, top, WIDTH - MARGIN * 2));
      top += card.height + GAP;
    }
  }
  const bottoms = buildColumns(input).map((cards, column) => {
    let y = top;
    for (const source of cards) {
      const card = measureCard(source, COLUMN);
      elements.push(renderCard(card, MARGIN + column * (COLUMN + GAP), y, COLUMN));
      y += card.height + GAP;
    }
    return cards.length ? y - GAP : top - GAP;
  });
  const height = Math.max(1200, Math.max(...bottoms) + 128);
  const scoreBlock = !showScore ? '' : rating
    ? `<text x="${WIDTH - MARGIN}" y="202" text-anchor="end" font-family="${FONT_SANS}" font-size="56" font-weight="800" fill="#EA580C">${typeof rating.overallStars === 'number' && Number.isFinite(rating.overallStars) && rating.overallStars >= 1 && rating.overallStars <= 5 ? `${rating.overallStars.toFixed(1)} / 5 星` : '待补证'}</text><text x="${WIDTH - MARGIN}" y="248" text-anchor="end" font-family="${FONT_SANS}" font-size="28" font-weight="600" fill="#111111">综合匹配星级</text>`
    : typeof score === 'number' && Number.isFinite(score)
    ? `<text x="${WIDTH - MARGIN}" y="202" text-anchor="end" font-family="${FONT_SANS}" font-size="96" font-weight="800" fill="#EA580C">${score}</text><text x="${WIDTH - MARGIN}" y="248" text-anchor="end" font-family="${FONT_SANS}" font-size="28" font-weight="600" fill="#111111">${escapeXml(input.analysis.grade ? `综合评级 ${input.analysis.grade}` : '岗位匹配参考')}</text>`
    : `<text x="${WIDTH - MARGIN}" y="248" text-anchor="end" font-family="${FONT_SANS}" font-size="26" fill="#777777">本报告未生成综合评分</text>`;
  const footer = input.summaryMode === 'ai' ? 'AI 提炼 · 供面试参考' : '完整评估 · 供面试参考';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">
<rect width="${WIDTH}" height="${height}" fill="#FFFFFF"/>
<rect width="${WIDTH}" height="16" fill="#111111"/><rect y="16" width="${WIDTH}" height="8" fill="#EA580C"/>
<text x="${MARGIN}" y="100" font-family="${FONT_MONO}" font-size="28" font-weight="700" fill="#EA580C" letter-spacing="2">FORGE HR OS / 招聘面试</text>
<text x="${MARGIN}" y="202" font-family="${FONT_SANS}" font-size="76" font-weight="800" fill="#111111">简历匹配度评估</text>
${scoreBlock}
${rating ? renderHeaderStars(rating.overallStars) : ''}
${metaLines.map((text, index) => `<text x="${MARGIN}" y="${306 + index * 40}" font-family="${FONT_SANS}" font-size="28" fill="#777777">${escapeXml(text)}</text>`).join('\n')}
${elements.join('\n')}
<text x="${MARGIN}" y="${height - 52}" font-family="${FONT_SANS}" font-size="24" fill="#777777">${footer}</text>
</svg>`;
}

export function matchAssessmentSvgBytes(svg: string): Uint8Array {
  return new TextEncoder().encode(svg);
}
