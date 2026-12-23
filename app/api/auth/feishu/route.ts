import { env } from "cloudflare:workers";
import { NextRequest,NextResponse } from "next/server";
import { safeBusinessReturnPath } from "../../../login/returnTo";
import { startFeishuLogin } from "../../../../db/feishuLogin";
import { feishuAuthorizeUrl,feishuConfig } from "../../../../lib/server/feishuClient";
import { getAuthenticatedUserFromRequest } from "../../../auth/singleUserAuth";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { loadCase } from "../../../../db/probation/reads";
export const runtime="edge";
/** Starts the Feishu QR sign-in flow with a one-time browser-bound state. */
export async function GET(request:NextRequest){
 const config=feishuConfig();
 const target=safeBusinessReturnPath(request.nextUrl.searchParams.get("returnTo")||"/");
 if(config && request.nextUrl.searchParams.get("entry")==="probation-goal"){
   const match=/^\/probation\/([A-Za-z0-9_-]{1,128})\?tab=goals&version=([1-9]\d{0,7})$/u.exec(target);
   const session=match && await getAuthenticatedUserFromRequest(request);
   if(match && session?.accountGroup?.accountGroupId===config.groupId && session.accountGroup.platformRole==="standard"){
     const detail=await loadCase(env.DB,requireTenantScope(session),match[1]).catch(()=>null);
     if(detail?.rights.employee && detail.record.versions.some(v=>v.number===Number(match[2]) && v.manager &&
          (!v.offeredTo || v.offeredTo.id===session.userId))){
       const response=NextResponse.redirect(new URL(target,request.nextUrl.origin));
       response.headers.set("Cache-Control","private, no-store");
       return response;
     }
   }
 }
 if(!config){
   const retry=new URL("/login?feishu=unconfigured",request.nextUrl.origin);
   if(target!=="/")retry.searchParams.set("returnTo",target);
   return NextResponse.redirect(retry);
 }
 const {state,cookie}=await startFeishuLogin(env.DB,new Date(),target);
 const response=NextResponse.redirect(feishuAuthorizeUrl(config,state,"/api/integrations/feishu/callback"));
 response.headers.set("Cache-Control","no-store");
 response.cookies.set("forge_feishu_login",cookie,{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:600});
 return response;
}
