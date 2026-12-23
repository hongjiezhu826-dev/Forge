import { env } from "cloudflare:workers";
import { NextRequest,NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest,unauthorizedResponse } from "../../../auth/singleUserAuth";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { getFeishuStatus,retryFeishuCard,startFeishuBinding,updateFeishuBinding } from "../../../../db/feishuBindings";
import { feishuConfig } from "../../../../lib/server/feishuClient";
import { errorResponse,expectedHttpError } from "../../../../lib/server/httpErrors";
import { getFeishuIntegrationStatus } from '../../../../db/feishuWorkStatus';
import { feishuIntegrationHandlers } from '../../../../worker/feishuIntegrationRegistry';
import { retryFeishuResult } from '../../../../db/feishuWorkRecovery';
import type { TenantScope } from '../../../../db/accountGroupTypes';
import type { FeishuConfig } from '../../../../lib/server/feishuClient';
export const runtime="edge";
const headers={"Cache-Control":"no-store"};
async function statusFor(scope:TenantScope,config:FeishuConfig|null){
 const [status,integration]=await Promise.all([getFeishuStatus(env.DB,scope,config),getFeishuIntegrationStatus(env.DB,scope,config,feishuIntegrationHandlers())]);
 return {...status,integration};
}
export async function GET(request:NextRequest){
 try{const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();
 const scope=requireTenantScope(session),config=feishuConfig();
 return NextResponse.json(await statusFor(scope,config),{headers});
 }catch(error){return errorResponse({request,route:"/api/integrations/feishu",error,fallbackCode:"FEISHU_STATUS_FAILED",fallbackMessage:"飞书连接状态暂不可用。"});}
}
export async function POST(request:NextRequest){
 try{
  if(request.headers.get("origin")!==request.nextUrl.origin)throw expectedHttpError("access_denied");
  const session=await getAuthenticatedUserFromRequest(request);if(!session)return unauthorizedResponse();
  const scope=requireTenantScope(session),config=feishuConfig();
  const body=await request.json() as {action?:unknown;id?:unknown};
  if(!body||typeof body!=="object")throw expectedHttpError("invalid_request");
  if(body.action==="connect"){
   if(!config)return NextResponse.json({error:"请先由管理员配置飞书通知应用。"},{status:503,headers});
   const result=await startFeishuBinding(env.DB,scope,config);
   const response=NextResponse.json({url:result.url},{headers});
   response.cookies.set("forge_feishu_bind",result.cookie,{httpOnly:true,secure:true,sameSite:"lax",path:"/api/integrations/feishu",maxAge:600});return response;
  }
  if(body.action==="retry-card"){
   if(typeof body.id!=="string")throw expectedHttpError("invalid_request");
   await retryFeishuCard(env.DB,scope,config,body.id);
   return NextResponse.json(await statusFor(scope,config),{headers});
  }
  if(body.action==='retry-result'){
   if(typeof body.id!=='string')throw expectedHttpError('invalid_request');
   await retryFeishuResult(env.DB,scope,config,feishuIntegrationHandlers(),body.id);
   return NextResponse.json(await statusFor(scope,config),{headers});
  }
  if(body.action!=="pause"&&body.action!=="resume"&&body.action!=="disconnect")throw expectedHttpError("invalid_request");
  await updateFeishuBinding(env.DB,scope,config,body.action);
  const response=NextResponse.json(await statusFor(scope,config),{headers});
  response.cookies.set("forge_feishu_bind","",{httpOnly:true,secure:true,sameSite:"lax",path:"/api/integrations/feishu",maxAge:0});return response;
 }catch(error){return errorResponse({request,route:"/api/integrations/feishu",error,fallbackCode:"FEISHU_BINDING_FAILED",fallbackMessage:"飞书连接操作失败，请刷新后重试。"});}
}
