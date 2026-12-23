import {env} from 'cloudflare:workers';
import {supplyProcessingAccess,supplyError,type AdministrationActor} from './administration';
import {supplyProcessingPredicate} from './administrationRouting';
import {expectedHttpError} from '../lib/server/httpErrors';
import {returnDestination} from './administrationAcknowledgments';
import {runTenantTransaction,tenantTransactionCheck} from './tenantTransactions';
import {parsePurchaseDecision,type PurchaseReview,type PurchaseReviews} from '../features/administration/purchaseReviewContracts';
import {parsePurchaseInput} from '../features/administration/purchaseContracts';
import {mutationUuid} from '../features/administration/stockContracts';
import {FeishuError,feishuHrSuppliesReturnConfig,sendFeishuText,type FeishuConfig} from '../lib/server/feishuClient';
import {supplyPurchaseDecisionNotice} from '../features/administration/notificationI18n';
import {isFeishuNotificationMuted} from './feishuNotificationMute';

type Principal={id:string;employeeId:string;name:string;username:string};
type PurchaseRow={id:string;actor_id:string;warehouse_id:'cn'|'th';handler_kind:'office'|'it';request_json:string;destination_json:string;notice_text:string;created_at:string;decision?:'accepted'|'rejected';reason?:string;decided_at?:string;operator_name?:string;notification_status?:PurchaseReview['notificationStatus']};
type DecisionRow={account_group_id:string;id:string;request_id:string;decision:string;reason:string;operator_id:string;attempts:number;destination_json:string;notice_text:string};
type Destination=Awaited<ReturnType<typeof returnDestination>>;
const conflict=()=>supplyError('PURCHASE_ALREADY_DECIDED','该需求已处理或内容已变化，请刷新后查看。',409);
const join='FROM administration_purchase_requests p LEFT JOIN administration_purchase_decisions d ON d.account_group_id=p.account_group_id AND d.request_id=p.id';
const columns='p.*,d.decision,d.reason,d.decided_at,d.operator_name,d.status AS notification_status';
function principal(row:PurchaseRow):Principal{
 const p=JSON.parse(row.destination_json).requester as Principal;
 if(!p||p.id!==row.actor_id||typeof p.name!=='string'||typeof p.username!=='string'||typeof p.employeeId!=='string')throw new TypeError('采购需求身份信息无效。');
 return p;
}
function view(row:PurchaseRow):PurchaseReview{
 const input=parsePurchaseInput(JSON.parse(row.request_json)),p=principal(row);
 // Older out-of-stock requests retain their item snapshot in the original notice.
 const snapshot=JSON.parse(row.destination_json).itemSnapshot as {name:string;specification:string;unit:string;translations?:PurchaseReview['translations']}|undefined;
 const item=input.kind==='new_item'?input:snapshot??{name:row.notice_text.split('\n').find(s=>s.startsWith('物品：'))?.slice(3)??'缺货物品',specification:'',unit:row.notice_text.split('\n').find(s=>s.startsWith('需求数量：'))?.replace(/^需求数量：\d+ /u,'')??''};
 return {id:row.id,kind:input.kind,requesterName:p.name,requesterUsername:p.username,name:item.name,specification:item.specification,unit:item.unit,...(input.kind==='out_of_stock'&&snapshot?.translations?{translations:snapshot.translations}:{}),quantity:input.quantity,note:input.note,createdAt:row.created_at,decision:row.decision??'pending',reason:row.reason??'',decidedAt:row.decided_at??'',decidedBy:row.operator_name??'',notificationStatus:row.notification_status??''};
}
async function readReview(db:D1Database,group:string,id:string,warehouseId?:'cn'|'th'){
 const row=await db.prepare(`SELECT ${columns} ${join} WHERE p.account_group_id=? AND p.id=?${warehouseId?' AND p.warehouse_id=?':''}`).bind(group,id,...(warehouseId?[warehouseId]:[])).first<PurchaseRow>();
 if(!row)throw supplyError('PURCHASE_NOT_FOUND','采购需求不存在。',404);return row;
}
export async function purchaseReviews(actor:AdministrationActor,status:string='pending',page=1,db=env.DB):Promise<PurchaseReviews>{
 const {scope,warehouseId}=await supplyProcessingAccess(actor,db);
 if(!['pending','accepted','rejected','all'].includes(status)||!Number.isSafeInteger(page)||page<1||page>100000)throw new TypeError('采购需求筛选条件无效。');
 const guard=supplyProcessingPredicate(scope,'p.handler_kind'),filter=`p.account_group_id=? AND p.warehouse_id=? AND (?='all' OR COALESCE(d.decision,'pending')=?) AND ${guard.sql}`;
 const [rows,count]=await Promise.all([
  db.prepare(`SELECT ${columns} ${join} WHERE ${filter} ORDER BY p.created_at DESC,p.id DESC LIMIT 25 OFFSET ?`).bind(scope.accountGroupId,warehouseId,status,status,...guard.bindings,(page-1)*25).all<PurchaseRow>(),
  db.prepare(`SELECT count(*) total ${join} WHERE ${filter}`).bind(scope.accountGroupId,warehouseId,status,status,...guard.bindings).first<{total:number}>(),
 ]);
 await supplyProcessingAccess(actor,db);
 return {requests:rows.results.map(view),total:count?.total??0,page,pageSize:25};
}
export async function purchaseReview(actor:AdministrationActor,id:unknown,db=env.DB):Promise<{request:PurchaseReview}>{
 const requestId=mutationUuid(id),{scope,warehouseId}=await supplyProcessingAccess(actor,db);
 const row=await readReview(db,scope.accountGroupId,requestId,warehouseId),guard=supplyProcessingPredicate(scope,row.handler_kind);
 if(!await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())throw expectedHttpError('access_denied');
 await supplyProcessingAccess(actor,db);
 return {request:view(row)};
}
async function destinationFor(db:D1Database,config:FeishuConfig|null,group:string,row:PurchaseRow,phase:'queue'|'send'='queue'):Promise<Destination>{
 const p=principal(row),original=JSON.parse(row.destination_json);
 if(!config||config.groupId!==group||original.app_id!==config.appId||original.tenant_key!==config.tenantKey)return {kind:'unavailable',appId:'',tenantKey:'',openId:'',requesterId:p.id};
 const destination=await returnDestination(db,config,{requester_id:p.id,requester_name:p.name,requester_username:p.username,created_at:row.created_at,item_name:'',quantity:0,unit:''},'purchase',phase);
 if(destination.kind==='hr'&&destination.employeeId!==p.employeeId)return {...destination,kind:'unavailable',openId:''};
 return destination;
}
export async function decidePurchase(actor:AdministrationActor,raw:unknown,config:FeishuConfig|null,db=env.DB):Promise<{request:PurchaseReview}>{
 const input=parsePurchaseDecision(raw),{scope,warehouseId}=await supplyProcessingAccess(actor,db),group=scope.accountGroupId;
 const row=await readReview(db,group,input.requestId,warehouseId),management=supplyProcessingPredicate(scope,row.handler_kind);
 if(!await db.prepare(`SELECT 1 WHERE ${management.sql}`).bind(...management.bindings).first())throw expectedHttpError('access_denied');
 const checks=[tenantTransactionCheck(db,management.sql,...management.bindings)];
 const existing=()=>db.prepare('SELECT * FROM administration_purchase_decisions WHERE account_group_id=? AND (request_id=? OR id=?)').bind(group,input.requestId,input.id).first<DecisionRow>();
 const replay=async(row:DecisionRow)=>{
  if(row.id!==input.id||row.request_id!==input.requestId||row.decision!==input.decision||row.reason!==input.reason||row.operator_id!==scope.actorUserId)throw conflict();
  await runTenantTransaction(db,scope,[],{checks});
  return {request:view(await readReview(db,group,input.requestId,warehouseId))};
 };
 const prior=await existing();if(prior)return replay(prior);
 const item=view(row),destination=await destinationFor(db,config,group,row);
 const operator=await db.prepare("SELECT COALESCE(NULLIF(display_name,''),username) name FROM forge_users WHERE id=?").bind(scope.actorUserId).first<{name:string}>();
 const name=operator?.name||scope.actorUsername,now=new Date().toISOString();
 const notice=supplyPurchaseDecisionNotice(destination.locale,input.decision==='accepted',item,item.quantity,input.reason,name,row.id,item.kind!=='new_item');
 const writeChecks=[...checks,tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_purchase_decisions WHERE account_group_id=? AND (request_id=? OR id=?))',group,input.requestId,input.id)];
 try{
  await runTenantTransaction(db,scope,[db.prepare(`INSERT INTO administration_purchase_decisions(account_group_id,id,request_id,decision,reason,operator_id,operator_name,decided_at,notice_text,destination_json,status,available_at,error_code,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(group,input.id,input.requestId,input.decision,input.reason,scope.actorUserId,name,now,notice,JSON.stringify(destination),destination.kind==='unavailable'?'failed':'pending',now,destination.kind==='unavailable'?'RETURN_RECIPIENT_UNAVAILABLE':'',now,now)],{checks:writeChecks,requiredChanges:[0]});
 }catch(error){const saved=await existing();if(saved)return replay(saved);throw error;}
 return {request:view(await readReview(db,group,input.requestId,warehouseId))};
}

/** Decision and notification are one durable row; retries always retain the original message UUID. */
export async function dispatchPurchaseDecisions(db:D1Database,config:FeishuConfig|null,options:{requestId?:string;send?:typeof sendFeishuText}={}){
 if(!config)return {sent:0};const now=new Date().toISOString(),group=config.groupId;
 await db.prepare("UPDATE administration_purchase_decisions SET status='failed',error_code='ATTEMPTS_EXHAUSTED',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND attempts>=8 AND (status='pending' OR (status='sending' AND lease_until<?))").bind(now,group,now).run();
 const args=[group,now,now];if(options.requestId)args.push(options.requestId);
 const rows=(await db.prepare(`SELECT * FROM administration_purchase_decisions WHERE account_group_id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))${options.requestId?' AND request_id=?':''} ORDER BY created_at,id LIMIT 12`).bind(...args).all<DecisionRow>()).results;
 let sent=0;
 for(const row of rows){
  const lease=crypto.randomUUID(),started=new Date().toISOString(),until=new Date(Date.now()+120000).toISOString();
  const claimed=await db.prepare("UPDATE administration_purchase_decisions SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE account_group_id=? AND id=? AND attempts<8 AND ((status='pending' AND available_at<=?) OR (status='sending' AND lease_until<?))").bind(lease,until,started,group,row.id,started,started).run();
  if(!claimed.meta.changes)continue;
  try{
   const destination=JSON.parse(row.destination_json) as Destination;
   const assertRecipientUnmuted=async()=>{
    if(await isFeishuNotificationMuted(db,group,{userId:destination.requesterId,openId:destination.openId}))
     throw new FeishuError('RECIPIENT_MUTED');
   };
   await assertRecipientUnmuted();
   const sender=destination.kind==='hr'?feishuHrSuppliesReturnConfig(config):destination.kind==='forge'?config:null;
   if(!sender)throw new FeishuError(destination.kind==='hr'?'HR_RETURN_NOT_CONFIGURED':'RETURN_RECIPIENT_UNAVAILABLE',destination.kind==='hr');
   const guard=async()=>{
    const held=await db.prepare("SELECT d.first_attempt_at FROM administration_purchase_decisions d JOIN account_groups g ON g.id=d.account_group_id AND g.status='active' WHERE d.account_group_id=? AND d.id=? AND d.status='sending' AND d.lease_token=? AND d.lease_until>? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=g.id)").bind(group,row.id,lease,new Date().toISOString()).first<{first_attempt_at:string}>();
    if(!held)throw new FeishuError('RETURN_DESTINATION_UNAVAILABLE');
    if(held.first_attempt_at&&Date.now()-Date.parse(held.first_attempt_at)>50*60000)throw new FeishuError('DELIVERY_WINDOW_EXPIRED');
    if(destination.appId!==sender.appId||destination.tenantKey!==sender.tenantKey||sender.groupId!==group)throw new FeishuError('RETURN_APPLICATION_CHANGED');
    const request=await readReview(db,group,row.request_id),current=await destinationFor(db,config,group,request,'send');
    if(current.kind==='unavailable'||(['kind','appId','tenantKey','openId','requesterId','employeeId'] as const).some(key=>current[key]!==destination[key]))throw new FeishuError('RETURN_RECIPIENT_UNAVAILABLE');
    await assertRecipientUnmuted();
   };
   await guard();
   await db.prepare("UPDATE administration_purchase_decisions SET first_attempt_at=CASE WHEN first_attempt_at='' THEN ? ELSE first_attempt_at END WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(started,group,row.id,lease).run();
   const result=await (options.send??sendFeishuText)({openId:destination.openId,uuid:row.id,text:row.notice_text},sender,guard);
   await db.prepare("UPDATE administration_purchase_decisions SET status='sent',external_id=?,error_code='',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(result.messageId,new Date().toISOString(),group,row.id,lease).run();sent++;
  }catch(error){
   const retry=(error instanceof FeishuError?error.retryable:!(error instanceof SyntaxError||error instanceof TypeError))&&row.attempts<7;
   await db.prepare("UPDATE administration_purchase_decisions SET status=?,available_at=?,error_code=?,lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND id=? AND lease_token=? AND status='sending'").bind(retry?'pending':'failed',new Date(Date.now()+Math.min(60000*2**row.attempts,1800000)).toISOString(),error instanceof FeishuError?error.code:'PURCHASE_RESULT_DELIVERY_ERROR',new Date().toISOString(),group,row.id,lease).run();
  }
 }
 return {sent};
}
