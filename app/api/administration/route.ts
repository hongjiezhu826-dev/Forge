import { env } from 'cloudflare:workers';
import { NextRequest } from 'next/server';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../auth/singleUserAuth';
import { assertAccountGroupRequest } from '../../auth/accountGroupRequest';
import { requireTenantScope } from '../../auth/accountGroupContext';
import { administrationSnapshot, claimSupply, fulfillSupply, saveSupplyItem, setSupplyRecipient } from '../../../db/administration';
import { dispatchSupplyDeliveries } from '../../../db/administrationDeliveries';
import {dispatchSupplyFulfillments} from '../../../db/administrationAcknowledgments';
import {claimSupplyBatch} from '../../../db/administrationBatches';
import {supplyRecordGroups,supplyRecordGroup,supplyRecordExport,changeSupplyVisibility,purgeSupplyRecord} from '../../../db/administrationRecords';
import {parseRecordFilterQuery} from '../../../features/administration/recordContracts';
import {buildRecordWorkbook,recordExportFilename} from '../../../features/administration/recordExport';
import {archiveSupplyItem,receiveItStock,stockInSupply,supplyItemHistory} from '../../../db/administrationStock';
import {importSupplyItem} from '../../../db/administrationImport';
import {setSupplySafetyStock} from '../../../db/administrationSafety';
import {monthlyLimitsView,setMonthlyLimit} from '../../../db/administrationLimits';
import {cancelStocktake,createStocktake,recordStocktakeCounts,stocktakeView,submitStocktake} from '../../../db/administrationStocktakes';
import {supplyAudit,supplyStatistics} from '../../../db/administrationInsights';
import {resetSupplyStatistics} from '../../../db/administrationStatisticsReset';
import {prepareSupplyCleanup,executeSupplyCleanup} from '../../../db/administrationCleanup';
import {purchaseReviews,purchaseReview,decidePurchase,dispatchPurchaseDecisions} from '../../../db/administrationPurchaseReviews';
import { feishuConfig } from '../../../lib/server/feishuClient';
import { backgroundScheduler } from '../../../lib/server/backgroundTasks';
import { readBoundedJson } from '../../../lib/server/readBoundedJson';
import { errorResponse, expectedHttpError } from '../../../lib/server/httpErrors';
import {administrationPreference,setAdministrationPreference,setAdministrationWarehouse,parseSupplyWarehouse} from '../../../db/administrationPreferences';
export const runtime='edge';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
async function auth(request:NextRequest){const session=await getAuthenticatedUserFromRequest(request);if(session)assertAccountGroupRequest(request,requireTenantScope(session));return session;}
function failed(request:NextRequest,error:unknown){const response=errorResponse({request,route:'/api/administration',error:error instanceof TypeError?expectedHttpError('invalid_request'):error,fallbackCode:'ADMINISTRATION_FAILED',fallbackMessage:'行政服务暂时不可用，请稍后重试。'});response.headers.set('Cache-Control','private, no-store');return response;}
export async function GET(request:NextRequest){try{
 const session=await auth(request);if(!session)return unauthorizedResponse(request);const params=new URL(request.url).searchParams,page=Number(params.get('page')||1),view=params.get('view');
 const preference=await administrationPreference(session),actor={...session,warehouseId:params.has('warehouseId')?parseSupplyWarehouse(params.get('warehouseId')):preference.warehouseId};
 if(view==='purchases')return Response.json(await purchaseReviews(actor,params.get('status')??'pending',page),{headers});
 if(view==='purchase')return Response.json(await purchaseReview(actor,params.get('requestId')),{headers});
 if(view==='record_groups'||view==='record_group'||view==='records_export'){
  const trash=params.get('trash')??'0';if(trash!=='0'&&trash!=='1')throw expectedHttpError('invalid_request');
  const filter=parseRecordFilterQuery(params);
  if(view==='records_export'){
   const result=await supplyRecordExport(actor,trash==='1',filter),filename=recordExportFilename(new Date(),preference.locale),ascii=recordExportFilename().replace('领用记录','records');
   return new Response(await buildRecordWorkbook(result.records,result.truncated,preference.locale),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`}});
  }
  return Response.json(view==='record_groups'?await supplyRecordGroups(actor,trash==='1',page,env.DB,filter):await supplyRecordGroup(actor,params.get('key')??'',trash==='1',page,env.DB,filter),{headers});
 }
 if(view==='limits')return Response.json(await monthlyLimitsView(actor),{headers});
 if(view==='stocktake')return Response.json(await stocktakeView(actor),{headers});
 if(view==='statistics')return Response.json(await supplyStatistics(actor,params),{headers});
 if(view==='audit')return Response.json(await supplyAudit(actor,params),{headers});
 return Response.json(params.has('itemId')?await supplyItemHistory(actor,params.get('itemId')!,page):await administrationSnapshot(actor,page,feishuConfig()),{headers});
}catch(error){return failed(request,error);}}
export async function POST(request:NextRequest){
 try{
  const session=await auth(request);if(!session)return unauthorizedResponse(request);
  const body=await readBoundedJson(request,12000) as {action?:string;input?:unknown;warehouseId?:unknown},config=feishuConfig();
  if(!body||typeof body!=='object')throw expectedHttpError('invalid_request');
  if(body.action==='set_language')return Response.json(await setAdministrationPreference(session,body.input),{headers});
  if(body.action==='set_warehouse')return Response.json(await setAdministrationWarehouse(session,body.input),{headers});
  const actor={...session,warehouseId:body.warehouseId===undefined?'cn' as const:parseSupplyWarehouse(body.warehouseId)};
  if(body.action==='decide_purchase'){
   const result=await decidePurchase(actor,body.input,config);
   try{backgroundScheduler()(dispatchPurchaseDecisions(env.DB,config,{requestId:result.request.id}));}catch{}
   return Response.json(result,{headers});
  }
  if(body.action==='reset_statistics')return Response.json(await resetSupplyStatistics(actor,body.input),{headers});
  if(body.action==='prepare_cleanup'||body.action==='execute_cleanup')return Response.json(await (body.action==='prepare_cleanup'?prepareSupplyCleanup:executeSupplyCleanup)(actor,body.input),{headers});
  if(body.action==='receive_it_stock'){
   if(body.warehouseId!=='cn')throw expectedHttpError('access_denied');
   const item=await receiveItStock(actor,body.input);
   try{backgroundScheduler()(dispatchSupplyDeliveries(env.DB,config));}catch{}
   return Response.json({item},{headers});
  }
  if(body.action==='save_item'||body.action==='stock_in'||body.action==='archive_item'||body.action==='set_safety_stock'){
   const item=await (body.action==='save_item'?saveSupplyItem:body.action==='stock_in'?stockInSupply:body.action==='set_safety_stock'?setSupplySafetyStock:archiveSupplyItem)(actor,body.input);
   try{backgroundScheduler()(dispatchSupplyDeliveries(env.DB,config));}catch{}
   return Response.json({item},{headers});
  }
  if(body.action==='import_item'){
   const result=await importSupplyItem(actor,body.input);
   try{backgroundScheduler()(dispatchSupplyDeliveries(env.DB,config));}catch{}
   return Response.json(result,{headers});
  }
  if(body.action==='fulfill'){
   const result=await fulfillSupply(actor,body.input);
   try{backgroundScheduler()(dispatchSupplyFulfillments(env.DB,config));}catch{}
   return Response.json(result,{headers});
  }
  if(body.action==='trash_record'||body.action==='restore_record'||body.action==='purge_record'){
   const result=body.action==='purge_record'?await purgeSupplyRecord(actor,body.input):await changeSupplyVisibility(actor,body.action,body.input);
   return Response.json(result,{headers});
  }
  if(body.action==='claim_batch'){
   const result=await claimSupplyBatch(actor,body.input,config);
   try{backgroundScheduler()(dispatchSupplyDeliveries(env.DB,config));}catch{}
   return Response.json(result,{headers});
  }
  if(body.action==='recipient')return Response.json(await setSupplyRecipient(actor,body.input as {userId:string;version:number},config),{headers});
  if(body.action==='set_monthly_limit')return Response.json(await setMonthlyLimit(actor,body.input),{headers});
  if(body.action==='cancel_stocktake')return Response.json(await cancelStocktake(actor,body.input),{headers});
  if(body.action==='create_stocktake'||body.action==='record_stocktake_counts'||body.action==='submit_stocktake'){
   const result=body.action==='create_stocktake'?await createStocktake(actor,body.input):body.action==='record_stocktake_counts'?await recordStocktakeCounts(actor,body.input):await submitStocktake(actor,body.input);
   // A stocktake gain is an inbound movement, so it uses the same ledger dispatcher as stock edits.
   if(body.action==='submit_stocktake'){try{backgroundScheduler()(dispatchSupplyDeliveries(env.DB,config));}catch{}}
   return Response.json(result,{headers});
  }
  if(body.action==='claim'){
   const record=await claimSupply(actor,body.input,config);
   // Durable tasks already exist. Failure to schedule here leaves them for the two-minute worker.
   try{const schedule=backgroundScheduler();schedule(dispatchSupplyDeliveries(env.DB,config,{requestId:record.id,groupId:requireTenantScope(actor).accountGroupId}));}catch{}
   return Response.json({record},{headers});
  }
  throw expectedHttpError('invalid_request');
 }catch(error){return failed(request,error);}
}
