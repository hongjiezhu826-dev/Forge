import { env } from "cloudflare:workers";
import { NextRequest,NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "../../../../auth/singleUserAuth";
import { AUTH_COOKIE_MAX_AGE,AUTH_COOKIE_NAME,createSingleUserSessionToken,getActiveUserAccount } from "../../../../auth/singleUserAuth";
import { requireTenantScope } from "../../../../auth/accountGroupContext";
import { consumeFeishuState,finishFeishuBinding } from "../../../../../db/feishuBindings";
import { consumeFeishuLoginReturnPath,provisionFeishuAccount,resolveFeishuLoginAccount } from "../../../../../db/feishuLogin";
import { exchangeFeishuIdentity,feishuConfig,FeishuError,type FeishuIdentity } from "../../../../../lib/server/feishuClient";
import { DomainError } from "../../../../../lib/server/httpErrors";
import { logServerEvent } from "../../../../../lib/server/safeLogger";
import { beginGoalSigning,goalSigningCookie,goalSigningSeconds } from "../../../../../db/probation/goalSigningSession";
import { accountSelectCookie,accountSelectCookieOptions,createAccountSelectToken } from "../../../../../db/feishuAccountSelectSession";
export const runtime = "edge";
function loginFail(request:NextRequest,config:ReturnType<typeof feishuConfig>,reason:string,target="/"){
 const retry=new URL("/login?feishu="+reason,config?.origin??request.nextUrl.origin);
 if(target!=="/")retry.searchParams.set("returnTo",target);
 const response=NextResponse.redirect(retry);
 response.headers.set("Cache-Control","no-store");
 response.cookies.set("forge_feishu_login","",{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:0});
 return response;
}
async function loginChoice(
 request: NextRequest,
 config: NonNullable<ReturnType<typeof feishuConfig>>,
 target: string,
 userIds: string[],
 {tenantKey,openId,unionId,userId}: FeishuIdentity,
){
 const response=loginFail(request,config,"choose_account",target);
 response.headers.set("Referrer-Policy","no-referrer");
 const token=await createAccountSelectToken(config.groupId,target,userIds,{appId:config.appId,tenantKey,openId,unionId,userId});
 response.cookies.set(accountSelectCookie,token,accountSelectCookieOptions(new URL(config.origin)));
 return response;
}
/** QR sign-in shares this redirect with account binding so only one console URL is needed. */
async function handleLogin(request:NextRequest,config:NonNullable<ReturnType<typeof feishuConfig>>,code:string,target:string){
 try{
  const identity=await exchangeFeishuIdentity(config,code);
  const signing=await beginGoalSigning(env.DB,config,identity,target);
  if(signing){
   const reply=NextResponse.redirect(new URL(signing.target,config.origin));
   reply.headers.set("Cache-Control","no-store");reply.headers.set("Referrer-Policy","no-referrer");
   reply.cookies.set(goalSigningCookie,signing.token,{httpOnly:true,secure:true,sameSite:"lax",maxAge:goalSigningSeconds,path:signing.path});
   reply.cookies.set("forge_feishu_login","",{httpOnly:true,secure:true,sameSite:"lax",maxAge:0,path:"/"});
   return reply;
  }
  const resolved=await resolveFeishuLoginAccount(env.DB,config,identity);
  if(resolved.status==="choose_account")return await loginChoice(request,config,target,resolved.accounts.map(account=>account.userId),identity);
  if(resolved.status==="duplicate_account"||resolved.status==="account_blocked"||resolved.status==="conflict"){
   logServerEvent("warn",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/callback",outcome:"failed",reasonCode:`feishu_${resolved.status}`});
   return loginFail(request,config,resolved.status,target);
  }
  let username=resolved.status==="matched"?resolved.username:null;
  if(!username){
   username=await provisionFeishuAccount(env.DB,config,identity);
   // Roster preparation may have committed this exact binding during provisioning.
   if(!username){
    const retried=await resolveFeishuLoginAccount(env.DB,config,identity);
    if(retried.status==="choose_account")return await loginChoice(request,config,target,retried.accounts.map(account=>account.userId),identity);
    if(retried.status==="duplicate_account"||retried.status==="account_blocked"||retried.status==="conflict"){
     logServerEvent("warn",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/callback",outcome:"failed",reasonCode:`feishu_${retried.status}`});
     return loginFail(request,config,retried.status,target);
    }
    username=retried.status==="matched"?retried.username:null;
   }
  }
  if(!username)return loginFail(request,config,"provision",target);
  const account=await getActiveUserAccount(username);
  if(!account)return loginFail(request,config,"account_blocked",target);
  const response=NextResponse.redirect(new URL(target,config.origin));
  response.headers.set("Cache-Control","no-store");
  response.headers.set("Referrer-Policy","no-referrer");
  response.cookies.set(AUTH_COOKIE_NAME,await createSingleUserSessionToken(username,account),{httpOnly:true,secure:true,sameSite:"lax",maxAge:AUTH_COOKIE_MAX_AGE,path:"/"});
  response.cookies.set("forge_feishu_login","",{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:0});
  logServerEvent("info",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/callback",outcome:"succeeded",reasonCode:"feishu_qr"});
  return response;
 }catch(error){
  logServerEvent("warn",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/callback",outcome:"failed",reasonCode:error instanceof FeishuError?error.code.toLowerCase():"feishu_unknown"});
  return loginFail(request,config,"failed",target);
 }
}
export async function GET(request:NextRequest){
 const config=feishuConfig();let status="failed";
 try{
  const session=await getAuthenticatedUserFromRequest(request);
  const state=request.nextUrl.searchParams.get("state")??"",code=request.nextUrl.searchParams.get("code")??"";
  const loginCookie=request.cookies.get("forge_feishu_login")?.value??"";
  const target=config && loginCookie ? await consumeFeishuLoginReturnPath(env.DB,state,loginCookie) : null;
  if(config && target!==null){
    if(request.nextUrl.searchParams.has("error"))return loginFail(request,config,"denied",target);
    if(!code)return loginFail(request,config,"failed",target);
    return await handleLogin(request,config,code,target);
  }
  if(!session && (loginCookie||!request.cookies.get("forge_feishu_bind")))return loginFail(request,config,config?"expired":"unconfigured");
  if(config&&session){
   const scope=requireTenantScope(session);
   const receipt=await consumeFeishuState(env.DB,scope,config,state,request.cookies.get("forge_feishu_bind")?.value??"");
   if(code&&!request.nextUrl.searchParams.has("error")){await finishFeishuBinding(env.DB,scope,config,await exchangeFeishuIdentity(config,code),receipt);status="connected";}
  }
 }catch(error){logServerEvent("warn",{event:"feishu.binding.failed",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/callback",outcome:"failed",reasonCode:(error instanceof FeishuError||error instanceof DomainError?error.code:"binding_unknown").toLowerCase()});if(error instanceof DomainError&&error.code==="FEISHU_ALREADY_BOUND")status="already-bound";else if(error instanceof DomainError&&error.code==="FEISHU_TENANT_MISMATCH")status="wrong-company";}
 // No OAuth code, token, state or upstream response enters logs or the return URL.
 const response=NextResponse.redirect(new URL("/profile?feishu="+status,config?.origin??request.nextUrl.origin));
 response.headers.set("Cache-Control","no-store");response.headers.set("Referrer-Policy","no-referrer");
 response.cookies.set("forge_feishu_bind","",{httpOnly:true,secure:true,sameSite:"lax",path:"/api/integrations/feishu",maxAge:0});return response;
}
