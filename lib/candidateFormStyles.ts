import { STANDALONE_HR_THEME } from "./standaloneHrTheme";
import { WEB_FONT_FAMILY } from "./uiTypography";

/** Embedded in each candidate document's nonce-bearing style element. */
export function candidateFormStyles(width: "short" | "document") {
  return `${STANDALONE_HR_THEME}
*{box-sizing:border-box}
body{margin:0;background:var(--hr-bg);color:var(--hr-text);font:15px/1.65 ${WEB_FONT_FAMILY}}
main{width:min(calc(100% - 32px),${width==="short" ? "640px" : "840px"});margin:clamp(16px,5vh,52px) auto;
  padding:clamp(20px,4vw,42px);border:1px solid var(--hr-border);border-radius:var(--radius-surface,12px);
  background:var(--hr-surface);box-shadow:var(--shadow-card,0 3px 14px rgba(45,40,36,.045))}
header{margin-bottom:24px;padding-bottom:18px;border-bottom:1px solid var(--hr-border)}
h1,h2,h3{color:var(--hr-text);font-weight:600;line-height:1.45;overflow-wrap:anywhere}
h1{margin:4px 0 8px;font-size:clamp(22px,3vw,26px)}h2{margin:0 0 12px;font-size:18px}h3{font-size:16px}
p{margin:8px 0;overflow-wrap:anywhere}#company,.note,.hint,.muted{color:var(--hr-text-secondary);font-size:14px}
input,select,textarea,button{min-width:0;max-width:100%;min-height:44px;padding:9px 12px;border:1px solid var(--hr-control-border);
  border-radius:var(--radius-control,7px);font:inherit;color:var(--hr-text);background:var(--hr-surface)}
input,select,textarea{width:100%;scroll-margin-block:20px}
textarea{resize:vertical}button{cursor:pointer;text-wrap:balance;overflow-wrap:anywhere}
button:disabled{cursor:not-allowed;opacity:.58}
a:focus-visible{outline:2px solid var(--hr-focus);outline-offset:3px}
label,legend,dd,li,small,code{min-width:0;overflow-wrap:anywhere}
input:is([type=checkbox],[type=radio]){width:18px;height:18px;min-height:18px;flex:none;accent-color:var(--hr-brand)}
input[type=file]{font-size:14px;line-height:1.5}
@media(prefers-reduced-motion:no-preference){button{transition:background-color 150ms ease,border-color 150ms ease,box-shadow 150ms ease}}
@media(max-width:560px){input:not([type=file]),select,textarea{font-size:16px}}
@media print{body{background:var(--hr-surface)}main{width:100%;padding:0;box-shadow:none;border:none;margin:0}
h1,h2,h3{break-after:avoid}figure,tr{break-inside:avoid}}
button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--hr-focus);outline-offset:3px}
button.primary,button[type=submit]{color:var(--hr-on-brand);background:var(--hr-brand);border-color:var(--hr-brand);font-weight:600}
button.primary:hover:not(:disabled),button[type=submit]:hover:not(:disabled){background:var(--hr-brand-hover);border-color:var(--hr-brand-hover)}
input::file-selector-button{margin-right:10px;padding:5px 10px;border:1px solid var(--hr-border);border-radius:var(--radius-control,7px);background:var(--hr-bg);font:inherit;color:var(--hr-text)}
fieldset{min-width:0;border-radius:var(--radius-control,7px)}legend{font-weight:550}
[hidden]{display:none!important}
@media(max-width:560px){main{width:calc(100% - 24px);margin:12px auto 24px;padding:20px 16px}header{margin-bottom:18px;padding-bottom:14px}}
`;
}
