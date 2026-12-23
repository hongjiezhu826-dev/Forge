import type { TenantScope } from "./accountGroupTypes";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { runTenantTransaction,tenantTransactionCheck } from "./tenantTransactions";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { feishuAuthorizeUrl, type FeishuConfig, type FeishuIdentity } from "../lib/server/feishuClient";
import { verifiedFeishuIdentityWrite } from "./feishuIdentityKeys";
import { orgProfileRebinding } from "./feishuLoginOrg";
async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");}
export async function feishuAccess(db:D1Database,scope:TenantScope,config?:FeishuConfig|null){
 await revalidateTenantScope(db,scope);if(scope.effectiveRole==="visitor"||scope.accountGroupId!==(config?.groupId??"ag_example"))throw expectedHttpError("access_denied");
}
export async function startFeishuBinding(db:D1Database,scope:TenantScope,config:FeishuConfig){
 await feishuAccess(db,scope,config);const state=crypto.randomUUID(),cookie=crypto.randomUUID()+crypto.randomUUID();
 const expires=new Date(Date.now()+600000).toISOString();
 await runTenantTransaction(db,scope,[db.prepare("DELETE FROM feishu_oauth_states WHERE account_group_id=? AND (user_id=? OR expires_at<?)").bind(scope.accountGroupId,scope.actorUserId,new Date().toISOString()),db.prepare("INSERT INTO feishu_oauth_states(account_group_id,id,user_id,token_version,app_id,cookie_hash,expires_at) VALUES (?,?,?,?,?,?,?)").bind(scope.accountGroupId,await hash(state),scope.actorUserId,scope.actorTokenVersion,config.appId,await hash(cookie),expires)]);
 return {state,cookie,url:feishuAuthorizeUrl(config,state)};
}
export async function consumeFeishuState(db:D1Database,scope:TenantScope,config:FeishuConfig,state:string,cookie:string){
 await feishuAccess(db,scope,config);if(!state||!cookie)throw expectedHttpError("invalid_request");
 await runTenantTransaction(db,scope,[db.prepare("UPDATE feishu_oauth_states SET consumed=1 WHERE account_group_id=? AND id=? AND user_id=? AND token_version=? AND app_id=? AND cookie_hash=? AND consumed=0 AND expires_at>? RETURNING id").bind(scope.accountGroupId,await hash(state),scope.actorUserId,scope.actorTokenVersion,config.appId,await hash(cookie),new Date().toISOString())],{requiredChanges:[0]});
 return await hash(state);
}
export async function finishFeishuBinding(db:D1Database,scope:TenantScope,config:FeishuConfig,identity:FeishuIdentity,receipt:string){
 await feishuAccess(db,scope,config);
 if(identity.tenantKey!==config.tenantKey||!/^ou_[a-zA-Z0-9_-]+$/.test(identity.openId))throw new DomainError({code:"FEISHU_TENANT_MISMATCH",status:403,publicMessage:"请使用本公司飞书账号绑定。",reasonCode:"feishu_tenant_mismatch"});
 const now=new Date().toISOString(),bindingId=crypto.randomUUID();
 const org=await orgProfileRebinding(db,config,scope.actorUserId,bindingId,identity);
 try{await runTenantTransaction(db,scope,[
  db.prepare("UPDATE feishu_notification_outbox SET status='skipped',error_code='BINDING_CHANGED',updated_at=? WHERE account_group_id=? AND user_id=? AND status IN ('pending','sending')").bind(now,scope.accountGroupId,scope.actorUserId),
  db.prepare(`INSERT INTO feishu_bindings(account_group_id,user_id,id,app_id,tenant_key,open_id,display_name,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,1,?,?)
    ON CONFLICT(account_group_id,user_id) DO UPDATE SET id=excluded.id,app_id=excluded.app_id,tenant_key=excluded.tenant_key,open_id=excluded.open_id,display_name=excluded.display_name,enabled=1,updated_at=excluded.updated_at`)
    .bind(scope.accountGroupId,scope.actorUserId,bindingId,config.appId,identity.tenantKey,identity.openId,identity.name,now,now),
  ...verifiedFeishuIdentityWrite(db,config,scope.actorUserId,bindingId,identity),...org,
  db.prepare("DELETE FROM feishu_oauth_states WHERE account_group_id=? AND id=?").bind(scope.accountGroupId,receipt)
 ],{checks:[tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM feishu_oauth_states WHERE account_group_id=? AND id=? AND user_id=? AND token_version=? AND app_id=? AND consumed=1 AND expires_at>?)",scope.accountGroupId,receipt,scope.actorUserId,scope.actorTokenVersion,config.appId,now)]});}
 catch(error){if(error instanceof Error&&/UNIQUE constraint failed|FEISHU_ORG_ALREADY_BOUND/.test(error.message))throw new DomainError({code:"FEISHU_ALREADY_BOUND",status:409,publicMessage:"此飞书账号已绑定其他本站账号，请先解绑。",reasonCode:"feishu_already_bound"});throw error;}
}
export async function updateFeishuBinding(db:D1Database,scope:TenantScope,config:FeishuConfig|null,action:"pause"|"resume"|"disconnect"){
 await feishuAccess(db,scope,config);const now=new Date().toISOString();
 await runTenantTransaction(db,scope,[db.prepare("UPDATE feishu_notification_outbox SET status='skipped',error_code='BINDING_CHANGED',updated_at=? WHERE account_group_id=? AND user_id=? AND status IN ('pending','sending')").bind(now,scope.accountGroupId,scope.actorUserId),db.prepare("DELETE FROM feishu_oauth_states WHERE account_group_id=? AND user_id=?").bind(scope.accountGroupId,scope.actorUserId),action==="disconnect"?db.prepare("DELETE FROM feishu_bindings WHERE account_group_id=? AND user_id=?").bind(scope.accountGroupId,scope.actorUserId):db.prepare("UPDATE feishu_bindings SET enabled=?,id=?,updated_at=? WHERE account_group_id=? AND user_id=?").bind(action==="resume"?1:0,crypto.randomUUID(),now,scope.accountGroupId,scope.actorUserId)]);
}
function cardRetryEligibility(scope:TenantScope,config:FeishuConfig|null,clock:Date){
 const now=clock.toISOString(),oldest=new Date(clock.getTime()-14*86400000).toISOString();
 return {sql:`o.account_group_id=? AND o.user_id=? AND o.source_type='task' AND o.message_id<>''
  AND o.status IN ('sent','skipped') AND o.card_app_id=? AND o.card_tenant_key=?
  AND o.card_sent_at>? AND o.card_sent_at<=? AND o.card_error<>'' AND o.card_attempts>0
  AND o.card_target_hash<>o.card_hash AND (o.lease_until='' OR o.lease_until<?)
  AND EXISTS(SELECT 1 FROM feishu_bindings b WHERE b.account_group_id=o.account_group_id
   AND b.user_id=o.user_id AND b.id=o.binding_id AND b.enabled=1
   AND b.app_id=o.card_app_id AND b.tenant_key=o.card_tenant_key)`,
  values:[scope.accountGroupId,scope.actorUserId,config?.appId??'',config?.tenantKey??'',oldest,now,now]};
}

/** Only releases a failed PATCH of a known original card; never changes notification delivery state. */
export async function retryFeishuCard(db:D1Database,scope:TenantScope,config:FeishuConfig|null,id:string){
 await feishuAccess(db,scope,config);
 if(!config||typeof id!=="string"||!id.trim()||id.length>200)throw expectedHttpError("invalid_request");
 const eligibility=cardRetryEligibility(scope,config,new Date());
 await runTenantTransaction(db,scope,[db.prepare(`UPDATE feishu_notification_outbox AS o
  SET card_attempts=0,card_retry_at='' WHERE ${eligibility.sql} AND o.id=?`).bind(...eligibility.values,id)],{requiredChanges:[0]});
}

type PersonalDeliveryRow={id:string;sourceType:string;status:string;errorCode:string;createdAt:string;updatedAt:string;cardError:string;cardAttempts:number;cardHash:string;cardTargetHash:string;cardCheckedAt:string;cardSentAt:string;messageId:string;canRetryCard:number};
export async function getFeishuStatus(db:D1Database,scope:TenantScope,config:FeishuConfig|null){
 await feishuAccess(db,scope,config);
 const clock=new Date(),eligibility=cardRetryEligibility(scope,config,clock),oldest=new Date(clock.getTime()-14*86400000).toISOString();
 const row=await db.prepare("SELECT display_name,enabled,updated_at,app_id,tenant_key FROM feishu_bindings WHERE account_group_id=? AND user_id=?").bind(scope.accountGroupId,scope.actorUserId).first<{display_name:string;enabled:number;updated_at:string;app_id:string;tenant_key:string}>();
 const records=(await db.prepare(`SELECT o.id,o.source_type AS sourceType,o.status,o.error_code AS errorCode,o.created_at AS createdAt,o.updated_at AS updatedAt,
  o.card_error AS cardError,o.card_attempts AS cardAttempts,o.card_hash AS cardHash,o.card_target_hash AS cardTargetHash,
  o.card_checked_at AS cardCheckedAt,o.card_sent_at AS cardSentAt,o.message_id AS messageId,
  CASE WHEN ${config?eligibility.sql:'0'} THEN 1 ELSE 0 END AS canRetryCard
  FROM feishu_notification_outbox o WHERE o.account_group_id=? AND o.user_id=? ORDER BY o.created_at DESC,o.id DESC LIMIT 10`)
  .bind(...(config?eligibility.values:[]),scope.accountGroupId,scope.actorUserId).all<PersonalDeliveryRow>()).results;
 const deliveries=records.map(({cardHash,cardTargetHash,cardAttempts,messageId,...record})=>({...record,
  canRetryCard:record.canRetryCard===1,
  cardState:record.sourceType!=="task"||!messageId||!record.cardSentAt||!["sent","skipped"].includes(record.status)?"none":record.cardError?(cardAttempts===0?"pending":"failed"):
   cardHash&&cardHash===cardTargetHash?"synced":"pending"}));
 const sync=await db.prepare(`SELECT
  coalesce(sum(CASE WHEN status IN ('pending','sending') OR (source_type='task' AND message_id<>'' AND card_error<>'' AND card_attempts=0) THEN 1 ELSE 0 END),0) AS pending,
  coalesce(sum(CASE WHEN status='failed' OR (source_type='task' AND message_id<>'' AND card_error<>'' AND card_attempts>0) THEN 1 ELSE 0 END),0) AS failed,
  coalesce(sum(CASE WHEN status='sent' AND card_error='' AND updated_at>=? THEN 1 ELSE 0 END),0) AS recentSuccess,
  max(CASE WHEN status='sent' AND card_error='' THEN updated_at ELSE NULL END) AS lastSuccessAt
  FROM feishu_notification_outbox WHERE account_group_id=? AND user_id=?`).bind(oldest,scope.accountGroupId,scope.actorUserId).first<{pending:number;failed:number;recentSuccess:number;lastSuccessAt:string|null}>();
 return {configured:!!config,callbackUrl:config?config.origin+"/api/integrations/feishu/callback":"https://forge.example.invalid/api/integrations/feishu/callback",binding:row?{name:row.display_name,enabled:row.enabled===1,needsRebind:!config||row.app_id!==config.appId||row.tenant_key!==config.tenantKey}:null,deliveries,sync:sync??{pending:0,failed:0,recentSuccess:0,lastSuccessAt:null}};
}
