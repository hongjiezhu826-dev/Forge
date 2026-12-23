import {env} from 'cloudflare:workers';
import {NextRequest,NextResponse} from 'next/server';
import {getAuthenticatedUserFromRequest} from '../../../../auth/singleUserAuth';
import {requireTenantScope} from '../../../../auth/accountGroupContext';
import {getRuntimeEnv} from '../../../../runtimeEnv';
import {readFeishuCapabilities} from '../../../../../lib/feishu/features';
import {feishuConfig} from '../../../../../lib/server/feishuClient';
import {resolveFeishuActorScope} from '../../../../../db/feishuActorScope';
import {listTaskCenter,taskCenterAction} from '../../../../../db/feishuTaskCenter';
export const runtime='edge';
const headers={'Cache-Control':'no-store'};
async function context(request:NextRequest){
 const session=await getAuthenticatedUserFromRequest(request),config=feishuConfig();if(!session||!config)return null;
 const scope=requireTenantScope(session);if(scope.accountGroupId!==config.groupId)return null;
 const binding=await env.DB.prepare('SELECT open_id FROM feishu_bindings WHERE account_group_id=? AND user_id=? AND app_id=? AND tenant_key=? AND enabled=1').bind(scope.accountGroupId,scope.actorUserId,config.appId,config.tenantKey).first<{open_id:string}>();
 const actor=binding?await resolveFeishuActorScope(env.DB,config,binding.open_id):null;
 if(!actor||actor.scope.actorUserId!==scope.actorUserId||actor.scope.actorTokenVersion!==scope.actorTokenVersion||actor.scope.membershipVersion!==scope.membershipVersion)return null;
 return {actor,config,mode:readFeishuCapabilities(getRuntimeEnv).taskSyncMode};
}
export async function GET(request:NextRequest){try{const c=await context(request);if(!c)return NextResponse.json({error:'请先登录并绑定飞书账号。'},{status:403,headers});return NextResponse.json(await listTaskCenter(env.DB,c.config,c.actor,c.mode),{headers});}catch{return NextResponse.json({error:'暂时无法读取任务状态。'},{status:409,headers});}}
export async function POST(request:NextRequest){
 if(request.headers.get('origin')!==request.nextUrl.origin)return NextResponse.json({error:'请求来源无效。'},{status:403,headers});
 try{const c=await context(request);if(!c)return NextResponse.json({error:'请先登录并绑定飞书账号。'},{status:403,headers});
 const body=await request.json() as Record<string,unknown>;if(!body||Array.isArray(body)||typeof body!=='object')return NextResponse.json({error:'请求无效。'},{status:400,headers});
 return NextResponse.json(await taskCenterAction(env.DB,c.config,c.actor,c.mode,body),{headers});
 }catch{return NextResponse.json({error:'任务或权限已变更，请刷新后重试。'},{status:409,headers});}
}
