import {STANDALONE_HR_THEME} from "../standaloneHrTheme";
import {WEB_FONT_FAMILY} from "../uiTypography";
import {assessmentAnswerRows} from "./answerRows";
import type {AssessmentResultExport, AssessmentResultSummary} from "./resultExport";
import {escapeHtml} from "./escapeHtml";

type AnswerSource = AssessmentResultSummary & Pick<AssessmentResultExport, "answers">;

const styles = `
${STANDALONE_HR_THEME}
*{box-sizing:border-box}
body{margin:0;background:var(--hr-bg);color:var(--hr-text);font:16px/1.75 ${WEB_FONT_FAMILY};overflow-wrap:anywhere}
main{max-width:880px;margin:24px auto;padding:clamp(20px,5vw,54px);border:1px solid var(--hr-border);border-radius:16px;background:var(--hr-surface)}
header{padding-bottom:24px}
h1{margin:0 0 12px;font-size:26px;line-height:1.4}
.meta{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px;color:var(--hr-text-secondary);font-variant-numeric:tabular-nums}
article,section{border-top:1px solid var(--hr-border);padding:22px 0}
h2{font-size:20px;line-height:1.55;margin:6px 0 12px}
p{margin:8px 0 0;white-space:pre-wrap}
.instruction{font-size:14px;color:var(--hr-text-secondary);margin-bottom:12px}
ul{list-style:none;margin:0;padding:0}
li{display:flex;align-items:baseline;gap:12px;padding:8px 12px;color:var(--hr-text-secondary);border:1px solid transparent;border-radius:8px}
li strong{flex:none;font-size:14px}
li[data-chosen]{background:var(--hr-selected-bg);color:var(--hr-text);border-color:var(--hr-control-border);font-weight:600}
@media(max-width:640px){main{margin:0;border:0;border-radius:0}li{padding-inline:8px}}
@media print{body{background:var(--hr-surface)}main{max-width:none;margin:0;padding:0;border:none}h2,.meta,.instruction{break-after:avoid}li,article{break-inside:avoid}p{orphans:3;widows:3}}
`;

// The on-screen answer sheet and the download use the same historical wording and option order.
export function assessmentAnswerHtml({answers, id, displayName, username, completedAt}: AnswerSource) {
  if (!answers) throw new Error("这份历史答卷无法读取，不能导出答卷。");
  const time = new Date(completedAt).toLocaleString("sv-SE", {timeZone:"Asia/Shanghai", hour12:false});
  const rows = assessmentAnswerRows(answers, id).filter(row => row.kind !== "背景");
  const questions = rows.map((row, index) => {
    const options = row.options?.map(option => {
      const chosen = row.selected === option.value;
      return `<li${chosen ? " data-chosen" : ""}>${chosen ? "<strong>✓ 已选</strong>" : ""}<span>${escapeHtml(option.label)}</span></li>`;
    }).join("");
    const response = row.options
      ? `<ul>${options}</ul>${row.selected === undefined ? "<p>未填写</p>" : ""}`
      : `<p>${escapeHtml(row.answer || "未填写")}</p>`;
    return `<article><div class="meta">${String(index + 1).padStart(2,"0")} · ${row.kind}</div>
<h2>${escapeHtml(row.text)}</h2>${row.instruction ? `<p class="instruction">${escapeHtml(row.instruction)}</p>` : ""}
${response}</article>`;
  }).join("\n");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(displayName)} · 个人测评答卷</title><style>${styles}</style></head>
<body><main><header><h1>个人测评答卷</h1>
<div class="meta"><span>${escapeHtml(displayName)} · @${escapeHtml(username)}</span><span>完成时间　${time}（北京时间）</span></div></header>
${answers.context ? `<section><h2>作答背景</h2><p>${escapeHtml(answers.context)}</p></section>` : ""}
${questions}</main></body></html>`;
}
