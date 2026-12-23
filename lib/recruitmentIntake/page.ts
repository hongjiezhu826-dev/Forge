import { candidateFormStyles } from "../candidateFormStyles";
import {CURRENT_INTAKE_ATTESTATION, CURRENT_INTAKE_FIELDS, CURRENT_INTAKE_SECTIONS, FIRST_APPLICATION_VERSION, INTAKE_TEMPLATE_VERSION, INTAKE_TEMPLATE_SOURCE, intakeClientValidationSource} from "./schema";

const script = (validationSource: string) => String.raw`
(() => {
  'use strict';
  let token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const config = JSON.parse(document.getElementById('configuration').textContent);
  const validator = ${validationSource};
  const form = document.getElementById('registration'), status = document.getElementById('status');
  const review = document.getElementById('review'), summary = document.getElementById('summary');
  let sending = false, confirmedPayload = null, confirmedFile = null, confirmedPhoto = null, photoPreviewUrl = null;
  const sections = new Map();
  form.noValidate = true;
  status.tabIndex = -1;
  function element(tag, text, parent) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (parent) parent.append(node);
    return node;
  }
  function feedback(message, error) {
    status.textContent = message; status.setAttribute('role', error ? 'alert' : 'status');
    status.className = error ? 'error' : '';
  }
  function clearFieldErrors() {
    for (const control of form.querySelectorAll('[aria-invalid="true"]')) {
      control.removeAttribute('aria-invalid'); control.removeAttribute('aria-errormessage');
      if (control.dataset.hintId) control.setAttribute('aria-describedby', control.dataset.hintId);
      else if (control.id === 'handwritten-signature') control.setAttribute('aria-describedby', 'signature-status');
      else control.removeAttribute('aria-describedby');
    }
    for (const error of form.querySelectorAll('.field-error')) error.remove();
  }
  function fieldControl(key) {
    if (config.fields.some(field => field.key === key)) return document.getElementById('person-' + key);
    if (['resume', 'photo', 'consent'].includes(key)) return document.getElementById(key);
    if (key === 'handwrittenSignature') return signatureCanvas;
    const [sectionKey, rowIndex, fieldKey] = String(key || '').split('.');
    const section = config.sections.find(item => item.key === sectionKey), rows = sections.get(sectionKey);
    if (!section || !rows) return null;
    if (rowIndex === undefined) return rows.querySelector('input');
    if (!/^(0|[1-9]\d*)$/.test(rowIndex) || !section.fields.some(field => field.key === fieldKey)) return null;
    const row = rows.children[Number(rowIndex)];
    return row ? Array.from(row.querySelectorAll('input')).find(input => input.name === fieldKey) || null : null;
  }
  function showFieldError(key, message) {
    clearFieldErrors(); review.hidden = true; form.hidden = false;
    confirmedPayload = null; confirmedFile = null; confirmedPhoto = null;
    feedback(message, true);
    const control = fieldControl(key);
    if (!control) {status.focus(); status.scrollIntoView({block: 'center'}); return;}
    const details = control.closest('details'); if (details) details.open = true;
    const label = control.closest('label') || control.parentElement;
    const error = element('span', message, label); error.id = control.id + '-error'; error.className = 'field-error error';
    control.setAttribute('aria-invalid', 'true'); control.setAttribute('aria-errormessage', error.id);
    control.setAttribute('aria-describedby', [control.dataset.hintId || (control.id === 'handwritten-signature' ? 'signature-status' : ''), error.id].filter(Boolean).join(' '));
    control.focus({preventScroll: true}); label.scrollIntoView({block: 'center'});
  }
  form.addEventListener('input', clearFieldErrors);
  form.addEventListener('change', clearFieldErrors);
  const signatureCanvas = document.getElementById('handwritten-signature');
  const signatureContext = signatureCanvas.getContext('2d');
  let signingPointer = null, hasSignature = false;
  function signaturePoint(event) {
    const bounds = signatureCanvas.getBoundingClientRect();
    return [(event.clientX - bounds.left) * 900 / bounds.width, (event.clientY - bounds.top) * 300 / bounds.height];
  }
  signatureCanvas.addEventListener('pointerdown', event => {
    if (!signatureContext || signingPointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault(); signingPointer = event.pointerId; signatureCanvas.setPointerCapture(event.pointerId);
    signatureContext.strokeStyle = getComputedStyle(signatureCanvas).getPropertyValue('--hr-text').trim(); signatureContext.lineWidth = 4; signatureContext.lineCap = 'round'; signatureContext.lineJoin = 'round';
    signatureContext.beginPath(); signatureContext.moveTo(...signaturePoint(event));
  });
  signatureCanvas.addEventListener('pointermove', event => {
    if (event.pointerId !== signingPointer || !signatureContext) return;
    event.preventDefault(); signatureContext.lineTo(...signaturePoint(event)); signatureContext.stroke(); hasSignature = true;
    document.getElementById('signature-status').textContent = '已记录笔迹，可继续书写或清除重签。';
  });
  function endSignature(event) {if (event.pointerId === signingPointer) signingPointer = null;}
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) signatureCanvas.addEventListener(type, endSignature);
  document.getElementById('clear-signature').addEventListener('click', () => {
    signatureContext?.clearRect(0, 0, 900, 300); hasSignature = false; signingPointer = null;
    document.getElementById('signature-status').textContent = '请在签名区用手指或鼠标签写本人姓名。';
    signatureCanvas.focus();
  });
  function field(meta, parent, prefix) {
    const label = element('label', undefined, parent);
    element('span', meta.label + (meta.required ? ' *' : ''), label);
    const decision = ['acceptOvertime', 'acceptTravel', 'acceptAssignment'].includes(meta.key);
    const input = element(decision ? 'select' : meta.type === 'textarea' ? 'textarea' : 'input', undefined, label);
    if (decision) {for (const [value, text] of [['', '请选择'], ['是', '是'], ['否', '否']]) {const option = element('option', text, input); option.value = value;}}
    else if (meta.type !== 'textarea') input.type = meta.type;
    else input.rows = 4;
    input.name = meta.key; input.id = prefix + meta.key;
    input.required = !!meta.required;
    input.maxLength = meta.key === 'personalStatement' ? 3000 : meta.key === 'name' ? 160 : meta.key === 'phone' ? 80 : 300;
    if (meta.key === 'email') input.autocomplete = 'email';
    if (meta.key === 'phone') input.autocomplete = 'tel';
    if (meta.key === 'name') input.autocomplete = 'name';
    let guidance = '';
    if (meta.key === 'startDate' || meta.key === 'endDate') {
      input.placeholder = meta.key === 'endDate' ? '2024-06 或 至今' : '2020-09';
      guidance = '可填2020-09、2020/9、2020.9或2020年9月，也可填写具体日期；' + (meta.key === 'endDate' ? '仍在进行填“至今”；' : '') + '无相关经历时整行填“无”。';
    } else if (meta.key === 'phone') guidance = '请填写7至18位电话号码，可含+、空格、括号或连字符；无需填写备注。';
    else if (meta.key === 'email') guidance = '例如 name@example.com，用于招聘联系。';
    if (guidance) {const hint = element('span', guidance, label); hint.id = input.id + '-hint'; hint.className = 'note'; input.dataset.hintId = hint.id; input.setAttribute('aria-describedby', hint.id);}
    if (meta.key === 'filledAt') {const today = new Date(); input.value = [today.getFullYear(), String(today.getMonth()+1).padStart(2,'0'), String(today.getDate()).padStart(2,'0')].join('-');}
    if (meta.type === 'textarea') label.className = 'wide';
    return input;
  }
  const core = document.getElementById('core'), optional = document.getElementById('optional');
  for (const meta of config.fields) {
    field(meta, ['filledAt', 'name', 'phone', 'email', 'positionTitle'].includes(meta.key) ? core : optional, 'person-');
  }
  for (const section of config.sections) {
    const details = element('details', undefined, document.getElementById('histories'));
    details.open = true;
    element('summary', section.label + '（至少一条）', details);
    element('p', section.key === 'emergencyContacts' ? '请填写可联系到的联络人；可填写一至两人。' : '按实际情况添加条目；无相关经历时保留一条，各项填写“无”。', details).className = 'note';
    const rows = element('div', undefined, details); rows.className = 'rows';
    rows.dataset.section = section.key;
    const add = element('button', '添加' + section.label, details); add.type = 'button';
    let serial = 0;
    add.addEventListener('click', () => {
      if (rows.children.length >= section.maxRows) return;
      const row = element('fieldset', undefined, rows); row.className = 'entry';
      element('legend', section.label, row);
      const grid = element('div', undefined, row); grid.className = 'grid';
      for (const meta of section.fields) field({...meta, required: true}, grid, section.key + (++serial) + '-');
      const remove = element('button', '删除本条' + section.label, row); remove.type = 'button';
      remove.addEventListener('click', () => {if (rows.children.length <= 1) return; row.remove(); add.disabled = false; for (const entry of rows.children) entry.querySelector('button').disabled = rows.children.length === 1; add.focus();});
      for (const entry of rows.children) entry.querySelector('button').disabled = rows.children.length === 1;
      add.disabled = rows.children.length >= section.maxRows;
      grid.querySelector('input').focus();
    });
    sections.set(section.key, rows);
    add.click();
  }
  document.getElementById('attestation').textContent = config.attestation;
  function collect() {
    const payload = {templateVersion: config.templateVersion};
    for (const meta of config.fields) payload[meta.key] = document.getElementById('person-' + meta.key).value.trim();
    payload.consent = document.getElementById('consent').checked;
    payload.handwrittenSignature = hasSignature ? signatureCanvas.toDataURL('image/png') : '';
    for (const section of config.sections) payload[section.key] = Array.from(sections.get(section.key).children).map(row => {
      const value = {};
      for (const meta of section.fields) value[meta.key] = row.querySelector('[name="' + meta.key + '"]').value.trim();
      return value;
    });
    return payload;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (sending) return;
    clearFieldErrors();
    const payload = collect(), file = document.getElementById('resume').files[0], photo = document.getElementById('photo').files[0];
    try {validator.validateCandidateIntake(payload);} catch (error) {
      showFieldError(error.field, error.field === 'handwrittenSignature' && !hasSignature ? '请在手写签名区签写本人姓名。' : error.message); return;
    }
    if (photo && (!photo.size || photo.size > 5 * 1024 * 1024 || !/\.(png|jpe?g)$/i.test(photo.name) || !['image/png', 'image/jpeg'].includes(photo.type))) {showFieldError('photo', '照片请使用不超过 5 MB 的 PNG 或 JPEG 图片。'); return;}
    if (!file || file.size === 0 || file.size > 10 * 1024 * 1024 || !/\.(pdf|doc|docx)$/i.test(file.name)) {showFieldError('resume', '请上传不超过 10 MB 的 PDF、DOC 或 DOCX 简历。'); return;}
    confirmedPayload = payload; confirmedFile = file; confirmedPhoto = photo || null;
    if (photoPreviewUrl) {URL.revokeObjectURL(photoPreviewUrl); photoPreviewUrl = null;}
    summary.replaceChildren();
    const dl = element('dl', undefined, summary);
    for (const meta of config.fields) if (payload[meta.key]) {element('dt', meta.label, dl); element('dd', payload[meta.key], dl);}
    for (const section of config.sections) if (payload[section.key].length) {
      element('h3', section.label, summary);
      for (const row of payload[section.key]) {
        const rowList = element('dl', undefined, summary);
        for (const meta of section.fields) if (row[meta.key]) {element('dt', meta.label, rowList); element('dd', row[meta.key], rowList);}
      }
    }
    element('p', '简历：' + file.name, summary);
    if (photo) {element('p', '照片：' + photo.name, summary); const preview = element('img', undefined, summary); preview.alt = '本人照片预览'; preview.className = 'photo-preview'; photoPreviewUrl = URL.createObjectURL(photo); preview.src = photoPreviewUrl;}
    element('h3', '手写签名', summary);
    const signaturePreview = element('canvas', undefined, summary); signaturePreview.width = 900; signaturePreview.height = 300;
    signaturePreview.className = 'signature-preview'; signaturePreview.setAttribute('aria-label', '本人手写签名预览');
    signaturePreview.getContext('2d').drawImage(signatureCanvas, 0, 0);
    element('p', config.attestation, summary);
    form.hidden = true; review.hidden = false; feedback('请核对以下资料，确认后提交。', false);
    document.getElementById('review-title').focus();
  });
  document.getElementById('edit').addEventListener('click', () => {
    if (sending) return;
    review.hidden = true; form.hidden = false; confirmedPayload = null; confirmedFile = null; confirmedPhoto = null;
    if (photoPreviewUrl) {URL.revokeObjectURL(photoPreviewUrl); photoPreviewUrl = null;}
    feedback('', false); document.getElementById('person-name').focus();
  });
  document.getElementById('confirm').addEventListener('click', async () => {
    if (sending || !confirmedPayload || !confirmedFile) return;
    sending = true;
    for (const button of review.querySelectorAll('button')) button.disabled = true;
    review.setAttribute('aria-busy', 'true'); feedback('正在提交，请勿关闭页面…', false);
    const body = new FormData(); body.append('token', token); body.append('payload', JSON.stringify(confirmedPayload)); body.append('resume', confirmedFile); if (confirmedPhoto) body.append('photo', confirmedPhoto);
    try {
      const response = await fetch('/api/public/recruitment-intake/submit', {method: 'POST', body, credentials: 'omit'});
      const result = await response.json();
      if (response.status === 400 && typeof result.field === 'string') {showFieldError(result.field, result.error || '请核对填写内容后重新提交。'); return;}
      if (response.status === 409) throw new Error('提交未完成，岗位信息或登记状态可能已变化。已填写内容仍保留，请联系招聘人员核对并获取新的登记链接。');
      if (!response.ok || !result.ok || !result.data?.submitted) throw new Error(result.error || '提交未完成，请重试；已填写内容仍保留。');
      form.reset(); signatureContext?.clearRect(0, 0, 900, 300); hasSignature = false; form.replaceChildren(); summary.replaceChildren(); review.hidden = true;
      confirmedPayload = null; confirmedFile = null; token = '';
      document.getElementById('success').hidden = false;
      feedback('资料和简历已收妥。', false); document.getElementById('success-title').focus();
    } catch (error) {feedback(error instanceof Error ? error.message : '暂时无法提交，请重试。', true); status.focus(); status.scrollIntoView({block: 'center'});}
    finally {sending = false; review.removeAttribute('aria-busy'); for (const button of review.querySelectorAll('button')) button.disabled = false;}
  });
  async function load() {
    if (!token) {feedback('登记链接不完整，请向招聘联系人重新获取邀请链接。', true); return;}
    feedback('正在验证登记邀请…', false);
    try {
      const response = await fetch('/api/public/recruitment-intake/view', {method: 'POST', credentials: 'omit', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token})});
      const result = await response.json();
      if (!response.ok || !result.ok || !result.data) throw new Error(result.error || '登记链接已失效，请联系招聘人员。');
      if (result.data.templateVersion === '${FIRST_APPLICATION_VERSION}') { location.replace('/candidate/apply#' + encodeURIComponent(token)); return; }
      if (result.data.submitted) { feedback('登记资料已提交。', false); return; }
      document.getElementById('company').textContent = result.data.companyName;
      for (const key of ['name', 'phone', 'email']) {
        if (typeof result.data.prefill?.[key] === 'string') document.getElementById('person-' + key).value = result.data.prefill[key];
      }
      const positionField = document.getElementById('person-positionTitle');
      positionField.value = result.data.positionTitle || '';
      positionField.readOnly = result.data.positionBound === true;
      document.getElementById('expiry').textContent = '请在 ' + new Date(result.data.expiresAt).toLocaleString('zh-CN') + ' 前提交。';
      form.hidden = false; feedback('', false);
    } catch (error) {feedback(error instanceof Error ? error.message : '无法验证登记邀请，请稍后重试。', true); document.getElementById('retry').hidden = false;}
  }
  document.getElementById('retry').addEventListener('click', () => {document.getElementById('retry').hidden = true; void load();});
  void load();
})();`;

export function renderIntakePage(nonce: string): string {
  const safeNonce = nonce.replace(/[^A-Za-z0-9_-]/g, "");
  const configuration = JSON.stringify({fields: CURRENT_INTAKE_FIELDS, sections: CURRENT_INTAKE_SECTIONS, attestation: CURRENT_INTAKE_ATTESTATION, templateVersion: INTAKE_TEMPLATE_VERSION}).replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><title>候选人登记</title><style nonce="${safeNonce}">
${candidateFormStyles("document")}
.eyebrow{font-size:13px;letter-spacing:1px}section,details{border-top:1px solid var(--hr-border);padding:20px 0}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}label{display:grid;gap:6px;min-width:0}.wide{grid-column:1/-1}input[type=file]{padding:9px;font-size:14px}textarea{resize:vertical}button{width:auto;cursor:pointer}button:disabled{opacity:.6;cursor:wait}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:20px}input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--hr-focus);outline-offset:3px}summary{font-weight:bold;cursor:pointer;min-height:44px}.entry{margin:16px 0;padding:16px;border:1px solid var(--hr-border);min-width:0}.entry button{margin-top:12px}.check{display:flex;align-items:flex-start;margin-top:20px;gap:12px}.check input{width:22px;height:22px;min-height:22px;flex:none;margin-top:3px}.note{font-size:14px}.error{color:var(--hr-danger)}#status:empty{display:none}#status{padding:12px 0}dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:8px;border-bottom:1px solid var(--hr-border);padding-bottom:16px}dd{margin:0;white-space:pre-wrap}dd,dt,p{overflow-wrap:anywhere}@media(max-width:560px){.grid{grid-template-columns:1fr}.actions button{flex:1}dl{grid-template-columns:1fr}dt{font-size:13px;color:var(--hr-text-secondary)}dd{margin-bottom:8px}}
.photo-preview{display:block;max-width:160px;max-height:210px;object-fit:contain;margin:12px 0}.signature-pad{margin-top:20px}.signature-pad canvas,.signature-preview{display:block;width:100%;height:auto;aspect-ratio:3;border:1px solid var(--hr-control-border);background:var(--hr-surface)}.signature-pad canvas{touch-action:none;cursor:crosshair}.signature-pad button{margin-top:12px}.signature-pad canvas:focus-visible{outline:3px solid var(--hr-focus);outline-offset:3px}
button{display:inline-flex;align-items:center;justify-content:center;gap:8px}.actions button{min-width:160px;flex:1 1 160px}.actions{max-width:560px}button svg{flex:none}input,select,textarea,button,option,optgroup,pre,code,kbd,samp{font-family:inherit}
</style></head><body><main><header><div class="eyebrow" id="company">招聘登记</div><h1>候选人登记</h1><p class="note">* 为必填；不适用的文本项目请填“无”。</p><p class="note">模板编号：${INTAKE_TEMPLATE_SOURCE}</p><p id="expiry" class="note"></p></header><div id="status" role="status" aria-live="polite"></div><button id="retry" type="button" hidden><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12a9 9 0 1 0 3-6M3 3v6h6"/></svg>重新验证邀请</button><noscript>请启用浏览器 JavaScript 后填写登记资料。</noscript>
<form id="registration" hidden><section><h2>基本信息</h2><div id="core" class="grid"></div></section><details open><summary>个人履历信息（必填）</summary><div id="optional" class="grid"></div></details><div id="histories"></div><section><h2>简历、照片与真实性声明</h2><label><span>本人照片（选填）</span><input id="photo" name="photo" type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg"><span class="note">PNG 或 JPEG，大小不超过 5 MB。</span></label><label><span>上传简历 *</span><input id="resume" name="resume" type="file" accept=".pdf,.doc,.docx" required><span class="note">PDF、DOC 或 DOCX，不超过 10 MB。</span></label><div class="signature-pad"><p id="signature-label">手写签名 *</p><p id="signature-status" class="note" aria-live="polite">请在签名区用手指或鼠标签写本人姓名。</p><canvas id="handwritten-signature" width="900" height="300" tabindex="0" aria-labelledby="signature-label" aria-describedby="signature-status">请使用支持手写签名的浏览器。</canvas><button id="clear-signature" type="button"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12a9 9 0 1 0 3-6M3 3v6h6"/></svg>清除重签</button></div><label class="check"><input id="consent" type="checkbox" required><span id="attestation"></span></label><div class="actions"><button class="primary" type="submit"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 6 9 17l-5-5"/></svg>核对登记资料</button></div></section></form>
<section id="review" hidden><h2 id="review-title" tabindex="-1">提交前核对</h2><div id="summary"></div><div class="actions"><button id="edit" type="button"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m12 5-7 7 7 7M5 12h14"/></svg>返回修改</button><button id="confirm" class="primary" type="button"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 6 9 17l-5-5"/></svg>确认并提交</button></div></section><section id="success" hidden><h2 id="success-title" tabindex="-1">登记已完成</h2><p>资料和简历已提交给招聘人员。</p></section></main><script id="configuration" type="application/json" nonce="${safeNonce}">${configuration}</script><script nonce="${safeNonce}">${script(intakeClientValidationSource())}</script></body></html>`;
}
