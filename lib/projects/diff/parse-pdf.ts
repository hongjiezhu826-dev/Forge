import { budgetError, checkUnits, LIMITS } from './budget';
import type { ParsedDocument } from './types';

export async function parsePdf(buffer: ArrayBuffer): Promise<ParsedDocument> {
  if (!new TextDecoder().decode(buffer.slice(0, 5)).startsWith('%PDF-')) throw new Error('文件损坏或不是 PDF。');
  // Text extraction runs inside the dedicated outer worker. The local PDF handler
  // avoids a nested worker and never evaluates document JavaScript or loads URLs.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const handler = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  Object.assign(globalThis, { pdfjsWorker: handler });
  const loading = pdfjs.getDocument({ data: buffer.slice(0), isEvalSupported: false, useSystemFonts: true, disableFontFace: true, useWasm: false });
  const units: ParsedDocument['units'] = [], omittedPages: number[] = [];
  try {
    const document = await loading.promise;
    if (document.numPages > LIMITS.pdfPages) throw budgetError('PDF 最多 500 页');
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i), content = await page.getTextContent();
      let line = '', lineIndex = 1, anyText = false;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str; anyText ||= Boolean(item.str.trim());
        if (item.hasEOL) { units.push({ location: `page ${i} / line ${lineIndex++}`, kind: 'text', text: line }); line = ''; }
        else line += ' ';
      }
      if (line.trim()) units.push({ location: `page ${i} / line ${lineIndex}`, kind: 'text', text: line.trimEnd() });
      if (!anyText) omittedPages.push(i);
      page.cleanup(); checkUnits(units);
    }
    const ranges: string[] = [];
    for (let i = 0; i < omittedPages.length; i++) {
      const start = omittedPages[i];
      while (omittedPages[i + 1] === omittedPages[i] + 1) i++;
      ranges.push(start === omittedPages[i] ? String(start) : `${start}-${omittedPages[i]}`);
    }
    // Reserve room for the comparison-side label within the API's 500-character limit.
    // Even 500 separate page numbers fit in six chunks per document, below 30 combined.
    const omittedReasons: string[] = [];
    let chunk = '';
    for (const range of ranges) {
      if (chunk.length + range.length + 2 > 450) { omittedReasons.push(`PDF pages ${chunk} 无可提取文本，未做 OCR。`); chunk = ''; }
      chunk += `${chunk ? ', ' : ''}${range}`;
    }
    if (chunk) omittedReasons.push(`PDF pages ${chunk} 无可提取文本，未做 OCR。`);
    return { format: 'pdf', units, extraction: omittedReasons.length ? (units.some(u => u.text.trim()) ? 'partial' : 'unsupported') : 'complete', omittedReasons };
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new Error('不支持加密 PDF，请先解除密码。');
    throw error;
  } finally { await loading.destroy(); }
}
