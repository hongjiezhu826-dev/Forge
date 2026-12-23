import { resolveFeishuOfferWidgetMap, type FeishuOfferWidgetMap } from '../core/integrationMappings';
import { approvedFileHash, verifyFinalOffer, type OfferApprovalProof } from '../../lib/server/approvedOfferFile';
import type { TenantScope } from '../accountGroupTypes';
import type { OfferActionSummary, OfferDeliveryInput, OfferDeliveryView, PublicOfferView } from '../../lib/recruitmentOffer/delivery';
import { findApprovedOfferSources, normalizeOfferPhone, readApprovedOfferApproval, type ApprovedOfferSource } from '../../lib/server/feishuOfferApprovals';
import { offerMailSender, type OfferMailSender, type OfferMailSnapshot } from '../recruitmentMail';
import { buildOfferContract, OFFER_FIELD_KEYS, OfferContractValidationError, type FieldKey, type TemplateKind, type OfferFieldMapping } from '../../lib/recruitmentOffer/contract';
import { OFFER_FIELD_LABELS, approvalControlValues, offerDepartmentValue } from '../../lib/recruitmentOffer/preparation';
import { hasCapability } from '../../app/auth/capabilities';
import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import { getRuntimeEnv } from '../../app/runtimeEnv';
import { feishuConfig } from '../../lib/server/feishuClient';
import { canAccessRequisition, canExecuteApplication } from './repository/core';
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from './tenancy';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { tenantMutationGuard } from '../tenantScope';
import { DomainError, expectedHttpError } from '../../lib/server/httpErrors';
import { parseOfferValues, serializeOfferValues } from '../../lib/validation/runtimeSchemas';
import { recordOfflineOffer } from './offerDeliveryOffline';
import { assertTalentContactAllowed, talentContactAllowedCheck } from '../talentContactPolicies';
import { standaloneOfferBinding, standaloneSourceMatches, storedStandaloneOfferBinding, type StandaloneOfferApplication } from './offerDeliveryStandaloneBinding';
import { prepareOfferDeliveryNotificationStatements, prepareOfferSummaryInvalidation } from './offerDeliveryNotifications';
export type OfferDeliveryDependencies = {
  source: (scope: TenantScope, code: string) => Promise<ApprovedOfferSource>;
  render: (input: { templateKind: TemplateKind; values: Partial<Record<FieldKey,string>>; issuedAt: string; templateVersion?: string }) => Promise<{ bytes: Uint8Array; documentHash: string; templateHash: string; templateVersion: string; filename: string; paragraphs: string[] }>;
  sender: (db: D1Database, scope: TenantScope, preparedScopeJson?: string) => Promise<OfferMailSender>;
  origin: string; now?: () => Date; finalFileHash?:typeof approvedFileHash;
};
type Row = Record<string, string | number>;
type App = StandaloneOfferApplication & {position_id:string;position_title:string;department:string;version:number;current_stage:string;status:string;candidate_version:number;name:string;phone:string;email:string;requisition_version:number};
const conflict = () => expectedHttpError('state_conflict');
const unverifiedApproval = () => new DomainError({code:'OFFER_APPROVAL_RECHECK_FAILED',status:409,publicMessage:'飞书批准的终稿或条款目前无法核实，邮件尚未发送。请核对原审批，或重新准备并提交本站审批。',reasonCode:'offer_approval_recheck_failed'});
const actor = (scope:TenantScope) => ({accountGroup:scope,username:scope.actorUsername,userId:scope.actorUserId,role:scope.effectiveRole});
const sha = async (text:string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),byte=>byte.toString(16).padStart(2,'0')).join('');
const encode = (bytes:Uint8Array) => {let result='';for(const byte of bytes)result+=String.fromCharCode(byte);return btoa(result);};
const decode = (base64:string) => Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
const parse = <T>(value:string|number):T => JSON.parse(String(value)) as T;
const validText = (value:unknown,max=100) => {if(typeof value!=='string'||!value.trim()||value.length>max)throw expectedHttpError('invalid_request');return value.trim();};
function defaults():OfferDeliveryDependencies {
 return {source:async(scope,code)=>{const config=feishuConfig(),approvalCode=getRuntimeEnv('FEISHU_OFFER_APPROVAL_CODE')?.trim();if(!config||!approvalCode)throw new DomainError({code:'OFFER_PREPARATION_NOT_CONFIGURED',status:503,publicMessage:'尚未配置飞书录用审批连接，请联系站点负责人检查连接及审批模板配置。',reasonCode:'offer_config_missing'});return readApprovedOfferApproval({config,currentScope:scope,instanceReference:code,allowedApprovalCodes:[approvalCode]});},
  finalFileHash:approvedFileHash,render:async input=>(await import('../../lib/server/renderRecruitmentOffer')).renderRecruitmentOffer(input),sender:offerMailSender,origin:getRuntimeEnv('FORGE_PUBLIC_ORIGIN')??''};
}
async function application(db:D1Database,scope:TenantScope,id:string,reading=false):Promise<App>{
 await revalidateTenantScope(db,scope);
 const row=await db.prepare(`SELECT a.id,a.version,a.current_stage,a.status,a.candidate_id,c.version AS candidate_version,c.name,c.email,c.phone,r.title AS position_title,r.department,
 COALESCE((SELECT l.position_id FROM recruitment_position_requisitions l WHERE l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id LIMIT 1),'') AS position_id,
 a.source,a.requisition_id,a.legacy_id AS application_legacy_id,c.legacy_id AS candidate_legacy_id,r.status AS requisition_status,r.legacy_id AS requisition_legacy_id,r.job_profile_payload,r.version AS requisition_version
 FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
 JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
 WHERE a.account_group_id=? AND a.id=? AND a.deleted_at=''`).bind(scope.accountGroupId,validText(id)).first<App>();
 if(!row)throw expectedHttpError('resource_not_found');
 if(!(reading ? await canAccessRequisition(db,actor(scope),row.requisition_id) : await canExecuteApplication(db,actor(scope),id)))throw expectedHttpError('access_denied');return row;
}
function appCheck(db:D1Database,scope:TenantScope,app:App){return tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id WHERE a.account_group_id=? AND a.id=? AND a.version=? AND a.candidate_id=? AND c.version=? AND a.deleted_at='' AND c.deleted_at='' AND r.deleted_at='' AND r.version=? AND r.job_profile_payload=? AND a.source=? AND r.status=? AND c.name=? AND c.phone=? AND c.email=? AND r.title=? AND r.department=?)`,scope.accountGroupId,app.id,app.version,app.candidate_id,app.candidate_version,app.requisition_version,app.job_profile_payload,app.source,app.requisition_status,app.name,app.phone,app.email,app.position_title,app.department);}
// 保留站点负责人批准的快照，只有已提交的阶段事件才推进其版本。
function nativeProgressCount(target?:'offer'|'accepted'){
 return `(SELECT COUNT(*) FROM recruitment_stage_events e WHERE e.account_group_id=o.account_group_id AND e.application_id=o.application_id
 AND ${target?`e.idempotency_key='native-offer:'||o.id||':${target}'`:`e.idempotency_key IN('native-offer:'||o.id||':offer','native-offer:'||o.id||':accepted')`})`;
}
const offerRowProjection=`o.*,o.application_version+${nativeProgressCount()} AS synchronized_application_version`;
function matches(row:Row,app:App){return (row.synchronized_application_version??row.application_version)===app.version&&row.candidate_id===app.candidate_id&&row.candidate_version===app.candidate_version;}
function sendStageAllowed(app:App,source:ApprovedOfferSource){
 if(app.status!=='active'||app.source==='standalone_offer'&&!standaloneSourceMatches(app,source))return false;
 return ['interview','interview_passed','offer'].includes(app.current_stage)||app.current_stage==='new'&&standaloneSourceMatches(app,source);
}
async function proofForApplication(db:D1Database, scope:TenantScope, app:App, source:ApprovedOfferSource, kind:TemplateKind,
 values:Partial<Record<FieldKey,string>>, rendered:{documentHash:string;bytes:Uint8Array}, time:string,deps:OfferDeliveryDependencies,checks:D1PreparedStatement[], widgets: FeishuOfferWidgetMap) {
 if (!source.finalFile || !deps.finalFileHash) return null;
 const recipient=values.candidateEmail?.trim().toLowerCase(), profileEmail=app.email.trim().toLowerCase();
 const hasValue = (value:unknown) => value!=null && (typeof value !== 'string' || Boolean(value.trim())) && (!Array.isArray(value) || value.length>0);
 const emailField=source.fields.some(f=>f.name.trim()===OFFER_FIELD_LABELS.candidateEmail && hasValue(f.value));
 const approvedEmail=approvalControlValues(source.fields).candidateEmail?.trim().toLowerCase();
 const departmentField=source.fields.find(f=>f.id===widgets.department);
 const department=offerDepartmentValue(departmentField);
 const phoneField=source.fields.find(f=>f.id===widgets.candidatePhone);
 const phone=normalizeOfferPhone(phoneField?.value);
 const linked=standaloneSourceMatches(app,source);
 if (!recipient || recipient!==profileEmail || (emailField && approvedEmail!==recipient)
   || source.candidateRecordId===null || source.positionRecordId===null || (source.candidateRecordId && source.candidateRecordId!==app.candidate_id)
   || (hasValue(phoneField?.value) && (!phone || phone!==normalizeOfferPhone(app.phone))) || (!linked && !source.candidateRecordId && !phone)
   || (hasValue(departmentField?.value) && (!department || department!==app.department.trim() || department!==values.department))
   || (!department && !linked && !source.positionRecordId) || values.department!==app.department.trim()) return null;
 const clauses:string[]=[`NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries previous
   WHERE previous.account_group_id=? AND previous.approval_basis='feishu_final_document' AND previous.application_id<>?
   AND json_extract(previous.approval_proof_json,'$.instanceCode')=? AND json_extract(previous.approval_proof_json,'$.approvalCode')=?
   AND json_extract(previous.source_json,'$.tenantKey')=? AND json_extract(previous.source_json,'$.appId')=?)`];
 const bindings:string[]=[scope.accountGroupId,app.id,source.instanceCode,source.approvalCode,source.tenantKey,source.appId];
 if (!linked && !source.candidateRecordId) {
   // 使用 normalizeOfferPhone 接受的号码格式，包括 +86 和 0086。
   clauses.push(`(WITH cleaned AS (SELECT replace(replace(replace(replace(replace(phone,' ',''),'(',''),')',''),'+',''),'-','') AS phone
     FROM recruitment_candidates WHERE account_group_id=? AND deleted_at='' AND name=?),
     international AS (SELECT CASE WHEN substr(phone,1,4)='0086' THEN substr(phone,3) ELSE phone END AS phone FROM cleaned)
     SELECT count(*) FROM international WHERE (CASE WHEN length(phone)=13 AND substr(phone,1,3)='861' THEN substr(phone,3) ELSE phone END)=?)=1`);
   bindings.push(scope.accountGroupId,app.name,phone!);
 }
 if (source.positionRecordId) {
   clauses.push("EXISTS(SELECT 1 FROM recruitment_position_requisitions WHERE account_group_id=? AND requisition_id=? AND position_id=?)");
   bindings.push(scope.accountGroupId,app.requisition_id,source.positionRecordId);
 } else if(!linked) {
   clauses.push(`(SELECT COUNT(DISTINCT COALESCE(l.position_id,r.id)) FROM recruitment_requisitions r LEFT JOIN recruitment_position_requisitions l
     ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id WHERE r.account_group_id=? AND r.title=? AND r.department=? AND r.deleted_at=''
     AND r.status NOT IN ('closed','cancelled','rejected','archived'))=1`);
   bindings.push(scope.accountGroupId,app.position_title,app.department);
 }
 if(!linked) {
   clauses.push(`(SELECT COUNT(*) FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
     WHERE a.account_group_id=? AND a.candidate_id=? AND a.status='active' AND a.deleted_at='' AND r.deleted_at='' AND r.title=? AND r.department=?
     AND (?='' OR EXISTS(SELECT 1 FROM recruitment_position_requisitions l WHERE l.account_group_id=r.account_group_id AND l.requisition_id=r.id AND l.position_id=?)))=1`);
   bindings.push(scope.accountGroupId,app.candidate_id,app.position_title,app.department,source.positionRecordId || '',source.positionRecordId || '');
 }
 const predicate=clauses.join(' AND ');
 if(predicate && !await db.prepare(`SELECT (${predicate}) AS verified`).bind(...bindings).first<number>('verified'))return null;
 const proof=await verifyFinalOffer(source,kind,values,app.position_title,rendered.documentHash,rendered.bytes.byteLength,time,deps.finalFileHash,
   {candidate:linked || source.candidateRecordId===app.candidate_id,position:linked || Boolean(source.positionRecordId && source.positionRecordId===app.position_id)}, widgets);
 if(proof && predicate)checks.push(tenantTransactionCheck(db,predicate,...bindings));
 return proof;
}
function audit(db:D1Database,group:string,user:string,id:string,action:string,time:string,metadata:{handoverReason?:string;sender?:OfferMailSnapshot}={}){
 return db.prepare("INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at) VALUES(?,?,?,?,'offer-delivery',?,'{}','{}',?,?)")
  .bind(group,crypto.randomUUID(),user,action,id,JSON.stringify(metadata),time);
}
async function rowFor(db:D1Database,scope:TenantScope,id:string){const row=await db.prepare(`SELECT ${offerRowProjection} FROM recruitment_offer_deliveries o WHERE o.account_group_id=? AND o.id=?`).bind(scope.accountGroupId,validText(id)).first<Row>();if(!row)throw expectedHttpError('resource_not_found');return row;}
// 调用方还需具备此应聘记录的执行权限。
function canOperateOffer(scope:TenantScope, issuerId:Row[string]) {
 return issuerId === scope.actorUserId || hasCapability(scope.effectiveRole,'recruitment.offer.handoverOperate') || scope.effectiveRole === 'hr_specialist' || scope.effectiveRole === 'recruitment_specialist';
}
function offerPermissions(scope:TenantScope, row:Row, canAct:boolean, valid:boolean, sendStage:boolean, replacementAllowed:boolean) {
 const operate = canAct && canOperateOffer(scope,row.issuer_user_id);
 return {
  offerDeclined:row.status === 'declined',
  canPrepareReplacement:row.status === 'declined' && operate && replacementAllowed,
  canSubmit:operate && valid && row.status === 'draft',
  canApprove:canAct && valid && row.status === 'pending_owner' && scope.platformRole === 'platform_owner',
  canSend:operate && valid && sendStage && row.status === 'approved',
  canRevoke:operate && ['draft','pending_owner','approved','rejected','sent','sending','uncertain'].includes(String(row.status)),
 };
}

/** 仅返回有权查看录用通知书的应聘记录的最新状态。 */
export async function readWorkspaceOfferActions(db:D1Database, scope:TenantScope, readable:ReadonlyMap<string,boolean>, at:string) {
 const result = new Map<string,OfferActionSummary>();
 if (!readable.size) return result;
 const query = `SELECT a.id,a.candidate_id,a.requisition_id,a.current_stage,a.status,a.source,a.version,
   a.legacy_id AS application_legacy_id,c.version AS candidate_version,c.legacy_id AS candidate_legacy_id,
   r.legacy_id AS requisition_legacy_id,r.status AS requisition_status,r.job_profile_payload,
   o.id AS offer_id,o.version AS offer_version,o.status AS offer_status,o.candidate_id AS frozen_candidate,
   o.candidate_version AS frozen_candidate_version,o.application_version+${nativeProgressCount()} AS frozen_application_version,
   o.issuer_user_id,o.issuer_username,o.expires_at,o.updated_at,
   CASE WHEN a.source='standalone_offer' THEN o.source_json ELSE '{}' END AS offer_source
   FROM json_each(?) allowed JOIN recruitment_applications a ON a.id=allowed.value AND a.account_group_id=? AND a.deleted_at=''
   JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
   JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
   JOIN recruitment_offer_deliveries o ON o.account_group_id=a.account_group_id AND o.id=(
    SELECT v.id FROM recruitment_offer_deliveries v WHERE v.account_group_id=a.account_group_id AND v.application_id=a.id ORDER BY v.created_at DESC,v.rowid DESC LIMIT 1)`;
 const rows = await db.prepare(query).bind(JSON.stringify([...readable.keys()]),scope.accountGroupId).all<App & Row>();
 for (const app of rows.results) {
  const frozen:Row = {status:app.offer_status, issuer_user_id:app.issuer_user_id, candidate_id:app.frozen_candidate,
   candidate_version:app.frozen_candidate_version,synchronized_application_version:app.frozen_application_version};
  const valid = matches(frozen,app) && String(app.expires_at) > at;
  result.set(app.id,{id:String(app.offer_id),version:Number(app.offer_version),status:app.offer_status as OfferActionSummary['status'],
   issuerUsername:String(app.issuer_username),updatedAt:String(app.updated_at),needsRevision:!valid && ['draft','pending_owner','approved'].includes(String(app.offer_status)),
   ...offerPermissions(scope,frozen,readable.get(app.id) === true,valid,sendStageAllowed(app,parse<ApprovedOfferSource>(app.offer_source)),app.status==='active')});
 }
 return result;
}
async function view(db:D1Database,row:Row,scope:TenantScope,app:App,latest=true):Promise<OfferDeliveryView>{
 const canAct=await canExecuteApplication(db,actor(scope),app.id),source=parse<ApprovedOfferSource>(row.source_json),values=parseOfferValues(row.values_json),valid=matches(row,app)&&String(row.expires_at)>new Date().toISOString();
 return {deliveryMode:row.delivery_mode==='offline_recorded'?'offline_recorded':'feishu_native',offlineEvidenceDocId:String(row.offline_evidence_doc_id??''),id:String(row.id),applicationId:String(row.application_id),version:Number(row.version),status:row.status as OfferDeliveryView['status'],templateKind:row.template_kind as TemplateKind,
  candidateName:values.candidateName??'',candidateEmail:values.candidateEmail??'',values,manualFields:Object.keys(parse<Partial<Record<FieldKey,string>>>(row.manual_json)) as FieldKey[],paragraphs:parse<string[]>(row.paragraphs_json),documentBase64:String(row.document_base64),filename:String(row.filename),documentHash:String(row.document_hash),templateVersion:String(row.template_version),
  approvalBasis:row.approval_basis === 'feishu_final_document' ? 'feishu_final_document':'platform_owner',
  source:{approvalCode:source.approvalCode,instanceCode:source.instanceCode,approvedAt:source.approvedAt,sourceHash:source.sourceHash},issuerUsername:String(row.issuer_username),...offerPermissions(scope,row,canAct,valid,sendStageAllowed(app,source),latest && app.status==='active'),
  sentAt:String(row.sent_at),respondedAt:String(row.responded_at),expiresAt:String(row.expires_at),ownerComment:String(row.owner_comment),...(row.delivery_mode==='offline_recorded'?{}:!valid?{invalidReason:['sent','accepted','declined'].includes(String(row.status))?'通知书记录已保留；候选人资料或招聘流程已变化，或回复期限已过，请核对当前流程。':'候选人资料已变化或回复期限已过，请重新准备并审批。'}:row.status==='approved'&&!sendStageAllowed(app,source)?{invalidReason:'当前申请已不在可发送通知书的面试、OFFER 或独立发起阶段，请核对招聘流程。'}:row.status==='sent'&&['interview','interview_passed','new'].includes(app.current_stage)?{invalidReason:'邮件已发送，招聘阶段尚未同步，请核对当前流程；候选人回签时会再次校验。'}:{})};
}

/** 仅允许原生通知书的交付事实推进版本一致且仍有效的应聘记录。 */
function offerStageSync(db:D1Database,row:Row,from:'new'|'interview'|'interview_passed'|'offer',to:'offer'|'accepted',actorUsername:string,time:string):D1PreparedStatement[]{
 const group=String(row.account_group_id),offerId=String(row.id),applicationId=String(row.application_id),eventId=crypto.randomUUID();
 const eventKey=`native-offer:${offerId}:${to}`,reason=to==='offer'?'录用通知书邮件已确认发送':'候选人已回签接受录用通知书';
 const evidence=JSON.stringify({offerDeliveryId:offerId,documentHash:row.document_hash});
 const eligible=`EXISTS(SELECT 1 FROM recruitment_offer_deliveries o
 JOIN recruitment_applications a ON a.account_group_id=o.account_group_id AND a.id=o.application_id
 JOIN recruitment_candidates c ON c.account_group_id=o.account_group_id AND c.id=o.candidate_id
 JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
 JOIN account_groups g ON g.id=o.account_group_id AND g.status='active'
 WHERE o.account_group_id=? AND o.id=? AND o.status IN('sent','accepted','declined') AND o.sent_at<>''
 AND o.approved_at<>'' AND o.approved_document_hash=o.document_hash
 AND a.current_stage=? AND a.status='active' AND a.version=o.application_version${from==='offer'?`+${nativeProgressCount('offer')}`:''} AND a.candidate_id=o.candidate_id
 AND c.version=o.candidate_version AND a.deleted_at='' AND c.deleted_at='' AND r.deleted_at=''
 ${from==='new'?`AND a.source='standalone_offer' AND r.status='offer_standalone'
 AND a.id='ASO-'||json_extract(r.job_profile_payload,'$.standaloneOffer.key') AND c.id=COALESCE(json_extract(r.job_profile_payload,'$.standaloneOffer.reusedCandidateId'),'CSO-'||json_extract(r.job_profile_payload,'$.standaloneOffer.key')) AND r.id='RSO-'||json_extract(r.job_profile_payload,'$.standaloneOffer.key')
 AND a.legacy_id='standalone-offer:'||json_extract(r.job_profile_payload,'$.standaloneOffer.key') AND (c.legacy_id=a.legacy_id OR c.id=json_extract(r.job_profile_payload,'$.standaloneOffer.reusedCandidateId')) AND r.legacy_id=a.legacy_id
 AND ${(['groupId','tenantKey','appId','approvalCode','instanceCode','sourceHash'] as const).map(key=>`json_extract(r.job_profile_payload,'$.standaloneOffer.${key}')=json_extract(o.source_json,'$.${key}')`).join(' AND ')}`:''}
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs d WHERE d.target_group_id=o.account_group_id))`;
 const eventExists='EXISTS(SELECT 1 FROM recruitment_stage_events WHERE account_group_id=? AND id=?)';
 return [
  db.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
   SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${eligible}`).bind(group,eventId,applicationId,from,to,reason,evidence,actorUsername,eventKey,time,group,offerId,from),
  tenantTransactionCheck(db,`NOT (${eligible}) OR ${eventExists}`,group,offerId,from,group,eventId),
  db.prepare(`UPDATE recruitment_applications SET current_stage=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND ${eventExists}`).bind(to,time,group,applicationId,group,eventId),
  tenantTransactionCheck(db,`NOT ${eventExists} OR changes()=1`,group,eventId),
  db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
   SELECT ?,?,?,'native_offer_stage_sync','application',?,json_object('stage',?,'version',version-1),json_object('stage',?,'version',version),?,? FROM recruitment_applications WHERE account_group_id=? AND id=? AND ${eventExists}`)
   .bind(group,`${eventId}:audit`,actorUsername,applicationId,from,to,JSON.stringify({offerDeliveryId:offerId,eventId}),time,group,applicationId,group,eventId),
  tenantTransactionCheck(db,`NOT ${eventExists} OR changes()=1`,group,eventId),
 ];
}
export async function listOfferDeliveries(db:D1Database,scope:TenantScope,applicationId:string):Promise<OfferDeliveryView[]>{const app=await application(db,scope,applicationId,true);const rows=await db.prepare(`SELECT ${offerRowProjection} FROM recruitment_offer_deliveries o WHERE o.account_group_id=? AND o.application_id=? ORDER BY o.created_at DESC,o.rowid DESC LIMIT 30`).bind(scope.accountGroupId,applicationId).all<Row>();return Promise.all(rows.results.map((row,index)=>view(db,row,scope,app,index===0)));}
export async function findOfferSources(db:D1Database,scope:TenantScope,applicationId:string){
 const app=await application(db,scope,applicationId),config=feishuConfig(),approvalCode=getRuntimeEnv('FEISHU_OFFER_APPROVAL_CODE')?.trim();
 if(!config||!approvalCode)throw new DomainError({code:'OFFER_PREPARATION_NOT_CONFIGURED',status:503,publicMessage:'尚未配置飞书录用审批连接。',reasonCode:'offer_config_missing'});
 if(!app.name||!app.phone)throw new DomainError({code:'OFFER_CANDIDATE_IDENTITY_REQUIRED',status:409,publicMessage:'请先补充候选人姓名和联系电话，用于匹配录用审批。',reasonCode:'offer_identity_missing'});
 const result=await findApprovedOfferSources({config,currentScope:scope,approvalCode,candidateName:app.name,candidatePhone:app.phone, widgets:await resolveFeishuOfferWidgetMap(db,scope.accountGroupId)});
 const current=await application(db,scope,applicationId);if(current.candidate_id!==app.candidate_id||current.candidate_version!==app.candidate_version)throw conflict();return result;
}
function contract(source:ApprovedOfferSource,app:App,kind:TemplateKind,manual:Partial<Record<FieldKey,string>>,widgets:FeishuOfferWidgetMap){
 const {candidatePhone:phoneId,...ids}=widgets;
 const byId=new Map(source.fields.map(field=>[field.id,field.value]));
 const recordedPhone=byId.get(phoneId), candidatePhone=normalizeOfferPhone(app.phone), verifiedPhone=normalizeOfferPhone(recordedPhone);
 const boundCandidate=source.candidateRecordId===app.candidate_id || standaloneSourceMatches(app,source);
 const providedName=byId.get(ids.candidateName), providedJob=byId.get(ids.positionTitle);
 const boundPosition=Boolean(source.positionRecordId && source.positionRecordId===app.position_id) || standaloneSourceMatches(app,source);
 const validCandidate=source.status==='APPROVED' && (providedName==null || providedName==='' ? boundCandidate : providedName===app.name)
   && source.candidateRecordId!==null && (!source.candidateRecordId || source.candidateRecordId===app.candidate_id)
   && (recordedPhone==null || recordedPhone==='' ? boundCandidate : Boolean(candidatePhone && candidatePhone===verifiedPhone));
 if(!validCandidate)throw new DomainError({code:'OFFER_SOURCE_CANDIDATE_MISMATCH',status:409,publicMessage:'录用审批状态或候选人姓名、电话与当前申请不符，请核对候选人资料后重新选择已通过的审批。',reasonCode:'offer_source_candidate_mismatch'});
 if(Object.keys(manual).some(key=>!OFFER_FIELD_KEYS.includes(key as FieldKey)||['candidateName','positionTitle'].includes(key)))throw expectedHttpError('invalid_request');
 if(kind==='campus'&&manual.salaryMonths!==undefined&&manual.salaryMonths!=='12')throw expectedHttpError('invalid_request');
 const values:Partial<Record<FieldKey,unknown>>={};for(const [key,id] of Object.entries(ids))values[key as FieldKey]=byId.get(id);
 if(boundCandidate && !providedName) values.candidateName=app.name;
 if(boundPosition && !providedJob) values.positionTitle=app.position_title;
 values.department=offerDepartmentValue(source.fields.find(field=>field.id===ids.department)) || (boundPosition ? app.department : undefined);
 Object.assign(values,manual);if(kind==='campus')values.salaryMonths='12';else {values.probationMonths??='3';for(const key of ['probationMonthly','regularMonthly','salaryMonths'] as const)delete values[key];}
 const mapping=Object.fromEntries(OFFER_FIELD_KEYS.map(key=>[key,values[key]!==undefined?key:''])) as OfferFieldMapping;
 if(kind==='campus')for(const key of ['probationMonths','probationBase','probationPerformance','regularBase','regularPerformance'] as const)mapping[key]='';
 try{return buildOfferContract({templateKind:kind,mapping,fields:OFFER_FIELD_KEYS.map(key=>({id:key,name:key,type:'input',value:values[key]}))});}
 catch(error){if(error instanceof OfferContractValidationError)throw new DomainError({code:'OFFER_FIELDS_INVALID',status:400,publicMessage:`请核对以下字段的内容、格式或薪资合计：${error.missingFields.map(key=>OFFER_FIELD_LABELS[key]).join('、')}。`,reasonCode:'offer_fields_invalid'});throw error;}
}
export async function executeOfferDelivery(db:D1Database,scope:TenantScope,input:OfferDeliveryInput,configured?:OfferDeliveryDependencies):Promise<OfferDeliveryView>{
 const deps=configured??defaults(),time=(deps.now?.()??new Date()).toISOString(),auth=await recruitmentAuthorizationSnapshot(db,scope),app=await application(db,scope,input.applicationId);
 const handoverReason=input.handoverReason===undefined?undefined:validText(input.handoverReason,1000);
 const checks=[recruitmentAuthorizationCheck(db,scope,auth),appCheck(db,scope,app)];
 if(['prepare','send','record_offline'].includes(input.action)){
  const subject={candidateId:app.candidate_id,email:app.email,phone:app.phone};
  await assertTalentContactAllowed(db,scope,subject);
  checks.push(talentContactAllowedCheck(db,scope,subject));
 }
 if(input.action==='record_offline'){
  const id=await recordOfflineOffer(db,scope,app,input,time,checks);
  return view(db,await rowFor(db,scope,id),scope,await application(db,scope,app.id));
 }
 if(input.action==='prepare'){
  if(input.templateKind!=='social'&&input.templateKind!=='campus')throw expectedHttpError('invalid_request');
  if(typeof input.replyExpiresAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(input.replyExpiresAt)||!Number.isFinite(Date.parse(input.replyExpiresAt))){
   throw new DomainError({code:'OFFER_EXPIRY_INVALID',status:400,publicMessage:'候选人回复截止时间格式无效，请重新选择有效的日期和时间。',reasonCode:'offer_expiry_invalid'});
  }
  const [year,month,day]=input.replyExpiresAt.slice(0,10).split('-').map(Number);
  if(new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10)!==input.replyExpiresAt.slice(0,10)){
   throw new DomainError({code:'OFFER_EXPIRY_INVALID',status:400,publicMessage:'候选人回复截止时间格式无效，请重新选择有效的日期和时间。',reasonCode:'offer_expiry_invalid'});
  }
  if(Date.parse(input.replyExpiresAt)<=Date.parse(time)){
   throw new DomainError({code:'OFFER_EXPIRY_PAST',status:400,publicMessage:'候选人回复截止时间必须晚于当前时间，请改选稍后的日期和时间。',reasonCode:'offer_expiry_past'});
  }
  const expiry=new Date(input.replyExpiresAt).toISOString();
  if(!input.manualValues||typeof input.manualValues!=='object'||Array.isArray(input.manualValues))throw expectedHttpError('invalid_request');
  const old=await db.prepare("SELECT * FROM recruitment_offer_deliveries WHERE account_group_id=? AND application_id=? AND status NOT IN('revoked','rejected','declined')").bind(scope.accountGroupId,app.id).first<Row>();
  const previous=old ?? await db.prepare("SELECT issuer_user_id,status FROM recruitment_offer_deliveries WHERE account_group_id=? AND application_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1").bind(scope.accountGroupId,app.id).first<Row>();
  if(previous && (old || previous.status==='declined') && !canOperateOffer(scope,previous.issuer_user_id))throw expectedHttpError('access_denied');
  if(previous?.status==='declined' && app.status!=='active')throw conflict();
  if(old&&(!['draft','pending_owner','approved'].includes(String(old.status))||old.id!==input.offerId||old.version!==input.expectedVersion))throw new DomainError({code:'OFFER_VERSION_CONFLICT',status:409,publicMessage:'已有通知书的版本或发送状态已变化，请刷新记录并核对最新版本后操作。',reasonCode:'offer_version_conflict'});
  const source=await deps.source(scope,validText(input.instanceCode,200));
  if(source.groupId!==scope.accountGroupId)throw expectedHttpError('access_denied');
  if(app.source==='standalone_offer'&&(storedStandaloneOfferBinding(app)?.key!==(await standaloneOfferBinding(source)).key||!standaloneSourceMatches(app,source)))throw new DomainError({code:'OFFER_SOURCE_BINDING_CHANGED',status:409,publicMessage:'独立发起时关联的录用审批已变化，请核对审批变更，并联系站点负责人处理现有关联后再准备通知书。',reasonCode:'offer_source_binding_changed'});
  const widgets=await resolveFeishuOfferWidgetMap(db,scope.accountGroupId);
  const offer=contract(source,app,input.templateKind,input.manualValues,widgets),valuesJson=serializeOfferValues(offer.values);
  const rendered=await deps.render({templateKind:input.templateKind,values:offer.values,issuedAt:time}),sender=await deps.sender(db,scope,JSON.stringify(scope));
  await assertTalentContactAllowed(db,scope,{candidateId:app.candidate_id,phone:app.phone,email:offer.values.candidateEmail});
  checks.push(talentContactAllowedCheck(db,scope,{candidateId:app.candidate_id,phone:app.phone,email:offer.values.candidateEmail}));
  const proof = await proofForApplication(db,scope,app,source,input.templateKind,offer.values,rendered,time,deps,checks,widgets);
  const id=crypto.randomUUID(),statements:D1PreparedStatement[]=[];
  if(old)statements.push(db.prepare("UPDATE recruitment_offer_deliveries SET status='revoked',version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND status IN('draft','pending_owner','approved')").bind(time,scope.accountGroupId,old.id,old.version));
  else checks.push(tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries WHERE account_group_id=? AND application_id=? AND status NOT IN('revoked','rejected','declined'))",scope.accountGroupId,app.id));
  statements.push(db.prepare(`INSERT INTO recruitment_offer_deliveries(account_group_id,id,application_id,candidate_id,application_version,candidate_version,status,template_kind,issuer_user_id,issuer_username,issuer_scope_json,source_json,source_hash,manual_json,values_json,document_base64,document_hash,template_hash,template_version,filename,paragraphs_json,mail_snapshot_json,expires_at,created_at,updated_at,approval_basis,approval_proof_json,approved_document_hash,approved_at)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(scope.accountGroupId,id,app.id,app.candidate_id,app.version,app.candidate_version,proof ? 'approved' : 'draft',input.templateKind,scope.actorUserId,scope.actorUsername,JSON.stringify(scope),JSON.stringify(source),source.sourceHash,JSON.stringify(input.manualValues),valuesJson,encode(rendered.bytes),rendered.documentHash,rendered.templateHash,rendered.templateVersion,rendered.filename,JSON.stringify(rendered.paragraphs),JSON.stringify(sender.snapshot),expiry,time,time,proof ? 'feishu_final_document':'platform_owner',JSON.stringify(proof ?? {}),proof?.documentHash ?? '',proof?.approvedAt ?? ''),audit(db,scope.accountGroupId,scope.actorUsername,id,proof ? 'reuse_feishu_final_approval' : 'prepare_offer_delivery',time,{handoverReason}));
  const requiredChanges=statements.map((_,i)=>i);
  const invalidation=await prepareOfferSummaryInvalidation(db,scope,old ? String(old.issuer_username) : undefined);
  await runTenantTransaction(db,scope,[...statements,invalidation],{requiredChanges,checks:[...checks,sender.check]});return view(db,await rowFor(db,scope,id),scope,app);
 }
 const row=await rowFor(db,scope,validText(input.offerId));
 if(row.application_id!==app.id)throw expectedHttpError('resource_not_found');
 if(!Number.isInteger(input.expectedVersion)||row.version!==input.expectedVersion)throw conflict();
 const revisionOk=matches(row,app)&&String(row.expires_at)>time;
 if(['submit','send','revoke'].includes(input.action) && !canOperateOffer(scope,row.issuer_user_id))throw expectedHttpError('access_denied');
 if(input.action==='send')return send(db,scope,input,row,app,deps,checks,time,revisionOk,handoverReason);
 let next:string;
 if(input.action==='approve'||input.action==='reject'){
  if(scope.platformRole!=='platform_owner')throw expectedHttpError('access_denied');
  if(row.status!=='pending_owner'||!revisionOk)throw conflict();next=input.action==='approve'?'approved':'rejected';
 }else if(input.action==='submit'){
  if(row.status!=='draft'||!revisionOk)throw conflict();next='pending_owner';
 }else if(input.action==='revoke'){
  if(!['draft','pending_owner','approved','rejected','sent','sending','uncertain'].includes(String(row.status)))throw conflict();
  next='revoked';
 }else throw expectedHttpError('invalid_request');
 const comment=input.comment===undefined?'':validText(input.comment,1000);
 if((next==='rejected'||['sending','uncertain'].includes(String(row.status)))&&!comment)throw expectedHttpError('invalid_request');
 const values=parseOfferValues(row.values_json);
 const updateStmt=db.prepare(`UPDATE recruitment_offer_deliveries SET status=?,version=version+1,updated_at=?,owner_scope_json=CASE WHEN ?='approved' THEN ? ELSE owner_scope_json END,approved_document_hash=CASE WHEN ?='approved' THEN document_hash ELSE approved_document_hash END,approved_at=CASE WHEN ?='approved' THEN ? ELSE approved_at END,owner_comment=CASE WHEN ? IN('approved','rejected') THEN ? ELSE owner_comment END WHERE account_group_id=? AND id=? AND version=? AND status=?`).bind(next,time,next,JSON.stringify(scope),next,next,time,next,comment,scope.accountGroupId,row.id,row.version,row.status);
 const auditStmt=audit(db,scope.accountGroupId,scope.actorUsername,String(row.id),`${input.action}_offer_delivery`,time,{handoverReason});
 const nextVersion=Number(row.version)+1;
 if(input.action==='submit'||input.action==='approve'||input.action==='reject'){
  const event=input.action==='submit'?'submitted':input.action==='approve'?'approved':'rejected';
  const notices=await prepareOfferDeliveryNotificationStatements(db,scope,{
   event,
   offerId:String(row.id),
   offerVersion:nextVersion,
   applicationId:app.id,
   candidateName:values.candidateName||app.name,
   positionTitle:values.positionTitle||app.position_title,
   companyName:values.companyName||'',
   expiresAt:String(row.expires_at),
   issuerUsername:String(row.issuer_username),
   comment,
   at:time,
  });
  const required=[0,1,...notices.messageStatements.map((_,index)=>index+2)];
  await runTenantTransaction(db,scope,[updateStmt,auditStmt,...notices.messageStatements,notices.invalidation],{requiredChanges:required,checks});
 }else{
  const invalidation=await prepareOfferSummaryInvalidation(db,scope,String(row.issuer_username));
  await runTenantTransaction(db,scope,[updateStmt,auditStmt,invalidation],{requiredChanges:[0,1],checks});
 }
 return view(db,await rowFor(db,scope,String(row.id)),scope,app);
}
async function send(db:D1Database,scope:TenantScope,input:OfferDeliveryInput,row:Row,app:App,deps:OfferDeliveryDependencies,checks:D1PreparedStatement[],time:string,valid:boolean,handoverReason?:string){
 if(row.status!=='approved'||!valid||!sendStageAllowed(app,parse<ApprovedOfferSource>(row.source_json))||row.approved_document_hash!==row.document_hash)throw conflict();
 if(row.approval_basis !== 'feishu_final_document') {
   const owner=parse<TenantScope>(row.owner_scope_json);
   const liveOwner=await revalidateTenantScope(db,owner);
   if(liveOwner.platformRole!=='platform_owner'||liveOwner.accountGroupId!==scope.accountGroupId)throw expectedHttpError('access_denied');
   const ownerGuard=tenantMutationGuard(owner);
   checks.push(tenantTransactionCheck(db,ownerGuard.sql,...ownerGuard.bindings));
 }
 const old=parse<ApprovedOfferSource>(row.source_json);
 let latest:ApprovedOfferSource;
 try {latest=await deps.source(scope,old.instanceCode);} catch(error){if(row.approval_basis==='feishu_final_document')throw unverifiedApproval();throw error;}
 if(latest.sourceHash!==row.source_hash||latest.status!=='APPROVED'||latest.groupId!==scope.accountGroupId||latest.groupId!==old.groupId||latest.approvalCode!==old.approvalCode||latest.instanceCode!==old.instanceCode||latest.appId!==old.appId||latest.tenantKey!==old.tenantKey)throw row.approval_basis==='feishu_final_document' ? unverifiedApproval() : conflict();
 const originalIssuer=row.issuer_user_id===scope.actorUserId;
 const sender=await deps.sender(db,scope,originalIssuer?String(row.issuer_scope_json):undefined);
 if(sender.snapshot.ownerUsername.toLowerCase()!==scope.actorUsername.toLowerCase())throw expectedHttpError('access_denied');
 if(originalIssuer && JSON.stringify(sender.snapshot)!==row.mail_snapshot_json)throw conflict();
 const values=parseOfferValues(row.values_json),rendered=await deps.render({templateKind:row.template_kind as TemplateKind,values,issuedAt:String(row.created_at),templateVersion:String(row.template_version)});
 if(rendered.documentHash!==row.document_hash||rendered.templateHash!==row.template_hash||rendered.templateVersion!==row.template_version)throw conflict();
 if(row.approval_basis === 'feishu_final_document') {
   const stored=parse<OfferApprovalProof>(row.approval_proof_json);
   const proof=await proofForApplication(db,scope,app,latest,row.template_kind as TemplateKind,values,rendered,time,deps,checks,await resolveFeishuOfferWidgetMap(db,scope.accountGroupId));
   if(!proof || proof.fieldId !== stored.fieldId || proof.sourceHash !== stored.sourceHash || proof.documentHash !== stored.documentHash
      || proof.instanceCode !== stored.instanceCode || proof.approvalCode !== stored.approvalCode || proof.approvedAt !== stored.approvedAt) throw unverifiedApproval();
 }
 let origin:URL;try{origin=new URL(deps.origin);}catch{throw conflict();}if(origin.protocol!=='https:'||origin.origin!==deps.origin)throw conflict();
 const token=encode(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 const tokenHash=await sha(token),attempt=crypto.randomUUID();
 await assertTalentContactAllowed(db,scope,{candidateId:app.candidate_id,phone:app.phone,email:values.candidateEmail});
  checks.push(talentContactAllowedCheck(db,scope,{candidateId:app.candidate_id,phone:app.phone,email:values.candidateEmail}));
 const sendInvalidation=await prepareOfferSummaryInvalidation(db,scope,String(row.issuer_username));
 await runTenantTransaction(db,scope,[db.prepare("UPDATE recruitment_offer_deliveries SET status='sending',version=version+1,updated_at=?,token_hash=?,attempt_id=? WHERE account_group_id=? AND id=? AND version=? AND status='approved' AND expires_at>?").bind(time,tokenHash,attempt,scope.accountGroupId,row.id,input.expectedVersion,time),audit(db,scope.accountGroupId,scope.actorUsername,String(row.id),'claim_offer_send',time,{handoverReason,sender:sender.snapshot}),sendInvalidation],{requiredChanges:[0,1],checks:[...checks,sender.check]});
 const link=`${deps.origin}/candidate/offer#${token}`;
 const text=`您好，请查收 ${values.companyName} 的录用通知书附件。请在 ${row.expires_at} 前打开链接，核对后选择接受或拒绝：${link}`;
 let outcome:'sent'|'uncertain'='uncertain',messageId='';
 const escapedCompany=(values.companyName??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
 try{const result=await sender.send({to:values.candidateEmail!,subject:`${values.companyName} · 录用通知书`,text,html:`<p>请查收 ${escapedCompany} 的录用通知书附件。</p><p>回复截止：${row.expires_at}</p><p><a href="${link}">查看并回复录用通知</a></p>`,attachment:{filename:String(row.filename),bytes:decode(String(row.document_base64))}});if(result.status==='sent'){outcome='sent';messageId=result.messageId;}}catch{/* Keep an ambiguous transport outcome blocked from retry. */}
 const finished=(deps.now?.()??new Date()).toISOString();
 // 已授权的 SMTP 发送须结算结果，即使发送期间发件人权限被撤销。
 await db.batch([db.prepare("UPDATE recruitment_offer_deliveries SET status=?,smtp_message_id=?,sent_at=?,updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND status='sending' AND attempt_id=?").bind(outcome,messageId,outcome==='sent'?finished:'',finished,scope.accountGroupId,row.id,attempt),tenantTransactionCheck(db,'changes()=1'),audit(db,scope.accountGroupId,'system:offer-delivery',String(row.id),`offer_send_${outcome}`,finished),tenantTransactionCheck(db,'changes()=1')]);
 // 邮件服务器接收邮件后，保留已发送状态。
 // 候选人回签时，可在一个事务中同步仍有效的历史快照。
 if(outcome==='sent')try{await db.batch(offerStageSync(db,row,app.current_stage==='new'?'new':app.current_stage==='interview_passed'?'interview_passed':'interview','offer','system:offer-delivery',finished));}catch{/* 保留已发状态和可用的回签令牌。 */}
 const currentApp=await application(db,scope,app.id);
 return view(db,await rowFor(db,scope,String(row.id)),scope,currentApp);
}
async function publicRow(db:D1Database,token:string){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))throw expectedHttpError('resource_not_found');
 const row=await db.prepare("SELECT o.* FROM recruitment_offer_deliveries o JOIN account_groups g ON g.id=o.account_group_id AND g.status='active' JOIN recruitment_applications a ON a.account_group_id=o.account_group_id AND a.id=o.application_id AND a.deleted_at='' JOIN recruitment_candidates c ON c.account_group_id=o.account_group_id AND c.id=o.candidate_id AND c.deleted_at='' WHERE o.token_hash=? AND o.status IN('sent','accepted','declined') AND o.expires_at>? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs d WHERE d.target_group_id=o.account_group_id)").bind(await sha(token),new Date().toISOString()).first<Row>();
 if(!row)throw expectedHttpError('resource_not_found');return row;
}
function publicView(row:Row):PublicOfferView{const values=parseOfferValues(row.values_json);return {companyName:values.companyName??'',candidateName:values.candidateName??'',positionTitle:values.positionTitle??'',reportAt:values.reportAt??'',status:row.status as PublicOfferView['status'],expiresAt:String(row.expires_at)};}
export async function viewPublicOffer(db:D1Database,token:string):Promise<PublicOfferView>{return publicView(await publicRow(db,token));}
export async function respondPublicOffer(db:D1Database,input:{token:string;decision:'accepted'|'declined';confirm:boolean}):Promise<PublicOfferView>{
 if(input.confirm!==true||!['accepted','declined'].includes(input.decision))throw expectedHttpError('invalid_request');
 const row=await publicRow(db,input.token);if(row.status===input.decision)return publicView(row);if(row.status!=='sent')throw conflict();
 parseOfferValues(row.values_json);
 const time=new Date().toISOString();
 const replyEvents=input.decision==='accepted' ? offerStageSync(db,row,'offer','accepted','public:offer-response',time) : [
  db.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
   SELECT account_group_id,?,id,current_stage,current_stage,'候选人已拒绝录用通知书',?,'public:offer-response',?,?
   FROM recruitment_applications WHERE account_group_id=? AND id=? AND deleted_at=''`)
   .bind(crypto.randomUUID(),JSON.stringify({offerDeliveryId:row.id,documentHash:row.document_hash}),`native-offer:${row.id}:declined`,time,row.account_group_id,row.application_id),
  tenantTransactionCheck(db,'changes()=1'),
 ];
 const dispatchEvents=(['new','interview','interview_passed'] as const).flatMap(from=>offerStageSync(db,row,from,'offer','system:offer-delivery',String(row.sent_at)));
 try{await db.batch([tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)",row.account_group_id,row.account_group_id),tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id WHERE a.account_group_id=? AND a.id=? AND c.id=? AND a.deleted_at='' AND c.deleted_at='')",row.account_group_id,row.application_id,row.candidate_id),db.prepare("UPDATE recruitment_offer_deliveries SET status=?,responded_at=?,updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND status='sent' AND version=? AND expires_at>?").bind(input.decision,time,time,row.account_group_id,row.id,row.version,time),tenantTransactionCheck(db,'changes()=1'),audit(db,String(row.account_group_id),'public:offer-response',String(row.id),`offer_${input.decision}`,time),tenantTransactionCheck(db,'changes()=1'),...dispatchEvents,...replyEvents]);}catch{const current=await publicRow(db,input.token);if(current.status===input.decision)return publicView(current);throw conflict();}
 return publicView(await publicRow(db,input.token));
}
