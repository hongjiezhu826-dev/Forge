import type { ParsedDocument } from './types';

export const LIMITS = { fileBytes: 20 * 1024 * 1024, inflatedBytes: 64 * 1024 * 1024, entryBytes: 24 * 1024 * 1024, entries: 4096, ratio: 250, units: 200000, characters: 8_000_000, lineCharacters: 100000, pdfPages: 500 };
export function budgetError(detail: string): Error { return new Error(`超出本地解析预算（${detail}），请缩小文件后重试。`); }
export function checkUnits(units: ParsedDocument['units']): void {
  if (units.length > LIMITS.units) throw budgetError('最多 200000 个文本行或单元格属性');
  let count = 0, lines = 0;
  for (const unit of units) {
    count += unit.text.length;
    let start = 0;
    while (start <= unit.text.length) {
      const newline = unit.text.indexOf('\n', start);
      const end = newline < 0 ? unit.text.length : newline;
      if (end - start > LIMITS.lineCharacters) throw budgetError('单行最多 100000 字符');
      if (++lines > LIMITS.units) throw budgetError('最多 200000 个文本行或单元格属性');
      if (newline < 0) break;
      start = newline + 1;
    }
  }
  if (count > LIMITS.characters) throw budgetError('最多 8000000 字符');
}
