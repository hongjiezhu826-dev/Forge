import { STANDALONE_HR_THEME } from "../standaloneHrTheme";
import {validateHandwrittenSignature} from '../recruitmentIntake/schema';
import type {BackgroundCheckPayload,BackgroundPublicView} from './schema';
import {BACKGROUND_SECTION_FIELDS,backgroundAuthorizationParagraphs,escapeBackgroundHtml as esc} from './template';
export function renderBackgroundCheckArchive({view,payload,submittedAt,revokedAt}:{view:BackgroundPublicView;payload:BackgroundCheckPayload;submittedAt:string;revokedAt?:string}):string {
 const authorizationStatus=view.status==='revoked'?'<aside class="authorization-status"><strong>授权状态：已撤销</strong><p>撤销时间：'+esc(revokedAt||'未记录')+'</p><p>本文件保留原签署内容及回签记录，当前授权已撤销。</p></aside>':'<p class="authorization-status">授权状态：已回签</p>';
 const paragraphs=view.authorizationText?view.authorizationText.replaceAll('【身份证号】',payload.identityNumber).split('\n\n'):backgroundAuthorizationParagraphs({...view,identityNumber:payload.identityNumber});
 const detail=(name:string,value:string)=>`<dt>${esc(name)}</dt><dd>${esc(value||'未填写')}</dd>`;
 // 仅当历史存档中包含工作/教育/证明人或补充文本时按原样安全渲染，新精简回签仅展示授权书与身份信息。
 const legacySections=BACKGROUND_SECTION_FIELDS.map(s=>{
  const rows=payload[s.key];
  if(!Array.isArray(rows)||!rows.length)return '';
  return `<section><h2>${s.label}</h2>${rows.map(row=>`<dl>${s.fields.map(([key,label])=>detail(label,(row as Record<string,string>)[key])).join('')}</dl>`).join('')}</section>`;
 }).join('');
 const legacyExtras=[
  payload.qualifications?`<h2>专业资格及证书</h2><p>${esc(payload.qualifications)}</p>`:'',
  payload.referenceNote?`<h2>证明人补充说明</h2><p>${esc(payload.referenceNote)}</p>`:'',
  payload.notes?`<h2>补充说明</h2><p>${esc(payload.notes)}</p>`:'',
 ].join('');
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>背景调查授权归档</title><style>
${STANDALONE_HR_THEME}
body{max-width:900px;margin:32px auto;color:var(--hr-text);background:white;font:14px/1.8 "Microsoft YaHei",sans-serif;padding:24px}h1{font-size:24px}h2{font-size:18px;margin-top:28px}p,dd{white-space:pre-wrap;overflow-wrap:anywhere}dl{display:grid;grid-template-columns:140px 1fr;gap:8px;border-bottom:1px solid var(--hr-border);padding-bottom:12px}dd{margin:0}img{width:450px;max-width:100%;height:auto}section{break-inside:avoid}.authorization-status{border:2px solid var(--hr-text);padding:12px;margin:20px 0;break-inside:avoid}@media print{body{margin:0;padding:0}h2{break-after:avoid}img{break-inside:avoid}@page{size:A4;margin:18mm}}</style></head><body><h1>背景调查授权委托书</h1>${authorizationStatus}${paragraphs.map(p=>`<p>${esc(p)}</p>`).join('')}<p>授权人：${esc(view.candidateName)}</p><img src="${esc(validateHandwrittenSignature(payload.handwrittenSignature))}" alt="授权人手写签名"><p>授权日期：${esc(new Date(submittedAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}))}</p><h2>身份与回签信息</h2><dl>${detail('姓名',view.candidateName)}${detail('应聘岗位',view.positionTitle)}${detail('身份证号',payload.identityNumber)}${detail('招聘联系人',view.contactName)}${detail('授权书版本',payload.authorizationVersion)}${detail('提交时间',submittedAt)}</dl>${legacySections}${legacyExtras}</body></html>`;
}

