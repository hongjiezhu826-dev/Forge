import type { ParsedDocument, DiffResult } from './types';
import { diffArrays } from 'diff';
import { budgetError, checkUnits } from './budget';
import { alignXlsxUnits } from './xlsx-alignment';

export const PARSER_VERSION = 'deliverable-parser/1.0.2';
export const DIFF_VERSION = 'deliverable-diff/1.0.4';

function changedRanges(before: string[], after: string[]) {
  const changes = diffArrays(before, after, { timeout: 3000, maxEditLength: 20000 });
  if (!changes) throw budgetError('差异计算超过 3 秒或 20000 个编辑步骤');
  const ranges: Array<{ startA: number; startB: number; endA: number; endB: number }> = [];
  let a = 0, b = 0;
  for (let i = 0; i < changes.length; i++) {
    if (!changes[i].added && !changes[i].removed) { a += changes[i].count; b += changes[i].count; continue; }
    const startA = a, startB = b;
    while (i < changes.length && (changes[i].added || changes[i].removed)) {
      if (changes[i].removed) a += changes[i].count;
      if (changes[i].added) b += changes[i].count;
      i++;
    }
    i--; ranges.push({ startA, startB, endA: a, endB: b });
  }
  return ranges;
}

export function compareDocuments(baseline: ParsedDocument, target: ParsedDocument): Pick<DiffResult, 'blocks'|'coverage'> {
  if (baseline.format !== target.format) throw new Error('两个版本的文件格式不同，无法比较。');
  checkUnits(baseline.units); checkUnits(target.units);
  const blocks: DiffResult['blocks'] = [];
  const add = (kind: DiffResult['blocks'][number]['kind'], oldLocation: string, newLocation: string, before: string, after: string) => {
    // Sequential IDs are deterministic and collision free for an ordered full diff.
    blocks.push({ id: `block-${String(blocks.length + 1).padStart(6, '0')}`, kind, oldLocation, newLocation, before, after });
  };
  if (baseline.format === 'csv') {
    const rows = (units: ParsedDocument['units']) => {
      const grouped = new Map<string, ParsedDocument['units']>();
      for (const unit of units) { const row = unit.location.split(' / ')[0]; if (!grouped.has(row)) grouped.set(row, []); grouped.get(row)!.push(unit); }
      return [...grouped.values()];
    };
    const oldRows = rows(baseline.units), newRows = rows(target.units);
    for (const range of changedRanges(oldRows.map(row => JSON.stringify(row.map(u => u.text))), newRows.map(row => JSON.stringify(row.map(u => u.text))))) {
      const count = Math.max(range.endA - range.startA, range.endB - range.startB);
      for (let i = 0; i < count; i++) {
        const a = range.startA + i < range.endA ? oldRows[range.startA + i] : [];
        const b = range.startB + i < range.endB ? newRows[range.startB + i] : [];
        for (let c = 0; c < Math.max(a.length, b.length); c++) {
          if (a[c]?.text !== b[c]?.text) add('cell-value', a[c]?.location ?? '', b[c]?.location ?? '', a[c]?.text ?? '', b[c]?.text ?? '');
        }
      }
    }
  } else if (baseline.format === 'xlsx') {
    for (const { before, after, shapeChanged } of alignXlsxUnits(baseline.units, target.units)) {
      if (!before || !after || before.text !== after.text || shapeChanged) add((after ?? before)!.kind, before?.location ?? '', after?.location ?? '', before?.text ?? '', after?.text ?? '');
    }
  } else {
    const lines = (units: ParsedDocument['units']) => units.flatMap(u => u.text.split('\n').map((text, i, parts) => ({ ...u, text, location: parts.length > 1 ? `${u.location} / line ${i + 1}` : u.location })));
    const oldLines = lines(baseline.units), newLines = lines(target.units);
    checkUnits(oldLines); checkUnits(newLines);
    for (const { startA, startB, endA: a, endB: b } of changedRanges(oldLines.map(u => u.text), newLines.map(u => u.text))) {
      const old = oldLines.slice(Math.max(0, startA - 3), Math.min(oldLines.length, a + 3));
      const next = newLines.slice(Math.max(0, startB - 3), Math.min(newLines.length, b + 3));
      add('text', a > startA ? `${oldLines[startA].location} .. ${oldLines[a - 1].location}` : '', b > startB ? `${newLines[startB].location} .. ${newLines[b - 1].location}` : '', old.map(u => u.text).join('\n'), next.map(u => u.text).join('\n'));
    }
  }
  const extraction = baseline.extraction === 'unsupported' || target.extraction === 'unsupported' ? 'unsupported' : baseline.extraction === 'partial' || target.extraction === 'partial' ? 'partial' : 'complete';
  const omittedReasons = baseline.format === 'pdf'
    ? [...baseline.omittedReasons.map(reason => `基准版：${reason}`), ...target.omittedReasons.map(reason => `目标版：${reason}`)]
    : [...new Set([...baseline.omittedReasons, ...target.omittedReasons])];
  return { blocks, coverage: { extraction, totalBlocks: blocks.length, submittedBlockIds: [], omittedReasons } };
}
