import { SaxesParser } from 'saxes';
import * as XLSX from 'xlsx';
import { budgetError, checkUnits, LIMITS } from './budget';
import { readOfficeZip } from './zip';
import type { ParsedDocument } from './types';

export async function parseOffice(buffer: ArrayBuffer, format: 'docx'|'xlsx'): Promise<ParsedDocument> {
  const zip = await readOfficeZip(buffer);
  const units: ParsedDocument['units'] = [], omittedReasons: string[] = [];
  if (format === 'docx') {
    const body = zip.file('word/document.xml');
    if (!body) throw new Error('文件格式不匹配：缺少 Word 正文。');
    const parser = new SaxesParser({ xmlns: true });
    let paragraph = 0, table = 0, excluded = 0, ignored = 0, inText = false, validDocument = false, validBody = false;
    const tables: Array<{ id: number; row: number; cell: number }> = [];
    const wordNamespaces = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']);
    const mathNamespaces = new Set(['http://schemas.openxmlformats.org/officeDocument/2006/math', 'http://purl.oclc.org/ooxml/officeDocument/math']);
    const ignoredTags = new Set(['drawing', 'pict', 'object', 'altChunk', 'txbxContent']);
    let current: { location: string; text: string } | undefined;
    parser.on('opentag', tag => {
      if (!excluded && !ignored && mathNamespaces.has(tag.uri)) omittedReasons.push('Word 正文公式（OMML）未提取。');
      if (!wordNamespaces.has(tag.uri)) return;
      const n = tag.local;
      if (n === 'document') validDocument = true;
      if (n === 'body') validBody = true;
      if (ignoredTags.has(n)) { ignored++; omittedReasons.push('Word 图片、嵌入对象和文本框未提取。'); }
      if (ignored) return;
      if (n === 'del' || n === 'moveFrom') excluded++;
      if (n === 'sym' && !excluded) omittedReasons.push('Word 依赖字体映射的正文符号未提取。');
      if (n === 'tbl') tables.push({ id: ++table, row: 0, cell: 0 });
      const active = tables.at(-1);
      if (n === 'tr' && active) { active.row++; active.cell = 0; }
      if (n === 'tc' && active) active.cell++;
      if (n === 'p' && !excluded) current = { location: active ? `table ${active.id} / row ${active.row} / cell ${active.cell} / paragraph ${++paragraph}` : `paragraph ${++paragraph}`, text: '' };
      if (n === 't') inText = true;
      if (current && !excluded && (n === 'tab' || n === 'br' || n === 'cr')) current.text += n === 'tab' ? '\t' : '\n';
    });
    parser.on('text', text => { if (current && inText && !excluded && !ignored) current.text += text; });
    parser.on('closetag', tag => {
      if (!wordNamespaces.has(tag.uri)) return;
      const n = tag.local;
      if (ignoredTags.has(n)) { ignored--; return; }
      if (ignored) return;
      if (n === 't') inText = false;
      if (n === 'p' && current && !excluded) {
        if (units.length >= LIMITS.units) throw budgetError('Word 段落过多');
        units.push({ ...current, kind: 'text' }); current = undefined;
      }
      if (n === 'tbl') tables.pop();
      if (n === 'del' || n === 'moveFrom') excluded--;
    });
    parser.write(await body.async('string')).close();
    if (!validDocument || !validBody) throw new Error('文件格式不匹配：Word 正文结构无效。');
    if (Object.keys(zip.files).some(n => /^word\/(header|footer|footnotes|endnotes|comments)/.test(n))) omittedReasons.push('Word 页眉、页脚、脚注、尾注和批注未纳入正文比较。');
  } else {
    if (!zip.file('xl/workbook.xml')) throw new Error('文件格式不匹配：缺少 Excel 工作簿。');
    const bytes = await zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' });
    const workbook = XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true, cellStyles: true, sheetStubs: true, bookVBA: false });
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const merges = new Map((sheet['!merges'] ?? []).map(range => [XLSX.utils.encode_cell(range.s), XLSX.utils.encode_range(range)]));
      for (const address of Object.keys(sheet).filter(k => !k.startsWith('!')).sort((a, b) => {
        const ca = XLSX.utils.decode_cell(a), cb = XLSX.utils.decode_cell(b); return ca.r - cb.r || ca.c - cb.c;
      })) {
        const cell = sheet[address] as XLSX.CellObject;
        const location = `${JSON.stringify(sheetName)}!${merges.get(address) ?? address}`;
        if (cell.v !== undefined) units.push({ location, kind: 'cell-value', text: cell.t === 'e' ? (cell.w ?? `Excel error ${cell.v}`) : String(cell.v) });
        if (cell.f !== undefined) units.push({ location, kind: 'cell-formula', text: cell.f });
        if (cell.z !== undefined) units.push({ location, kind: 'number-format', text: String(cell.z) });
        if (units.length % 1000 < 3) checkUnits(units);
      }
    }
    omittedReasons.push('Excel 字体、颜色、边框、布局、条件格式、图表、图片和批注未比较；公式只读取表达式及缓存值，不重新计算。');
  }
  checkUnits(units);
  return { format, units, extraction: omittedReasons.length ? 'partial' : 'complete', omittedReasons: [...new Set(omittedReasons)] };
}
