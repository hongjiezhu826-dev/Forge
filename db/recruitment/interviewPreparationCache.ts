import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import type { TenantScope } from '../accountGroupTypes';
import { backgroundScheduler } from '../../lib/server/backgroundTasks';
import { generateInterviewPreparation, INTERVIEW_PREPARATION_VERSION, type InterviewPreparationInput } from '../../lib/server/interviewPreparation';
import { recruitmentWorkbenchAccessGuard } from './policy';
import { activeUserRole, activeUserRoleSql } from '../../app/auth/roles';

type Actor = Parameters<typeof generateInterviewPreparation>[1];
export type InterviewPreparationGuard = () => Promise<boolean>;
const LEASE_MS = 660_000;
const MAX_ATTEMPTS = 4;
type CacheRow = { state: string; html: string; input_hash: string; input_json: string; attempt_count: number; error_code: string };
async function hash(value: unknown) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function accessError(){return new Error('INTERVIEW_PREPARATION_ACCESS_REVOKED');}
function scopeFor(actor: Actor, groupId: string) {
 const scope=actor.accountGroup;
 if(!scope || scope.accountGroupId!==groupId || scope.actorUsername.toLowerCase()!==actor.username.toLowerCase() || scope.effectiveRole!==activeUserRole(actor.role)) throw accessError();
 return scope;
}
function liveSql(scope: TenantScope, interviewId: string) {
 const grant = recruitmentWorkbenchAccessGuard(scope);
 return {sql:`EXISTS(SELECT 1 FROM account_groups g WHERE g.id=? AND g.status='active')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)
 AND EXISTS(SELECT 1 FROM forge_users u WHERE u.id=? AND lower(u.username)=lower(?) AND u.status='active' AND u.token_version=? AND u.platform_role=?
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements reset WHERE reset.user_id=u.id AND reset.resolved_at='')
 AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=u.id AND m.account_group_id=? AND m.status='active' AND m.version=? AND ${activeUserRoleSql('m.role')}=? AND m.role<>'visitor')))
 AND EXISTS(SELECT 1 FROM recruitment_interviews i JOIN recruitment_applications a ON a.account_group_id=i.account_group_id AND a.id=i.application_id AND a.deleted_at=''
 JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
 JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
 WHERE i.account_group_id=? AND i.id=? AND i.status<>'cancelled') AND (${grant.sql})`,args:[scope.accountGroupId,scope.accountGroupId,scope.actorUserId,scope.actorUsername,scope.actorTokenVersion,scope.platformRole,scope.accountGroupId,scope.membershipVersion??-1,scope.effectiveRole,scope.accountGroupId,interviewId,...grant.bindings]};
}
async function authorized(database:D1Database,scope:TenantScope,interviewId:string,guard:InterviewPreparationGuard){
 try{await revalidateTenantScope(database,scope);const live=liveSql(scope,interviewId);if(!await database.prepare(`SELECT 1 WHERE ${live.sql}`).bind(...live.args).first() || !await guard())throw accessError();}
 catch{throw accessError();}
}
function safeError(error:unknown){
 const message=error instanceof Error ? error.message : '';
 return /^INTERVIEW_PREPARATION_(?:PROVIDER|INVALID|INPUT|NOT_CONFIGURED|INCOMPLETE|ACCESS_REVOKED)$/u.test(message) ? message : 'INTERVIEW_PREPARATION_PROVIDER';
}
/** The calendar retries this durable source identity on each pending-attachment pass.
 * A lost worker is recoverable once its provider-length lease expires; successful
 * HTML is reused across processes. Source and real actor checks are repeated before
 * provider I/O, while generating, and immediately before the guarded database write. */
export async function getOrQueueInterviewPreparation(database:D1Database,groupId:string,interviewId:string,sourceHash:string,input:InterviewPreparationInput,actor:Actor,guard:InterviewPreparationGuard):Promise<string|null>{
 const scope=scopeFor(actor,groupId);
 if(!sourceHash || !interviewId)throw new Error('INTERVIEW_PREPARATION_INPUT');
 await authorized(database,scope,interviewId,guard);
 const actorHash=await hash({version:INTERVIEW_PREPARATION_VERSION,groupId,userId:scope.actorUserId,username:scope.actorUsername.toLowerCase(),tokenVersion:scope.actorTokenVersion,membershipVersion:scope.membershipVersion,role:scope.effectiveRole,platformRole:scope.platformRole});
 const inputHash=await hash({...input,generatedAt:''});
 const keys=[groupId,interviewId,sourceHash,actorHash];
 const keySql='account_group_id=? AND interview_id=? AND source_hash=? AND actor_hash=?';
 const live=liveSql(scope,interviewId), now=new Date().toISOString();
 await database.prepare(`INSERT INTO recruitment_interview_preparations(account_group_id,interview_id,source_hash,actor_hash,input_hash,actor_json,input_json,created_at,updated_at)
 SELECT ?,?,?,?,?,?,?,?,? WHERE ${live.sql} ON CONFLICT(account_group_id,interview_id,source_hash,actor_hash) DO NOTHING`).bind(...keys,inputHash,JSON.stringify(actor),JSON.stringify(input),now,now,...live.args).run();
 const current=await database.prepare(`SELECT state,html,input_hash,input_json,attempt_count,error_code FROM recruitment_interview_preparations WHERE ${keySql} AND ${live.sql}`).bind(...keys,...live.args).first<CacheRow>();
 if(!current)throw accessError();
 if(current.input_hash!==inputHash)throw new Error('INTERVIEW_PREPARATION_INPUT_CHANGED');
 if(current.state==='succeeded') {await authorized(database,scope,interviewId,guard);return current.html;}
 if(current.state==='canceled')throw accessError();
 if(current.state==='failed' && current.attempt_count>=MAX_ATTEMPTS)throw new Error(current.error_code || 'INTERVIEW_PREPARATION_PROVIDER');
 let defer:(work:Promise<unknown>)=>void;
 try{defer=backgroundScheduler();}catch{return null;} // Persisted queued work can resume on a later scheduler-backed pass.
 const leaseToken=crypto.randomUUID(),leaseUntil=new Date(Date.now()+LEASE_MS).toISOString();
 const claimed=await database.prepare(`UPDATE recruitment_interview_preparations SET state='running',error_code='',lease_token=?,lease_until=?,retry_at='',attempt_count=attempt_count+1,updated_at=?
 WHERE ${keySql} AND ((state='queued') OR (state='failed' AND retry_at<=?) OR (state='running' AND lease_until<=?)) AND (state<>'failed' OR attempt_count<?) AND ${live.sql}
 RETURNING state,html,input_hash,input_json,attempt_count,error_code`).bind(leaseToken,leaseUntil,now,...keys,now,now,MAX_ATTEMPTS,...live.args).first<CacheRow>();
 if(!claimed)return null;
 const snapshot=JSON.parse(claimed.input_json) as InterviewPreparationInput;
 const controller=new AbortController();let stopped=false,checking=false;
 const check=async()=>{
  await authorized(database,scope,interviewId,guard);
  if(!await database.prepare(`SELECT 1 FROM recruitment_interview_preparations WHERE ${keySql} AND state='running' AND lease_token=? AND lease_until>?`).bind(...keys,leaseToken,new Date().toISOString()).first())throw accessError();
  controller.signal.throwIfAborted();
 };
 const polling=setInterval(()=>{if(stopped || checking)return;checking=true;void check().catch(()=>controller.abort(accessError())).finally(()=>{checking=false;});},5000);
 const work=(async()=>{
  try{
   await check();const html=await generateInterviewPreparation(snapshot,actor,controller.signal,check);
   if(!html.startsWith('<!doctype html>') || !html.endsWith('</html>'))throw new Error('INTERVIEW_PREPARATION_INCOMPLETE');
   await check();const finished=new Date().toISOString();
   await database.prepare(`UPDATE recruitment_interview_preparations SET state='succeeded',html=?,lease_token='',lease_until='',retry_at='',updated_at=? WHERE ${keySql} AND state='running' AND lease_token=? AND lease_until>? AND ${live.sql}`).bind(html,finished,...keys,leaseToken,finished,...live.args).run();
  }catch(error){
   const code=safeError(error),failedAt=new Date().toISOString();
   const retryAt=new Date(Date.now()+Math.min(900000,60000*2**claimed.attempt_count)).toISOString();
   // Fail/cancel may retire revoked work but never write a report. Enterprise
   // freeze triggers also block this update; deletion owns the row from then on.
   await database.prepare(`UPDATE recruitment_interview_preparations SET state=?,error_code=?,lease_token='',lease_until='',retry_at=?,updated_at=? WHERE ${keySql} AND state='running' AND lease_token=?`).bind(code==='INTERVIEW_PREPARATION_ACCESS_REVOKED'?'canceled':'failed',code,retryAt,failedAt,...keys,leaseToken).run().catch(()=>undefined);
  }finally{stopped=true;clearInterval(polling);}
 })();
 defer(work);return null;
}
