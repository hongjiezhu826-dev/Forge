import { env } from 'cloudflare:workers';
import { botClaimSupply,botClaimSupplyBatch, botSupplyCardAction, botSupplyCatalog, botSupplyLookup, botRequestPurchase, supplyBotConfig } from '../../../../db/administrationBot';
import {dispatchPurchaseRequests} from '../../../../db/administrationPurchases';
import { dispatchSupplyDeliveries } from '../../../../db/administrationDeliveries';
import { parseSupplyBotRequest } from '../../../../features/administration/botContracts';
import { backgroundScheduler } from '../../../../lib/server/backgroundTasks';
import { feishuConfig } from '../../../../lib/server/feishuClient';
import { DomainError } from '../../../../lib/server/httpErrors';
import { authenticateInternalBot } from '../../../../lib/server/internalBotAuth';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const failure=(status:number,code:string,error:string)=>Response.json({error,code},{status,headers});
export async function postSupplies(request:Request){
 try{
  const bot=await authenticateInternalBot(request,'supplies');
  if('status' in bot)return bot.status===503
   ?failure(503,'HR_SUPPLIES_UNCONFIGURED','机器人领用服务尚未启用。')
   :failure(401,'HR_SUPPLIES_UNAUTHORIZED','机器人领用认证失败。');
  const service=supplyBotConfig(bot.accountGroupId);
  if(!service)return failure(503,'HR_SUPPLIES_UNCONFIGURED','机器人领用服务尚未启用。');
  const body=parseSupplyBotRequest(await readBoundedJson(request,12000)),integration=feishuConfig();
  const config=integration?.groupId===service.groupId?integration:null;
  if(body.action==='status'||body.action==='handler')return Response.json(await botSupplyLookup(service,body,config),{headers});
  if(body.action==='catalog')return Response.json(await botSupplyCatalog(service,body.actor,body.query,config),{headers});
  if(integration&&!config)return failure(403,'HR_SUPPLIES_FORBIDDEN','当前企业无法办理该领用。');
  if(!config)return failure(503,'HR_SUPPLIES_UNCONFIGURED','领用服务尚未配置。');
  if(body.action==='supply-acknowledge'||body.action==='supply-reject-open'||body.action==='supply-reject-submit'
   ||body.action==='supply-fulfill-all'||body.action==='supply-fulfill-submit'){
   return Response.json(await botSupplyCardAction(env.DB,config,body),{headers});
  }
  if(body.action==='purchase_request'){
   const result=await botRequestPurchase(service,body.actor,body.input,config);
   try{backgroundScheduler()(dispatchPurchaseRequests(env.DB,config,{id:result.id}));}catch{}
   return Response.json(result,{headers});
  }
  const result=await (body.action==='claim_batch'?botClaimSupplyBatch:botClaimSupply)(service,body.actor,body.input,config);
  // Durable outbox rows remain available to the worker if immediate scheduling fails.
  const anchors='items' in result.record?Array.from(new Set(result.record.items.map(line=>line.processingAnchorId||result.record.id))):[result.record.id];
  try{backgroundScheduler()(Promise.all(anchors.map(requestId=>dispatchSupplyDeliveries(env.DB,config,{requestId,groupId:service.groupId}))));}catch{}
  return Response.json(result,{headers});
 }catch(error){
  if(error instanceof TypeError||error instanceof DomainError&&error.status===413)return failure(400,'INVALID_REQUEST','请求内容无效。');
  if(error instanceof DomainError)return failure(error.status,error.code,error.publicMessage);
  return failure(503,'HR_SUPPLIES_UNAVAILABLE','领用服务暂时不可用，请稍后重试。');
 }
}
