import {processingAnchorSql} from './administrationRouting';
import {supplyCardContext} from './administrationAcknowledgments';
import {supplyError} from './administration';
import {supplySummary,supplyRequestItem} from './administrationSummaries';
import {tenantTransactionCheck} from './tenantTransactions';
import {inboundDestination} from './administrationStockDeliveries';
import {buildFeishuCard,type FeishuConfig} from '../lib/server/feishuClient';
import {supplyQuickReasons,supplyWords,supplyItemDetail} from '../features/administration/notificationI18n';
import type {SupplyLocale} from '../features/administration/locale';

type Line={id:string;item_id:string;quantity:number;status:string;item_name:string;specification:string;unit:string;translations_json:string;stock:number|null;stock_version:number;warehouse_id:'cn'|'th'};
type Rejection={id:string;reason:string;operator_name:string;confirmed_at:string;status:string};
const conflict=()=>supplyError('SUPPLY_REJECTION_CONFLICT','申请已发放、库存或处理状态已变化，请核对后重试。');
export function rejectionReason(value:unknown){
 if(typeof value!=='string'||!value.trim()||value.trim().length>300||/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value))throw supplyError('SUPPLY_REJECTION_REASON','请填写拒绝原因，最多 300 个字符。',400);
 return value.trim();
}
const existing=(db:D1Database,group:string,requestId:string)=>db.prepare('SELECT id,reason,operator_name,confirmed_at,status FROM administration_rejections WHERE account_group_id=? AND request_id=?').bind(group,requestId).first<Rejection>();
async function result(db:D1Database,config:FeishuConfig,requestId:string,row:Rejection,locale:SupplyLocale='zh'){
 const records=await lines(db,config.groupId,requestId),summary=await supplySummary(db,config.groupId,requestId,locale)??(records[0]?supplyItemDetail(supplyRequestItem(records[0]),records[0].quantity,locale):''),w=supplyWords(locale);
 return {...row,locale,detail:`${row.operator_name}${locale==='zh'?'':' '}${w.rejectedBy}\n${summary??''}\n${w.reason}：${row.reason}\n${w.applicationId}：${requestId}\n${w.returnedHint}`};
}
async function lines(db:D1Database,group:string,requestId:string){
 return (await db.prepare(`SELECT r.id,r.item_id,r.quantity,r.status,r.item_name,r.specification,r.unit,r.translations_json,r.warehouse_id,i.stock_quantity stock,i.stock_version
 FROM administration_requests r JOIN administration_items i ON i.account_group_id=r.account_group_id AND i.id=r.item_id
 WHERE r.account_group_id=? AND ${processingAnchorSql()}=? ORDER BY r.id`).bind(group,requestId).all<Line>()).results;
}
export async function supplyRejectionForm(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>,selectedLocale?:SupplyLocale){
 const {checks,locale,r}=await supplyCardContext(db,config,openId,value,selectedLocale),requestId=value.requestId as string,w=supplyWords(locale),path=`/administration?tab=records&warehouseId=${r.warehouse_id??'cn'}`;
 await db.batch(checks);
 const saved=await existing(db,config.groupId,requestId);
 if(saved)return buildFeishuCard({title:w.rejectedTitle,buttonLabel:w.open,detail:(await result(db,config,requestId,saved,locale)).detail,detailLimit:4000,path},config);
 const records=await lines(db,config.groupId,requestId);
 if(!records.length||records.some(r=>r.status!=='pending'))throw conflict();
 return buildFeishuCard({title:w.rejectTitle,buttonLabel:w.open,detail:`${await supplySummary(db,config.groupId,requestId,locale)??supplyItemDetail(supplyRequestItem(r),r.quantity,locale)}\n${w.rejectionHelp}`,detailLimit:4000,path,
  actions:[{text:w.back,value:{action:'supply-reject-back',requestId,deliveryId:value.deliveryId as string}},{text:w.fulfill,value:{action:'supply-fulfill-open',requestId,deliveryId:value.deliveryId as string}}],
  supplyRejectionForm:{value:{action:'supply-reject-submit',requestId,deliveryId:value.deliveryId as string},labels:{reason:w.reason,placeholder:w.rejectionPlaceholder,confirm:w.rejectConfirm,quickReasons:supplyQuickReasons(locale)}}},config);
}
export async function rejectSupply(db:D1Database,config:FeishuConfig,openId:string,value:Record<string,unknown>,reasonInput:unknown,selectedLocale?:SupplyLocale){
 const reason=rejectionReason(reasonInput),context=await supplyCardContext(db,config,openId,value,selectedLocale);
 const {s,destination,locale}=context,checks=[...context.checks],group=config.groupId,requestId=value.requestId as string;
 const replay=async()=>{
  const row=await existing(db,group,requestId);if(!row)return null;
  if(row.reason!==reason)throw conflict();
  await db.batch(context.checks);return result(db,config,requestId,row,locale);
 };
 const prior=await replay();if(prior)return prior;
 const records=await lines(db,group,requestId);
 if(!records.length||records.length>20||records.some(r=>r.status!=='pending'||r.stock===null||r.stock+r.quantity>99999999))throw conflict();
 const now=new Date().toISOString(),id=crypto.randomUUID(),inbound=inboundDestination(config,s);
 const statements:D1PreparedStatement[]=[db.prepare(`INSERT INTO administration_rejections(account_group_id,id,request_id,notification_delivery_id,reason,operator_open_id,operator_name,confirmed_at,status,available_at,error_code,destination_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(group,id,requestId,value.deliveryId as string,reason,openId,s.recipient_name,now,destination.kind==='unavailable'?'failed':'pending',now,destination.kind==='unavailable'?'RETURN_RECIPIENT_UNAVAILABLE':'',JSON.stringify(destination),now,now)];
 checks.push(tenantTransactionCheck(db,'NOT EXISTS(SELECT 1 FROM administration_rejections WHERE account_group_id=? AND request_id=?)',group,requestId));
 for(const line of records){
  const movementId=crypto.randomUUID(),after=line.stock!+line.quantity;
  checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM administration_requests WHERE account_group_id=? AND id=? AND status='pending') AND NOT EXISTS(SELECT 1 FROM administration_rejection_lines WHERE account_group_id=? AND request_id=?)",group,line.id,group,line.id),tenantTransactionCheck(db,'EXISTS(SELECT 1 FROM administration_items WHERE account_group_id=? AND id=? AND stock_quantity=? AND stock_version=?)',group,line.item_id,line.stock!,line.stock_version));
  statements.push(db.prepare('UPDATE administration_items SET stock_quantity=?,stock_version=stock_version+1,updated_at=?,updated_by=? WHERE account_group_id=? AND id=?').bind(after,now,s.recipient_name,group,line.item_id));
  statements.push(db.prepare(`INSERT INTO administration_stock_movements(account_group_id,id,item_id,warehouse_id,kind,delta,stock_before,stock_after,item_name,specification,unit,occurred_at,operator_id,operator_name,operator_username,note,request_json,status,available_at,error_code,destination_json,created_at,updated_at) VALUES(?,?,?,?,'inbound',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(group,movementId,line.item_id,line.warehouse_id,line.quantity,line.stock,after,line.item_name,line.specification,line.unit,now,`feishu:${openId}`,s.recipient_name,s.recipient_name,`领用拒绝退回；单号：${line.id}；原因：${reason}`,JSON.stringify({action:'reject_return',requestId:line.id,reason}),inbound?'pending':'failed',now,inbound?'':'INBOUND_NOT_CONFIGURED',JSON.stringify(inbound??{}),now,now));
  statements.push(db.prepare('INSERT INTO administration_rejection_lines(account_group_id,request_id,rejection_id,movement_id) VALUES(?,?,?,?)').bind(group,line.id,id,movementId));
 }
 // A delayed receipt must not say "received" after the application was rejected.
 statements.push(db.prepare("UPDATE administration_acknowledgments SET status='failed',error_code='REQUEST_REJECTED',lease_token='',lease_until='',updated_at=? WHERE account_group_id=? AND request_id=? AND status IN ('pending','sending')").bind(now,group,requestId));
 try{await db.batch([...checks,...statements]);}catch(error){const saved=await replay();if(saved)return saved;if(error instanceof Error&&/malformed JSON|SUPPLY_|ENTERPRISE_DELETION|UNIQUE constraint/u.test(error.message))throw conflict();throw error;}
 return result(db,config,requestId,(await existing(db,group,requestId))!,locale);
}

