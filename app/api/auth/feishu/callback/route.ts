import { env } from "cloudflare:workers";
import { NextRequest,NextResponse } from "next/server";
import { AUTH_COOKIE_MAX_AGE,AUTH_COOKIE_NAME,createSingleUserSessionToken,getActiveUserAccount } from "../../../../auth/singleUserAuth";
import { consumeFeishuLoginReturnPath,resolveFeishuLoginAccount } from "../../../../../db/feishuLogin";
import { exchangeFeishuIdentity,feishuConfig,FeishuError } from "../../../../../lib/server/feishuClient";
import { logServerEvent } from "../../../../../lib/server/safeLogger";
export const runtime="edge";
function fail(request:NextRequest,reason:string,target="/"){
 const retry=new URL("/login?feishu="+reason,request.nextUrl.origin);
 if(target!=="/")retry.searchParams.set("returnTo",target);
 const response=NextResponse.redirect(retry);
 response.headers.set("Cache-Control","no-store");
 response.cookies.set("forge_feishu_login","",{httpOnly:true,secure:true,sameSite:"lax",path:"/api/auth/feishu",maxAge:0});
 response.headers.append("Set-Cookie","forge_feishu_login=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
 return response;
}
/** Completes the Feishu QR sign-in: one-time state, tenant check, binding lookup, session issue. */
export async function GET(request:NextRequest){
 const config=feishuConfig();
 if(!config)return fail(request,"unconfigured");
 const state=request.nextUrl.searchParams.get("state")??"",code=request.nextUrl.searchParams.get("code")??"";
 const target=await consumeFeishuLoginReturnPath(env.DB,state,request.cookies.get("forge_feishu_login")?.value??"");
 if(target===null)return fail(request,"expired");
 if(request.nextUrl.searchParams.has("error"))return fail(request,"denied",target);
 try{
  const identity=await exchangeFeishuIdentity(config,code);
  const resolved=await resolveFeishuLoginAccount(env.DB,config,identity);
  if(resolved.status!=="matched"){
   const reason=resolved.status==="unmatched"?"unbound":resolved.status;
   logServerEvent("warn",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/auth/feishu/callback",outcome:"failed",reasonCode:`feishu_${reason}`});
   return fail(request,reason,target);
  }
  const username=resolved.username;
  const account=await getActiveUserAccount(username);
  if(!account)return fail(request,"account_blocked",target);
  const response=NextResponse.redirect(new URL(target,config.origin));
  response.headers.set("Cache-Control","no-store");
  response.headers.set("Referrer-Policy","no-referrer");
  response.cookies.set(AUTH_COOKIE_NAME,await createSingleUserSessionToken(username,account),{httpOnly:true,secure:true,sameSite:"lax",maxAge:AUTH_COOKIE_MAX_AGE,path:"/"});
  response.cookies.set("forge_feishu_login","",{httpOnly:true,secure:true,sameSite:"lax",path:"/api/auth/feishu",maxAge:0});
  response.headers.append("Set-Cookie","forge_feishu_login=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  logServerEvent("info",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/auth/feishu/callback",outcome:"succeeded",reasonCode:"feishu_qr"});
  return response;
 }catch(error){
  logServerEvent("warn",{event:"auth.feishu.login",requestId:crypto.randomUUID(),route:"/api/auth/feishu/callback",outcome:"failed",reasonCode:error instanceof FeishuError?error.code.toLowerCase():"feishu_unknown"});
  return fail(request,"failed",target);
 }
}
