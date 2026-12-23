import { initializeHumanAgents, readHumanAgentsForBot, registerHumanAgent } from '../../../../db/hrBotAgents';
import { DomainError } from '../../../../lib/server/httpErrors';
import { authenticateInternalBot } from '../../../../lib/server/internalBotAuth';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const fail=(status:number)=>Response.json({error:'客服设置暂不可用。'},{status,headers});

export async function postAgents(request:Request, action?:'sync'|'register'){
  try{
    const bot=await authenticateInternalBot(request,'agents');
    if('status' in bot)return fail(bot.status);
    const service={groupId:bot.accountGroupId};
    const body=await readBoundedJson(request,12000);
    if(!body||typeof body!=='object'||Array.isArray(body))return fail(400);
    const value=body as {action?:unknown;initial?:unknown;agent?:unknown};
    if(action&&value.action!==action)return fail(400);
    if(value.action==='register'&&Object.keys(value).sort().join(',')==='action,agent')return Response.json(await registerHumanAgent(service,value.agent),{headers});
    if(Object.keys(value).sort().join(',')!=='action,initial'||value.action!=='sync'||(value.initial!==null&&!Array.isArray(value.initial))||(Array.isArray(value.initial)&&value.initial.length>10))return fail(400);
    const existing=await readHumanAgentsForBot(service);
    if(!existing&&value.initial===null)return fail(503);
    return Response.json(existing??await initializeHumanAgents(service,value.initial),{headers});
  }catch(error){
    if(error instanceof TypeError||error instanceof DomainError&&(error.status===400||error.status===413))return fail(400);
    return fail(503);
  }
}
