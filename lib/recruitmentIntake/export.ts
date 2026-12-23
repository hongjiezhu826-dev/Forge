import {INTAKE_TEMPLATE_VERSION, intakeTemplate, validateHandwrittenSignature} from './schema';

export type RegistrationExportMetadata = {companyName?: string; submittedAt?: string};
type ExportSection = {title: string; headers: string[]; rows: string[][]; pairs?: boolean};
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : '未填写';
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function buildRegistrationExport(value: unknown, metadata: RegistrationExportMetadata = {}) {
  const data = record(value);
  const template = intakeTemplate(data);
  const excluded = new Set<string>(['signature', 'personalStatement', 'handwrittenSignature']);
  const fields = template.fields.filter(field => !excluded.has(field.key));
  const pairs: string[][] = [];
  for (let index = 0; index < fields.length; index += 2) {
    const first = fields[index], second = fields[index + 1];
    pairs.push([first.label, text(data[first.key]), second?.label ?? '', second ? text(data[second.key]) : '']);
  }
  const sections: ExportSection[] = [{title: '个人信息', headers: [], rows: pairs, pairs: true}];
  for (const section of template.sections) {
    const entries = Array.isArray(data[section.key]) ? data[section.key] as unknown[] : [];
    sections.push({title: section.label, headers: section.fields.map(field => field.label),
      rows: (entries.length ? entries : [{}]).map(entry => section.fields.map(field => text(record(entry)[field.key])))});
  }
  sections.push({title: '个人说明', headers: [], rows: [[text(data.personalStatement)]]});
  sections.push({title: '本人确认', headers: [], rows: [
    ['填写人签名', text(data.signature)], ['真实性声明', template.attestation],
    ['真实性确认', data.consent === true ? '本人已确认' : '未记录确认'],
    ['提交时间', metadata.submittedAt ? formatTime(metadata.submittedAt) : '未记录'],
  ]});
  if (template.source) sections[sections.length - 1].rows.push(['模板编号', template.source]);
  return {title: '个人履历表', companyName: metadata.companyName || '企业名称未记录', name: text(data.name), sections};
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : `${new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false}).format(date)}（北京时间）`;
}

/** Keep every submitted character, including explicit line breaks and unbroken identifiers. */
export function wrapRegistrationText(value: string, width: number, measure: (text: string) => number): string[] {
  return value.replaceAll('\r\n', '\n').split('\n').flatMap(paragraph => {
    const lines: string[] = [];
    let line = '';
    for (const char of paragraph) {
      if (line && measure(line + char) > width) {lines.push(line); line = '';}
      line += char;
    }
    lines.push(line);
    return lines;
  });
}

export async function createRegistrationPng(value: unknown, metadata: RegistrationExportMetadata = {}): Promise<Blob> {
  await document.fonts?.ready;
  const form = buildRegistrationExport(value, metadata);
  const signature = await loadHandwrittenSignature(record(value).handwrittenSignature);
  if (record(value).templateVersion === INTAKE_TEMPLATE_VERSION) return createTemplateRegistrationPng(record(value), metadata, signature);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器无法生成登记表图片，请更换浏览器重试。');
  const width = 1200, pageHeight = 3508 / 2480 * width, margin = 48, contentWidth = width - margin * 2, padding = 10, lineHeight = 27;
  const font = '19px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  type Cell = {x: number; y: number; width: number; height: number; lines: string[]; heading: boolean; signature: boolean};
  const cells: Cell[] = [], headings: {title: string; y: number}[] = [];
  context.font = font;
  const measure = (value: string) => context.measureText(value).width;
  const companyLines = wrapRegistrationText(form.companyName, contentWidth, measure);
  let y = 94 + companyLines.length * lineHeight + 20;
  let confirmationStart = 0, confirmationCell = 0;
  for (const section of form.sections) {
    if (section.title === '本人确认') {confirmationStart = y; confirmationCell = cells.length;}
    headings.push({title: section.title, y}); y += 38;
    const columns = section.rows[0].length;
    const widths = columns === 4 ? [210, 342, 210, 342] : columns === 2 ? [210, contentWidth - 210]
      : columns === 5 ? [145, 145, 330, 260, 224] : columns === 3 ? [240, 200, contentWidth - 440] : [contentWidth];
    for (const [index, row] of [...(section.headers.length ? [section.headers] : []), ...section.rows].entries()) {
      const wrapped = row.map((value, column) => wrapRegistrationText(value, widths[column] - padding * 2, measure));
      const signatureRow = section.title === '本人确认' && index === 0 && signature !== null;
      const height = Math.max(Math.max(...wrapped.map(lines => lines.length)) * lineHeight + padding * 2, signatureRow ? 112 : 0);
      let x = margin;
      wrapped.forEach((lines, column) => {cells.push({x, y, width: widths[column], height, lines, signature: signatureRow && column === 1, heading: (section.headers.length > 0 && index === 0) || (section.pairs === true && column % 2 === 0)}); x += widths[column];});
      y += height;
    }
    y += 18;
  }
  const height = Math.max(pageHeight, y + margin);
  const bottomSpace = height - margin - y;
  if (confirmationStart && bottomSpace > 0) {
    headings[headings.length - 1].y += bottomSpace;
    for (const cell of cells.slice(confirmationCell)) cell.y += bottomSpace;
  }
  // Preserve all rows in one fixed A4 image; long histories scale as a whole without clipping.
  const scale = Math.min(2480 / width, 3508 / height);
  canvas.width = 2480; canvas.height = 3508;
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate((canvas.width - width * scale) / 2, 0); context.scale(scale, scale);
  context.textBaseline = 'top'; context.fillStyle = '#111111'; context.font = 'bold 32px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  context.fillText(form.title, margin, 36);
  context.font = font; companyLines.forEach((line, index) => context.fillText(line, margin, 88 + index * lineHeight));
  for (const heading of headings) {
    context.fillStyle = '#EA580C'; context.fillRect(margin, heading.y + 2, 4, 26);
    context.fillStyle = '#111111'; context.font = `bold ${font}`; context.fillText(heading.title, margin + 16, heading.y);
  }
  for (const cell of cells) {
    context.fillStyle = cell.heading ? '#F4F4F2' : '#ffffff'; context.fillRect(cell.x, cell.y, cell.width, cell.height);
    context.strokeStyle = '#bbbbbb'; context.lineWidth = 1; context.strokeRect(cell.x, cell.y, cell.width, cell.height);
    context.fillStyle = '#111111'; context.font = cell.heading ? `bold ${font}` : font;
    if (cell.signature && signature) {
      const ratio = Math.min((cell.width - padding * 2) / signature.naturalWidth, (cell.height - padding * 2) / signature.naturalHeight);
      const imageWidth = signature.naturalWidth * ratio, imageHeight = signature.naturalHeight * ratio;
      context.drawImage(signature, cell.x + (cell.width - imageWidth) / 2, cell.y + (cell.height - imageHeight) / 2, imageWidth, imageHeight);
    } else {
      const textTop = cell.y + (cell.height - cell.lines.length * lineHeight) / 2;
      cell.lines.forEach((line, index) => context.fillText(line, cell.x + padding, textTop + index * lineHeight));
    }
  }
  const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片生成失败，请重试。')), 'image/png'));
  return registrationPngWithPrintDensity(png);
}

export function registrationPhotoUrl(value: unknown): string | null {
  const id = record(value).photoDocumentId;
  return typeof id === 'string' && id.length > 0 && id.length <= 100 ? `/api/recruitment-os/files?id=${encodeURIComponent(id)}` : null;
}

/** The authenticated files route rechecks tenant, document access and soft deletion. */
export async function fetchRegistrationPhoto(value: unknown): Promise<Blob | null> {
  const url = registrationPhotoUrl(value);
  if (!url) return null;
  let response: Response;
  try {response = await fetch(url, {credentials: 'same-origin', cache: 'no-store'});}
  catch {throw new Error('照片读取失败，登记表尚未导出。请检查网络后重试。');}
  if (!response.ok) throw new Error('照片读取失败，登记表尚未导出。请刷新后重试，或联系管理员检查附件权限。');
  const blob = await response.blob();
  if (!['image/png', 'image/jpeg'].includes(blob.type) || !blob.size || blob.size > 5 * 1024 * 1024) throw new Error('照片格式无效，登记表尚未导出。请联系管理员检查照片。');
  return blob;
}

async function createTemplateRegistrationPng(data: Record<string, unknown>, metadata: RegistrationExportMetadata, signature: HTMLImageElement | null): Promise<Blob> {
  const photoBlob = await fetchRegistrationPhoto(data);
  let photo: HTMLImageElement | null = null;
  if (photoBlob) {
    const url = URL.createObjectURL(photoBlob);
    try {photo = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('照片无法解码，登记表尚未导出。请检查照片后重试。')); image.src = url;
    });} finally {URL.revokeObjectURL(url);}
  }
  const template = intakeTemplate(data), canvas = document.createElement('canvas'), context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器无法生成登记表图片，请更换浏览器重试。');
  const width = 1200, margin = 48, content = width - margin * 2, lineHeight = 25, padding = 10;
  // Every cell boundary is on the same 18-column grid, including merged cells.
  const grid = (spans: number[]) => spans.map(span => content * span / 18);
  const font = '19px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  context.font = font;
  type Cell = {x: number; y: number; w: number; h: number; lines: string[]; heading?: boolean; image?: HTMLImageElement | null};
  const cells: Cell[] = [];
  context.font = `bold ${font}`;
  const companyLines = wrapRegistrationText(metadata.companyName || '企业名称未记录', content, value => context.measureText(value).width);
  const titleTop = 52 + companyLines.length * lineHeight;
  context.font = font;
  let y = titleTop + 64;
  const val = (key: string) => text(data[key]);
  function row(values: string[], widths: number[], options: {heading?: boolean; pairs?: boolean; minHeight?: number} = {}) {
    const lines = values.map((value, i) => wrapRegistrationText(value, widths[i] - padding * 2, value => context!.measureText(value).width));
    const h = Math.max(options.minHeight ?? 45, ...lines.map(value => value.length * lineHeight + 2 * padding));
    let x = margin;
    lines.forEach((value, i) => {cells.push({x, y, w: widths[i], h, lines: value, heading: options.heading || (options.pairs && i % 2 === 0)}); x += widths[i];});
    y += h;
  }
  row(['填表日期', val('filledAt'), '应聘职位', val('positionTitle')], grid([2, 7, 2, 7]), {pairs: true});
  const photoTop = y, photoWidth = content * 3 / 18;
  for (const values of [
    ['姓名', val('name'), '性别', val('gender'), '出生日期', val('birthDate')],
    ['身高', val('height'), '学历', val('education'), '籍贯', val('nativePlace')],
    ['民族', val('ethnicity'), '政治面貌', val('politicalStatus'), '婚姻状况', val('maritalStatus')],
    ['技术职称', val('professionalTitle'), '身份证号码', val('idNumber'), '联系电话', val('phone')],
  ]) row(values, grid([2, 3, 2, 3, 2, 3]), {pairs: true, minHeight: 56});
  cells.push({x: margin + content - photoWidth, y: photoTop, w: photoWidth, h: y - photoTop, lines: photo ? [] : ['照片（选填）'], image: photo});
  for (const [label, key] of [['户口所在地', 'registeredAddress'], ['现住址', 'currentAddress']]) row([label, val(key)], grid([2, 16]), {pairs: true});
  function history(key: string, minimumRows: number) {
    const section = template.sections.find(section => section.key === key)!;
    row([section.label], [content], {heading: true});
    const widths = section.fields.length === 5 ? grid([3, 3, 5, 4, 3]) : grid([4, 4, 10]);
    row(section.fields.map(field => field.label), widths, {heading: true});
    const entries = Array.isArray(data[key]) ? data[key] as unknown[] : [];
    for (let i = 0; i < Math.max(entries.length, minimumRows); i++) row(section.fields.map(field => i < entries.length ? text(record(entries[i])[field.key]) : ''), widths);
  }
  history('educationHistory', 1); history('workHistory', 1); history('familyMembers', 1);
  row(['个人说明', val('personalStatement')], grid([2, 16]), {pairs: true, minHeight: 76});
  row(['电脑操作\n水平', val('computerSkills'), '语言水平', val('languageSkills')], grid([2, 7, 2, 7]), {pairs: true});
  history('emergencyContacts', 2);
  row(['是否能接受出差', val('acceptTravel')], grid([15, 3]), {pairs: true});
  row(['如有更好的发展机会，是否能考虑外派', val('acceptAssignment')], grid([15, 3]), {pairs: true});
  row(['电子邮箱（招聘联系）', val('email')], grid([4, 14]), {pairs: true});
  row([template.attestation], [content], {minHeight: 100});
  const signatureTop = y;
  row(['本人签名', signature ? '' : val('signature'), '确认状态', data.consent === true ? '本人已确认' : '未记录确认'], grid([2, 7, 2, 7]), {pairs: true, minHeight: 112});
  if (signature) cells.find(cell => cell.y === signatureTop && Math.abs(cell.x - margin - content * 2 / 18) < .01)!.image = signature;
  const footer = `表格编号：${template.source}    提交时间：${metadata.submittedAt ? formatTime(metadata.submittedAt) : '未记录'}`;
  const footerLines = wrapRegistrationText(footer, content, value => context.measureText(value).width);
  const height = Math.max(3508 / 2480 * width, y + 24 + footerLines.length * lineHeight + margin);
  const scale = Math.min(2480 / width, 3508 / height);
  canvas.width = 2480; canvas.height = 3508; context.fillStyle = '#fff'; context.fillRect(0, 0, 2480, 3508);
  context.translate((2480 - width * scale) / 2, 0); context.scale(scale, scale);
  context.textBaseline = 'top'; context.fillStyle = '#111'; context.font = `bold ${font}`;
  companyLines.forEach((line, index) => context.fillText(line, margin, 28 + index * lineHeight));
  context.font = 'bold 32px "Microsoft YaHei", "PingFang SC", Arial, sans-serif';
  const title = '个 人 履 历 表'; context.fillText(title, (width - context.measureText(title).width) / 2, titleTop);
  for (const cell of cells) {
    context.fillStyle = cell.heading ? '#f4f4f2' : '#fff'; context.fillRect(cell.x, cell.y, cell.w, cell.h);
    if (cell.image) {
      const ratio = Math.min((cell.w - 2 * padding) / cell.image.naturalWidth, (cell.h - 2 * padding) / cell.image.naturalHeight);
      const w = cell.image.naturalWidth * ratio, h = cell.image.naturalHeight * ratio;
      context.drawImage(cell.image, cell.x + (cell.w - w) / 2, cell.y + (cell.h - h) / 2, w, h);
    } else {
      context.font = cell.heading ? `bold ${font}` : font; context.fillStyle = '#111';
      cell.lines.forEach((line, index) => context.fillText(line, cell.x + padding, cell.y + (cell.h - cell.lines.length * lineHeight) / 2 + index * lineHeight));
    }
  }
  // Merge touching collinear edges so shared borders are stroked exactly once.
  const edges = new Map<string, {vertical: boolean; fixed: number; spans: Array<[number, number]>}>();
  function edge(vertical: boolean, fixed: number, start: number, end: number) {
    const key = `${vertical}:${fixed.toFixed(5)}`;
    const line = edges.get(key) ?? {vertical, fixed, spans: []};
    line.spans.push([start, end]); edges.set(key, line);
  }
  for (const cell of cells) {
    edge(false, cell.y, cell.x, cell.x + cell.w); edge(false, cell.y + cell.h, cell.x, cell.x + cell.w);
    edge(true, cell.x, cell.y, cell.y + cell.h); edge(true, cell.x + cell.w, cell.y, cell.y + cell.h);
  }
  context.strokeStyle = '#444'; context.lineWidth = 1; context.beginPath();
  for (const line of edges.values()) {
    const merged: Array<[number, number]> = [];
    for (const span of line.spans.sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && span[0] <= last[1] + .001) last[1] = Math.max(last[1], span[1]);
      else merged.push([...span]);
    }
    for (const [start, end] of merged) {
      context.moveTo(line.vertical ? line.fixed : start, line.vertical ? start : line.fixed);
      context.lineTo(line.vertical ? line.fixed : end, line.vertical ? end : line.fixed);
    }
  }
  context.stroke();
  context.font = font; context.fillStyle = '#333'; footerLines.forEach((line, index) => context.fillText(line, margin, y + 20 + index * lineHeight));
  const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片生成失败，请重试。')), 'image/png'));
  return registrationPngWithPrintDensity(png);
}

function loadHandwrittenSignature(value: unknown): Promise<HTMLImageElement | null> {
  if (value === undefined || value === null || value === '') return Promise.resolve(null);
  const source = validateHandwrittenSignature(value);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => image.naturalWidth && image.naturalHeight ? resolve(image) : reject(new Error('手写签名图片无法读取，请重试。'));
    image.onerror = () => reject(new Error('手写签名图片无法读取，请重试。'));
    image.src = source;
  });
}

/** A4 at 300 dpi: 11,811 pixels/metre. Replace canvas's default print density. */
export async function registrationPngWithPrintDensity(png: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await png.arrayBuffer()), chunks: Uint8Array[] = [bytes.slice(0, 33)];
  const density = new Uint8Array(21), view = new DataView(density.buffer);
  view.setUint32(0, 9); density.set([112, 72, 89, 115], 4);
  view.setUint32(8, 11811); view.setUint32(12, 11811); density[16] = 1;
  let crc = 0xffffffff;
  for (const byte of density.slice(4, 17)) {crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;}
  view.setUint32(17, (crc ^ 0xffffffff) >>> 0); chunks.push(density);
  const source = new DataView(bytes.buffer);
  for (let offset = 33; offset < bytes.length;) {
    const end = offset + 12 + source.getUint32(offset);
    if (String.fromCharCode(...bytes.slice(offset + 4, offset + 8)) !== 'pHYs') chunks.push(bytes.slice(offset, end));
    offset = end;
  }
  return new Blob(chunks as BlobPart[], {type: 'image/png'});
}

export async function downloadRegistrationPng(value: unknown, metadata: RegistrationExportMetadata = {}) {
  const blob = await createRegistrationPng(value, metadata);
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  const name = text(record(value).name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80);
  link.href = url; link.download = `${name}-个人履历表.png`;
  document.body.appendChild(link);
  try {link.click();} finally {link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);}
}
