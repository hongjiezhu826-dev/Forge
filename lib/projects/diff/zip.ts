import JSZip from 'jszip';
import { SaxesParser } from 'saxes';
import { budgetError, LIMITS } from './budget';

type ByteStream = {
  on(event: 'data', callback: (data: Uint8Array) => void): ByteStream;
  on(event: 'error', callback: (error: Error) => void): ByteStream;
  on(event: 'end', callback: () => void): ByteStream;
  pause(): ByteStream;
  resume(): ByteStream;
};

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

/** Check directory sizes before inflation, then enforce actual streamed output sizes. */
export async function readOfficeZip(
  buffer: ArrayBuffer,
  limits: Pick<typeof LIMITS, "entries" | "entryBytes" | "inflatedBytes" | "ratio" | "units"> = LIMITS,
): Promise<JSZip> {
  const view = new DataView(buffer);
  if (view.byteLength < 22 || view.getUint32(0, true) !== 0x04034b50) throw new Error('文件损坏、加密或不是有效的 Office ZIP 文件。');
  let end = -1;
  for (let p = view.byteLength - 22; p >= Math.max(0, view.byteLength - 65557); p--) {
    if (view.getUint32(p, true) === 0x06054b50 && p + 22 + view.getUint16(p + 20, true) === view.byteLength) { end = p; break; }
  }
  if (end < 0) throw new Error('Office ZIP 目录损坏。');
  const count = view.getUint16(end + 10, true);
  if (count > limits.entries) throw budgetError('ZIP 文件项过多');
  if (view.getUint32(end + 4, true) !== 0 || view.getUint16(end + 8, true) !== count) throw new Error('不支持分卷 ZIP。');
  let p = view.getUint32(end + 16, true), total = 0;
  const names = new Set<string>();
  const metadata = new Map<string, { size: number; crc: number }>();
  const directoryEnd = p + view.getUint32(end + 12, true);
  if (directoryEnd !== end) throw new Error('不支持 ZIP64 或损坏的 ZIP 目录。');
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || view.getUint32(p, true) !== 0x02014b50) throw new Error('Office ZIP 目录损坏。');
    const compressed = view.getUint32(p + 20, true), size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true), extraLength = view.getUint16(p + 30, true), commentLength = view.getUint16(p + 32, true);
    const next = p + 46 + nameLength + extraLength + commentLength;
    if (next > end) throw new Error('Office ZIP 目录损坏。');
    const name = new TextDecoder().decode(new Uint8Array(buffer, p + 46, nameLength));
    if (names.has(name) || name.split('/').includes('..') || name.startsWith('/') || name.includes('\\')) throw new Error('Office ZIP 路径重复或无效。');
    names.add(name);
    metadata.set(name, { size, crc: view.getUint32(p + 16, true) });
    if (view.getUint16(p + 8, true) & 1) throw new Error('不支持加密 Office 文件。');
    total += size;
    if (size > limits.entryBytes || total > limits.inflatedBytes || (size > 1024 * 1024 && size / Math.max(1, compressed) > limits.ratio)) throw budgetError('ZIP 解压大小或压缩比超限');
    p = next;
  }
  if (p !== end) throw new Error('Office ZIP 目录计数无效。');
  const zip = await JSZip.loadAsync(buffer);
  let actualTotal = 0, physicalCells = 0;
  // Replacing verified entries with their bytes prevents a second unbounded inflate in consumers.
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const chunks: Uint8Array[] = []; let size = 0, crc = 0xffffffff;
    await new Promise<void>((resolve, reject) => {
      // JSZip exposes this streaming API at runtime but omits it on JSZipObject's declaration.
      const stream = (entry as typeof entry & { internalStream(type: 'uint8array'): ByteStream }).internalStream('uint8array');
      stream.on('data', (chunk: Uint8Array) => {
        size += chunk.length; actualTotal += chunk.length;
        if (size > limits.entryBytes || actualTotal > limits.inflatedBytes) { stream.pause(); reject(budgetError('ZIP 实际解压大小超限')); return; }
        for (const byte of chunk) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
        chunks.push(chunk);
      }).on('error', reject).on('end', resolve).resume();
    });
    const expected = metadata.get(entry.name);
    if (!expected || expected.size !== size || expected.crc !== ((crc ^ 0xffffffff) >>> 0)) throw new Error('Office ZIP 内容校验失败，文件可能损坏。');
    const data = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
    if (entry.name.endsWith('.xml') || entry.name.endsWith('.rels')) {
      const xml = new TextDecoder('utf-8', { fatal: true }).decode(data);
      const parser = new SaxesParser();
      parser.on('doctype', () => { throw new Error('不支持含 DTD 的 Office XML。'); });
      if (/^xl\/worksheets\/[^/]+\.xml$/.test(entry.name)) {
        parser.on('opentag', tag => {
          if (tag.name.split(':').pop() === 'c' && ++physicalCells > limits.units) throw budgetError(`Excel 最多 ${limits.units} 个实际单元格`);
        });
      }
      parser.write(xml).close();
    }
    zip.file(entry.name, data);
  }
  return zip;
}
