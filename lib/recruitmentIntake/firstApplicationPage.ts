import { candidateFormStyles } from "../candidateFormStyles";
import { FIRST_APPLICATION_VERSION } from './schema';

export function renderFirstApplicationPage(nonce:string) {
  const safeNonce = nonce.replace(/[^A-Za-z0-9_-]/g, '');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>首次投递</title><style nonce="${safeNonce}">
${candidateFormStyles("short")}
form,label{display:grid;gap:.4rem}form{gap:1rem}button{cursor:pointer}.hint{font-size:.9rem}input:focus-visible,button:focus-visible{outline:2px solid var(--hr-focus);outline-offset:2px}
fieldset{min-width:0;border:1px solid var(--hr-border);border-radius:6px}fieldset label+label{margin-top:.5rem}
</style></head><body><main><header><p id="company"></p><h1>首次投递</h1><p id="job"></p></header>
<p id="status" role="status" tabindex="-1">正在验证邀请…</p><button id="retry" type="button" hidden>重新验证邀请</button>
<form id="application" hidden><label>姓名<input name="name" autocomplete="name" required maxlength="160"></label>
<fieldset><legend>联系方式（至少一项）</legend><label>联系电话<input name="phone" type="tel" autocomplete="tel" maxlength="80"></label>
<label>电子邮箱<input name="email" type="email" autocomplete="email" maxlength="254"></label></fieldset>
<label>简历<input name="resume" type="file" accept=".pdf,.doc,.docx"><span class="hint" id="resumeHint">PDF、DOC 或 DOCX，最大 10 MB。</span></label>
<button type="submit">提交投递</button></form><noscript>请启用 JavaScript 后填写投递资料。</noscript></main>
<script nonce="${safeNonce}">
(() => {
  const version = '${FIRST_APPLICATION_VERSION}';
  let token = location.hash.slice(1), invitation, sending = false;
  history.replaceState(null, '', location.pathname);
  const form=document.getElementById('application'), status=document.getElementById('status'), retry=document.getElementById('retry');
  function message(text, error=false) { status.setAttribute('role',error?'alert':'status');status.textContent=text; }
  async function load() {
    retry.hidden=true;
    if(!token){message('链接不完整，请向招聘联系人重新获取邀请。',true);return;}
    try {
      const response=await fetch('/api/public/recruitment-intake/view',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
      const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'暂时无法验证邀请。');
      invitation=result.data;
      if(invitation.templateVersion!==version){location.replace('/candidate/register#'+encodeURIComponent(token));return;}
      document.getElementById('company').textContent=invitation.companyName;
      document.getElementById('job').textContent='应聘岗位 · '+invitation.positionTitle;
      if(invitation.submitted){message('这份投递已收妥。');return;}
      for(const key of ['name','phone','email']) form.elements[key].value=invitation.prefill?.[key]||'';
      form.elements.resume.required=!invitation.canReuseCandidate;
      if(invitation.canReuseCandidate)document.getElementById('resumeHint').textContent='已关联原档，可直接投递，也可补充一份简历。';
      message('');form.hidden=false;
    } catch(error){message(error.message||'暂时无法验证邀请。',true);retry.hidden=false;}
  }
  retry.addEventListener('click',load);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(sending||!invitation)return;
    const input={templateVersion:version,positionTitle:invitation.positionTitle};
    for(const key of ['name','email','phone'])input[key]=form.elements[key].value;
    try{
      if (!input.phone.trim() && !input.email.trim()) {
        message('请填写联系电话或邮箱。', true);
        form.elements.phone.focus();
        return;
      }
      const file=form.elements.resume.files[0];
      if(file&&file.size>10*1024*1024){message('简历超过 10 MB，请更换文件。',true);form.elements.resume.focus();return;}
      sending=true;form.querySelector('button').disabled=true;
      const body=new FormData();body.set('token',token);body.set('payload',JSON.stringify(input));if(file)body.set('resume',file);
      const response=await fetch('/api/public/recruitment-intake/submit',{method:'POST',credentials:'omit',body});
      const result=await response.json();
      if(!response.ok||!result.ok||!result.data?.submitted){
        message(result.error||'投递未完成，请重试。',true);(form.elements[result.field]||status).focus();return;
      }
      form.reset();form.hidden=true;token='';message('投递已收妥。');status.focus();
    }catch(error){message(error.message||'投递未完成，请重试。',true);(form.elements[error.field]||status).focus();}
    finally{sending=false;form.querySelector('button').disabled=false;}
  });
  void load();
})();
</script></body></html>`;
}
