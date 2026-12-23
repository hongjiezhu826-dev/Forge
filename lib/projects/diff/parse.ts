import type { DiffFile, ParsedDocument } from './types';
import { budgetError, checkUnits, LIMITS } from './budget';

export async function parseDocument(file: DiffFile): Promise<ParsedDocument> {
  if (file.buffer.byteLength > LIMITS.fileBytes) throw budgetError('原件最多 20 MiB');
  const format = file.name.split('.').pop()?.toLowerCase();
  if (format === 'docx' || format === 'xlsx') return (await import('./parse-office')).parseOffice(file.buffer, format);
  if (format === 'pdf') return (await import('./parse-pdf')).parsePdf(file.buffer);
  if (format !== 'txt' && format !== 'csv') throw new Error('不支持此文件格式，请使用 TXT、CSV、DOCX、XLSX 或 PDF。');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer); }
  catch { throw new Error('文本编码不支持或文件损坏，请转换为 UTF-8。'); }
  if (text.includes('\0')) throw new Error('文件内容与文本格式不匹配。');
  text = text.replace(/\r\n?/g, '\n');
  const units: ParsedDocument['units'] = [];
  if (text.length > LIMITS.characters) throw budgetError('最多 8000000 字符');
  if (format === 'txt') {
    checkUnits([{ location: 'document', kind: 'text', text }]);
    text.split('\n').forEach((text, i) => units.push({ location: `line ${i + 1}`, kind: 'text', text }));
  }
  else {
    let value = '', row = 1, column = 0, quoted = false, closed = false;
    const emit = () => {
      let name = '', n = ++column;
      while (n) { n--; name = String.fromCharCode(65 + n % 26) + name; n = Math.floor(n / 26); }
      units.push({ location: `row ${row} / ${name}`, kind: 'cell-value', text: value }); value = ''; closed = false;
      if (units.length > LIMITS.units) throw budgetError('CSV 单元格过多');
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { value += '"'; i++; }
        else if (c === '"') { quoted = false; closed = true; }
        else value += c;
      } else if (c === ',') emit();
      else if (c === '\n') { emit(); row++; column = 0; }
      else if (c === '"' && !value && !closed) quoted = true;
      else { if (closed || c === '"') throw new Error('CSV 引号格式错误。'); value += c; }
    }
    if (quoted) throw new Error('CSV 引号未闭合。');
    if (text.length && !text.endsWith('\n')) emit();
  }
  checkUnits(units);
  return { format, units, extraction: 'complete', omittedReasons: [] };
}
