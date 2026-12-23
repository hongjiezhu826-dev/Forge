import { env } from "cloudflare:workers";
import { candidateFormStyles } from "../../../../lib/candidateFormStyles";
import { NextRequest } from "next/server";
import { authorizeGoalSigning, goalSigningCookie } from "../../../../db/probation/goalSigningSession";
import { getCase,mutateCase } from "../../../../db/probation/store";
import { downloadProbationFile, withFileNames } from "../../../../db/probationFiles";
import { DomainError } from "../../../../lib/server/httpErrors";
import { getRuntimeEnv } from "../../../runtimeEnv";
import type { GoalItem } from "../../../../lib/probation/types";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store","Content-Type":"text/html; charset=utf-8","Referrer-Policy":"same-origin",
  "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const escape=(s:unknown)=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
function html(title:string,body:string,status=200){ return new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>
<style>${candidateFormStyles("document")}
section,form{border-top:1px solid var(--hr-border);padding-block:16px}
section h2{font-size:18px}p{white-space:pre-wrap;overflow-wrap:anywhere}
small{color:var(--hr-text-secondary)}a{color:var(--hr-brand);overflow-wrap:anywhere}
label,form{display:grid;gap:12px}textarea{min-height:7em;resize:vertical}
summary{padding:12px 0;min-height:44px;cursor:pointer;font-weight:600}
button{justify-self:start}button.primary{padding-inline:24px}
@media(max-width:560px){form button{width:100%}}
@media print{details,form{display:none}section{break-inside:avoid}}
</style></head>
<body><main><small>FORGE · 试用期管理</small><h1>${escape(title)}</h1>${body}</main></body></html>`,{status,headers}); }
type Context={params:Promise<{caseId:string}>};
const maxFormBytes=64*1024;
async function handle(req:NextRequest,context:Context) {
  const {caseId}=await context.params,version=Number(req.nextUrl.searchParams.get("version"));
  try {
    let authorization;
    try {
      authorization=await authorizeGoalSigning(env.DB,req.cookies.get(goalSigningCookie)?.value??"",caseId,version);
    } catch (error) {
      if (req.method==="GET" && req.nextUrl.searchParams.get("entry")==="card" && Number.isSafeInteger(version) && version>0
        && error instanceof DomainError && error.status===403) {
        const path="/probation/"+encodeURIComponent(caseId)+"?tab=goals&version="+version;
        return new Response(null,{status:307,headers:{Location:"/api/auth/feishu?entry=probation-goal&returnTo="+encodeURIComponent(path),"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
      }
      throw error;
    }
    const {scope,ticket,guard}=authorization;
    const view=await withFileNames(env.DB,scope,await getCase(env.DB,scope,caseId));
    const record=view.record, goal=record.versions.find(v=>v.number===version && v.offeredTo?.id===scope.actorUserId);
    if(!goal || !view.rights.employee) return html("无法查看这版目标","<p>请由收到卡片的员工本人重新打开。</p>",403);
    const pending=goal.status==="offered" && record.pendingVersion===version;
    if(req.method==="POST"){
      const origin=req.headers.get("origin"), expected=getRuntimeEnv("FORGE_PUBLIC_ORIGIN");
      if((origin && expected && origin!==expected && origin!==req.nextUrl.origin) || !req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") ||
        Number(req.headers.get("content-length"))>maxFormBytes) return html("提交未完成","<p>请从飞书卡片重新打开。</p>",403);
      const reader=req.body?.getReader(); let body="",size=0; const decoder=new TextDecoder();
      if(!reader)return html("提交未完成","",400);
      for(;;){const raw=await reader.read();if(raw.done)break;size+=raw.value.byteLength;if(size>maxFormBytes){await reader.cancel();return html("意见过长","",413);}body+=decoder.decode(raw.value,{stream:true});}
      const data=new URLSearchParams(body+decoder.decode());
      if(data.get("nonce")!==ticket.nonce) return html("提交未完成","<p>请从飞书卡片重新打开。</p>",403);
      const action=data.get("action");
      if(action!=="confirm" && action!=="return")return html("提交未完成","",400);
      if(pending) await mutateCase(env.DB,scope,caseId,{action,version,input:action==="return"?{note:data.get("note")}:{}},
        "goal-sso-"+ticket.nonce+"-"+action,record.revision,guard);
      return new Response(null,{status:303,headers:{Location:req.nextUrl.pathname+"?version="+version,"Cache-Control":"no-store"}});
    }
    const carried=(item:GoalItem)=>item.carryIds.flatMap(id=>{
      const entry=record.checkins.find(check=>check.id===id && check.status==="accepted");
      return entry?[entry]:[];
    });
    const fileLinks=(ids:string[])=>ids.map(id=>`<p><a href="?version=${version}&amp;file=${encodeURIComponent(id)}">${escape(view.files?.[id]||"目标附件")}</a></p>`).join("");
    const file=req.nextUrl.searchParams.get("file");
    if(file){if(!goal.items.some(item=>item.fileIds.includes(file) || carried(item).some(entry=>entry.fileIds.includes(file))))return html("没有该附件","",404);
      return downloadProbationFile(env.DB,env.FILES,scope,caseId,file);}
    const controls=pending?`<form method="post"><input type="hidden" name="nonce" value="${escape(ticket.nonce)}"><button class="primary" name="action" value="confirm">确认此版本</button></form>
      <details><summary>提出修改</summary><form method="post"><input type="hidden" name="nonce" value="${escape(ticket.nonce)}"><label>修改原因<textarea name="note" required maxlength="4000"></textarea></label><button name="action" value="return">提交修改意见</button></form></details>`:"";
    return html(pending?"确认 V"+version+" 试用期目标":goal.employee?"V"+version+" 目标已确认":goal.status==="returned"?"V"+version+" 目标已退回":"此版本已结束",
      `<p>${escape(record.employeeName)} · 主管 ${escape(goal.manager?.name)}</p>`
      +(goal.reason?"<p>本次调整　"+escape(goal.reason)+"</p>":"")+goal.items.map(item=>`<section><h2>${escape(item.title)}</h2><p>验收标准　${escape(item.standard)}</p>
      ${item.kind==="deliverable"?"<p>定性交付</p>":"<p>"+(item.kind==="quantity"?"累计 ":item.direction==="lte"?"不高于 ":"不低于 ")+escape(item.target)+" "+escape(item.unit)+"</p>"}
      <p>截止日期　${escape(item.dueOn)}</p>${item.period?"<p>统计周期　"+escape(item.period)+"</p>":""}${item.source?"<p>数据来源　"+escape(item.source)+"</p>":""}
      ${item.roleStandard?"<p>岗位标准 "+escape(item.roleStandard.version)+"　"+escape(item.roleStandard.requirement)+"</p>":""}
      ${fileLinks(item.fileIds)}${carried(item).map(entry=>"<p>沿用 V"+escape(entry.version)+" 验收 · "+escape(entry.note)
        +(entry.acceptedAmount===null?"":"　"+escape(entry.acceptedAmount)+" "+escape(item.unit))+"</p>"+fileLinks(entry.fileIds)).join("")}</section>`).join("")
      +(goal.employee?"<p>员工签署　"+escape(goal.employee.name)+" · "+escape(goal.employee.at)+"</p>":"")
      +(goal.feedback?"<p>修改意见　"+escape(goal.feedback)+"</p>":"")+controls);
  }catch(error){const status=error instanceof DomainError?error.status:500;return html(status===403?"请从飞书目标卡片重新进入":"目标办理未完成",
    "<p>"+escape(error instanceof DomainError?error.publicMessage:"请稍后重新打开本版目标。")+"</p>",status);}
}
export const GET=handle;
export const POST=handle;
