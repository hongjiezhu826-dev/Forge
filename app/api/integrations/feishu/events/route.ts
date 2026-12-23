import { env } from "cloudflare:workers";
import { NextRequest,NextResponse } from "next/server";
import { handleFeishuIngress } from "../../../../../lib/server/feishuIngress";
import { feishuCallbackToken,feishuConfig } from "../../../../../lib/server/feishuClient";
import { logServerEvent } from "../../../../../lib/server/safeLogger";
import { feishuIntegrationIngress } from '../../../../../lib/server/feishuIntegrationIngress';
export const runtime="edge";
const headers={"Cache-Control":"no-store"};
/** Feishu 回调入口：事件订阅与卡片按钮都收，按报文内容分发。 */
export async function POST(request:NextRequest){
 try{
  const rawBody=await request.text();
  const outcome=await handleFeishuIngress(env.DB,feishuCallbackToken(),feishuConfig(),rawBody,request.headers,{dispatch:feishuIntegrationIngress(),
   onRejected:(reasonCode)=>logServerEvent("warn",{event:"feishu.event.rejected",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/events",outcome:"denied",reasonCode})});
  if(outcome.kind!=="ignored")logServerEvent("info",{event:"feishu.event.callback",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/events",outcome:outcome.kind==="retry"?"retrying":"succeeded",reasonCode:outcome.kind});
  if(outcome.kind==="challenge")return NextResponse.json({challenge:outcome.challenge},{headers});
  if(outcome.kind==="toast")return NextResponse.json({toast:{type:outcome.type,content:outcome.content},...(outcome.card?{card:{type:"raw",data:outcome.card}}:{})},{headers});
  if(outcome.kind==="retry")return NextResponse.json({},{status:500,headers});
  return NextResponse.json({},{headers});
 }catch(error){
  logServerEvent("warn",{event:"feishu.event.callback",requestId:crypto.randomUUID(),route:"/api/integrations/feishu/events",outcome:"failed",reasonCode:error instanceof Error?"event_unknown":"event_invalid"});
  return NextResponse.json({},{status:500,headers});
 }
}
