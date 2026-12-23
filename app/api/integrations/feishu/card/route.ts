import { env } from "cloudflare:workers";
import { NextRequest,NextResponse } from "next/server";
import { handleFeishuIngress } from "../../../../../lib/server/feishuIngress";
import { feishuCallbackToken,feishuConfig } from "../../../../../lib/server/feishuClient";
import { logServerEvent } from "../../../../../lib/server/safeLogger";
import { feishuIntegrationIngress } from '../../../../../lib/server/feishuIntegrationIngress';
export const runtime="edge";
const headers={"Cache-Control":"no-store"};
/** Feishu 回调入口：卡片按钮与事件订阅都收，按报文内容分发，永不泄露校验细节。 */
export async function POST(request:NextRequest){
 try{
  const rawBody=await request.text();
  const outcome=await handleFeishuIngress(env.DB,feishuCallbackToken(),feishuConfig(),rawBody,request.headers,{dispatch:feishuIntegrationIngress(),
   onRejected:(reasonCode)=>logServerEvent("warn",{event:"feishu.card.rejected",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/card",outcome:"denied",reasonCode})});
  if(outcome.kind==="challenge")return NextResponse.json({challenge:outcome.challenge},{headers});
  if(outcome.kind!=="ignored")logServerEvent("info",{event:"feishu.card.callback",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/card",outcome:"succeeded",reasonCode:outcome.kind==="toast"?outcome.type:"ignored"});
  if(outcome.kind==="retry")return NextResponse.json({},{status:500,headers});
  return NextResponse.json(outcome.kind==="toast"?{toast:{type:outcome.type,content:outcome.content},...(outcome.card?{card:{type:"raw",data:outcome.card}}:{})}:{},{headers});
 }catch(error){
  logServerEvent("warn",{event:"feishu.card.callback",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/card",outcome:"failed",reasonCode:error instanceof Error?"callback_unknown":"callback_invalid"});
  return NextResponse.json({},{status:500,headers});
 }
}
