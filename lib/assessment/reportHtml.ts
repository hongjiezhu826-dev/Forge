import type {AssessmentReport} from './contracts';
import {POTENTIAL_DIMENSIONS,dimensionParagraph,overallScore,scoreFormulaFor,SCORE_GUIDE,type AssessmentProfile} from './profile';
import {chapterLeadIds,reportBlocks,reportContents,splitLead,type ReportBlock} from './reportPresentation';
import {gridPolygon,rings,scoreFigure,starWidths,SCORE_VISUAL_CSS} from './scoreFigure';
import {REPORT_HTML_STYLES} from './reportHtmlStyles';
import {reportVisualInserts,type ReadingVisual} from './reportReadingVisuals';
import {escapeHtml as escape} from "./escapeHtml";

const paragraph=(text:string)=>text?`<p>${escape(text)}</p>`:'';
const field=(label:string,value:string)=>`<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`;
const dimensionLabel=(id:string)=>POTENTIAL_DIMENSIONS.find(d=>d.id===id)?.label??id;
const emptyDirections='先通过一次实际任务，看看哪些工作更适合你。';

function readingVisual(visual:ReadingVisual){
 return `<figure class="reading-visual" data-reading-visual="${visual.kind}" aria-label="${escape(visual.title)}"><figcaption>${escape(visual.title)}</figcaption>${visual.rows.map((row,index)=>`<div class="visual-row">${visual.kind!=='conditions'?`<div class="visual-row-title"><span>${String(index+1).padStart(2,'0')}</span><b>${escape(row.title)}</b></div>`:''}<div class="visual-cells">${row.cells.map((cell,i)=>`<div class="visual-cell"><div class="visual-label">${visual.kind==='practice'?`<span class="visual-step" aria-hidden="true">${i+1}</span>`:''}<b>${escape(cell.label)}</b>${visual.kind!=='conditions'&&i<row.cells.length-1?'<span class="visual-arrow" aria-hidden="true">→</span>':''}</div>${cell.items?`<ul>${cell.items.map(item=>`<li>${escape(item)}</li>`).join('')}</ul>`:paragraph(cell.text??'')}</div>`).join('')}</div></div>`).join('')}</figure>`;
}

function scoreGraphic(profile:AssessmentProfile){
 const {rows,radar}=scoreFigure(profile);
 const grid=radar?`<div class="viz-radar" role="img" aria-label="八维得分雷达图，中心为零，最外圈为五分。各项数值见评分列表。">
   ${[...rings].reverse().map(w=>`<i class="viz-ring" style="width:${w};clip-path:${gridPolygon}"></i>`).join('')}
   ${radar.axes.map(a=>`<i class="viz-spoke" style="transform:rotate(${a.axis})"></i>`).join('')}
   <i class="viz-shape" style="clip-path:${radar.shape}"></i>
   ${radar.axes.map(a=>`<i class="viz-edge" style="left:${a.x};top:${a.y};width:${a.width};transform:rotate(${a.angle})"></i>`).join('')}
   ${radar.axes.map(a=>`<i class="viz-mark" style="left:${a.x};top:${a.y}"></i>`).join('')}
   ${radar.axes.map((a,i)=>`<span class="viz-axis" data-side="${i===2?'right':i===6?'left':''}" style="left:${a.labelX};top:${a.labelY}">${escape(a.short)}</span>`).join('')}
 </div>`:'';
 const stars=(score:number)=>`<span class="viz-stars" aria-hidden="true">${starWidths(score).map(w=>`<i class="viz-star"><i style="width:${w}"></i></i>`).join('')}</span>`;
 const list=rows.map(row=>`<li class="score-row"${row.score===null?' data-missing':''}><span>${escape(row.label)}</span>${row.score===null?'':stars(row.score)}<strong aria-label="${escape(row.display)}">${row.score??'未评分'}</strong></li>`).join('');
 return `<div class="potential-viz"><div class="viz-layout"${radar?'':' data-partial'}>${grid}<ol class="viz-scores" aria-label="八个维度的评分">${list}</ol></div></div>`;
}
function overview(profile:AssessmentProfile){
 const summary=splitLead(profile.summary),next=splitLead(profile.nextStep);
 const overall=overallScore(profile);
 const result=overall===null?paragraph('历史维度分数不全，无法计算综合分。'):`<h2 class="overall-score">综合分 ${overall} / 5</h2>${paragraph(scoreFormulaFor(profile))}`;
 return `<section id="overview" class="overview" aria-label="报告重点">
 <div class="overview-summary">${result}
   <h2>综合判断</h2><p class="conclusion">${escape(summary.lead)}</p>${paragraph(summary.rest)}
   <h3>优先探索的工作方向</h3>${profile.workDirections.length?`<ol class="directions-short">${profile.workDirections.map(d=>`<li>${escape(d.name)}</li>`).join('')}</ol>`:paragraph(emptyDirections)}
   <p class="score-guide">${escape(SCORE_GUIDE)}</p>
 </div>
 <figure class="chart"><figcaption>八维潜力图</figcaption>${scoreGraphic(profile)}</figure>
 <section class="action"><h2>下一步，先做这件事</h2><p>${escape(next.lead)}</p>${paragraph(next.rest)}</section></section>`;
}
function brief(profile:AssessmentProfile){
 const calibration=profile.calibration;
 return `${calibration?`<section><h2>表现、兴趣与潜力</h2><dl class="field-grid conditions">${field('已表现出的做法',calibration.demonstrated)}${field('兴趣与偏好',calibration.preferences)}${field('待实践检验的潜力',calibration.hypotheses)}</dl></section>`:''}
 <section id="dimensions" tabindex="-1"><h2>八个维度，看见你的潜力组合</h2><div class="dimension-grid">${profile.dimensions.map(d=>
   `<section class="dimension"><header><h3>${escape(dimensionLabel(d.id))}</h3><strong>${d.score===null?'未评分':`${escape(String(d.score))} / 5`}</strong></header>${paragraph(dimensionParagraph(d))}</section>`
 ).join('')}</div></section>
 ${profile.workDirections.length?`<section id="directions" tabindex="-1"><h2>适合探索的工作方向</h2>${profile.workDirections.map((d,i)=>
   `<section class="direction"><h3>${i+1}. ${escape(d.name)}</h3>
   ${paragraph('岗位举例：'+d.roles.join('、'))}${paragraph(d.fit)}${paragraph('能力组合：'+d.dimensionIds.map(dimensionLabel).join(' · '))}
   ${d.tradeoff?paragraph('方向取舍：'+d.tradeoff):''}
   <dl class="field-grid"><div><dt>适合承担的工作</dt><dd><ul>${d.tasks.map(task=>`<li>${escape(task)}</li>`).join('')}</ul></dd></div>${field('发挥条件',d.environment)}${field('需要补足',d.gap)}${field('四周验证任务',d.experiment)}${field('观察这些信号',d.successSignal)}${d.stopSignal?field('调整方向的信号',d.stopSignal):''}</dl></section>`
 ).join('')}</section>`:''}
 <section id="conditions" tabindex="-1"><h2>让潜力发挥的条件</h2><dl class="work-conditions">${field('能量来源',profile.conditions.energizers)}${field('容易消耗',profile.conditions.drainers)}${field('合作方式',profile.conditions.collaboration)}</dl></section>`;
}
function directory(blocks:ReportBlock[]){
 const entries=reportContents(blocks);
 if(!entries.length)return '';
 const link=(entry:{heading:Extract<ReportBlock,{kind:'heading'}>;number:string})=>`<a href="#full-${entry.heading.id}"><span class="contents-number">${entry.number}</span> <span>${escape(entry.heading.text)}</span></a>`;
 return `<nav class="directory" aria-label="全文目录"><h2>全文目录</h2><ol>${entries.map(e=>`<li>${link(e)}${e.children.length?`<ol>${e.children.map(c=>`<li>${link(c)}</li>`).join('')}</ol>`:''}</li>`).join('')}</ol></nav>`;
}

/** Native links work offline. Saved report text is escaped before rendering. */
export function assessmentReportHtml(report:AssessmentReport,generatedAt:string,identity?:{name:string;username:string;userId:string;assessmentId:string;instrumentVersion:string;model:string}){
 const blocks=reportBlocks(report.narrative),leads=chapterLeadIds(blocks);
 const visuals=new Map(reportVisualInserts(blocks,report.profile).map(entry=>[entry.afterId,entry.visual]));
 const inline=(parts:Array<{text:string;strong:boolean}>)=>parts.map(part=>part.strong?`<strong>${escape(part.text)}</strong>`:escape(part.text)).join('');
 const body=blocks.map(block=>{
  if(block.kind==='heading'){const tag=block.level===2?'h3':'h4';return `<${tag} id="full-${block.id}" tabindex="-1">${escape(block.text)}</${tag}>`;}
  const text=inline(block.inlines);
  const content=block.kind==='table'?`<div class="reading-table"><table><thead><tr>${block.headers.map(cell=>`<th scope="col">${inline(cell)}</th>`).join('')}</tr></thead><tbody>${block.rows.map(row=>`<tr>${row.map(cell=>`<td>${inline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:block.kind==='takeaway'?`<aside class="takeaway" aria-label="本节重点">${text}</aside>`:block.kind==='list'?`<ul><li>${text}</li></ul>`:`<p${leads.has(block.id)?' class="chapter-lead"':''}>${text}</p>`;
  return content+(visuals.has(block.id)?readingVisual(visuals.get(block.id)!):'');
 }).join('\n');
 const date=new Date(generatedAt),time=Number.isNaN(date.valueOf())?'未记录':date.toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
 return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>个人测评报告</title><style>${REPORT_HTML_STYLES}
${SCORE_VISUAL_CSS}</style></head>
<body><main id="report-top" tabindex="-1"><header class="report-header"><h1>个人测评报告</h1><p>生成时间：${escape(time)} · 正文 ${escape(report.characterCount.toLocaleString('zh-CN'))} 字</p>${identity?paragraph(`测评人：${identity.name}（${identity.username}）`):''}</header><nav class="navigation" aria-label="报告目录"><a href="#report-top">回到顶部</a>${report.profile?`<a href="#dimensions">八维分析</a>${report.profile.workDirections.length?'<a href="#directions">工作方向</a>':''}<a href="#conditions">工作条件</a>`:''}<a href="#full">全文</a></nav>${report.profile?overview(report.profile)+brief(report.profile):'<p>这份历史报告没有维度评分，以下保留完整分析。</p>'}<section id="full" tabindex="-1">${directory(blocks)}<article class="prose">${body}</article></section><footer>本文件包含完整测评报告。企业 Owner 可导出本企业已完成的测评结果，请妥善保存和分享。</footer></main></body></html>`;
}
