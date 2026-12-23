export type StandardChecklistRow = {
  level: string;
  name: string;
  status: '达标' | '部分达标' | '待核验' | '未达标';
  candidateEvidence: string;
};

type LevelCounts = { level: string; total: number; met: number; partial: number; pending: number; gap: number };

const statusKeys = { 达标: 'met', 部分达标: 'partial', 待核验: 'pending', 未达标: 'gap' } as const;

function compareLevels(a: string, b: string) {
  return Number(!a) - Number(!b) || a.localeCompare(b, 'zh-CN', { numeric: true });
}

function levelBasis(level: LevelCounts) {
  const counts = [`${level.met}/${level.total} 项达标`];
  if (level.partial) counts.push(`${level.partial} 项部分达标`);
  if (level.pending) counts.push(`${level.pending} 项待核验`);
  if (level.gap) counts.push(`${level.gap} 项未达标`);
  return `${level.level} ${counts.join('，')}。`;
}

export function qualificationLevelEstimate(rows: readonly StandardChecklistRow[]) {
  const countsByLevel = new Map<string, LevelCounts>();
  for (const row of rows) {
    const level = row.level.trim();
    if (!level) continue;
    const counts = countsByLevel.get(level) ?? { level, total: 0, met: 0, partial: 0, pending: 0, gap: 0 };
    counts.total += 1;
    counts[statusKeys[row.status]] += 1;
    countsByLevel.set(level, counts);
  }

  const levels = [...countsByLevel.values()]
    .sort((a, b) => compareLevels(a.level, b.level))
    .map(counts => ({ ...counts, metRate: counts.met / counts.total }));
  const descending = [...levels].reverse();
  const base = descending.find(level => level.metRate >= 0.7)
    ?? descending.find(level => level.met > 0)
    ?? descending.find(level => level.partial > 0);

  let headline = '暂无法定位等级（待面试补证）';
  let basis = levels.length ? '各等级均缺少达标或部分达标的证据。' : '当前清单没有标注等级的条目。';
  if (base) {
    const next = levels[levels.indexOf(base) + 1];
    basis = levelBasis(base) + (next ? levelBasis(next) : '');
    if (next && base.metRate >= 0.7 && (next.partial > 0 || next.pending > 0)) {
      headline = `大致位于 ${base.level} 与 ${next.level} 之间`;
    } else if (base.met === base.total) {
      headline = `初步达到 ${base.level} 水平`;
    } else {
      headline = `初步接近 ${base.level} 水平（证据待核验）`;
    }
  }

  const missingCapabilities = rows.flatMap(({ level, name, status, candidateEvidence }) =>
    status === '未达标' || status === '待核验' ? [{ level: level.trim(), name, status, brief: candidateEvidence.trim() }] : [],
  ).sort((a, b) => compareLevels(a.level, b.level) || Number(a.status === '待核验') - Number(b.status === '待核验'));

  return {
    headline,
    note: `${basis}基于简历已有证据的初步参考，需面试核验。`,
    levels,
    missingCapabilities,
  };
}
