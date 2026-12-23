import type { OfferDeliveryInput } from '../../lib/recruitmentOffer/delivery';
import { inspectFile } from '../../lib/server/filePolicy';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { serializeOfferValues } from '../../lib/validation/runtimeSchemas';
import type { TenantScope } from '../accountGroupTypes';
import { storedObjectBelongsToGroup } from '../fileCompensations';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';

type Application = {id:string;candidate_id:string;name:string;email:string;position_title:string;version:number;candidate_version:number;current_stage:string;status:string};
export async function recordOfflineOffer(db:D1Database,scope:TenantScope,app:Application,input:OfferDeliveryInput,at:string,checks:D1PreparedStatement[]) {
  const {status,probationMonths,probationMonthly,regularMonthly,reportAt,offlineEvidenceDocId}=input;
  if ((status!=='sent' && status!=='accepted') || !Number.isInteger(probationMonths) || probationMonths!<1 || probationMonths!>12 ||
    ![probationMonthly,regularMonthly].every(value=>typeof value==='number' && Number.isFinite(value) && value>0) ||
    typeof reportAt!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(reportAt) || !Number.isFinite(Date.parse(reportAt)) ||
    new Date(reportAt).toISOString().slice(0,10)!==reportAt || typeof offlineEvidenceDocId!=='string' || !offlineEvidenceDocId.trim()) throw expectedHttpError('invalid_request');
  if(app.status!=='active' || !['interview','interview_passed','offer','accepted'].includes(app.current_stage)
    || (app.current_stage==='accepted' && status!=='accepted')) throw expectedHttpError('state_conflict');
  const group=scope.accountGroupId;
  const evidence=`FROM recruitment_documents WHERE account_group_id=? AND id=? AND deleted_at='' AND size>0
    AND ((entity_type='application' AND entity_id=?) OR (entity_type='candidate' AND entity_id=?)) AND document_type<>'resume'`;
  const args=[group,offlineEvidenceDocId,app.id,app.candidate_id];
  const doc=await db.prepare(`SELECT object_key,original_name,content_type,size,version ${evidence}`).bind(...args).first<{object_key:string;original_name:string;content_type:string;size:number;version:number}>();
  if(!doc || !storedObjectBelongsToGroup(group,doc.object_key))throw expectedHttpError('resource_not_found');
  const inspected=inspectFile({profile:'recruitment',filename:doc.original_name,size:doc.size});
  if(inspected.contentType!==doc.content_type)throw expectedHttpError('invalid_request');
  checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 ${evidence} AND version=? AND object_key=?)`,...args,doc.version,doc.object_key));
  const active=`FROM recruitment_offer_deliveries WHERE account_group_id=? AND application_id=? AND status NOT IN('revoked','rejected','declined')`;
  const previous=await db.prepare(`SELECT id,delivery_mode,status,version,values_json,offline_evidence_doc_id ${active}`).bind(group,app.id)
    .first<{id:string;delivery_mode:string;status:string;version:number;values_json:string;offline_evidence_doc_id:string}>();
  const values=serializeOfferValues({candidateName:app.name,candidateEmail:app.email,positionTitle:app.position_title,reportAt,probationMonths:String(probationMonths),probationMonthly:String(probationMonthly),regularMonthly:String(regularMonthly)});
  const id=previous?.id??crypto.randomUUID();
  const writes:D1PreparedStatement[]=[];
  if(previous){
    if(previous.delivery_mode!=='offline_recorded' || previous.status!=='sent' || status!=='accepted' || input.offerId!==id || input.expectedVersion!==previous.version ||
      previous.values_json!==values || offlineEvidenceDocId!==previous.offline_evidence_doc_id)throw expectedHttpError('state_conflict');
    writes.push(db.prepare("UPDATE recruitment_offer_deliveries SET status='accepted',responded_at=?,updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND version=? AND status='sent'").bind(at,at,group,id,previous.version));
  }else{
    checks.push(tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 ${active})`,group,app.id));
    writes.push(db.prepare(`INSERT INTO recruitment_offer_deliveries(account_group_id,id,application_id,candidate_id,application_version,candidate_version,status,
      template_kind,issuer_user_id,issuer_username,issuer_scope_json,source_json,source_hash,manual_json,values_json,document_base64,document_hash,
      template_hash,template_version,filename,paragraphs_json,mail_snapshot_json,expires_at,created_at,updated_at,sent_at,responded_at,delivery_mode,offline_evidence_doc_id)
      VALUES(?,?,?,?,?,?,?,'social',?,?,?,'{}','','{}',?,'','','','',?,'[]','{}','',?,?,?,?,'offline_recorded',?)`)
      .bind(group,id,app.id,app.candidate_id,app.version,app.candidate_version,status,scope.actorUserId,scope.actorUsername,JSON.stringify(scope),values,doc.original_name,at,at,at,status==='accepted'?at:'',offlineEvidenceDocId));
  }
  const target=status==='sent'?'offer':'accepted';
  if(target!==app.current_stage){
    writes.push(db.prepare("UPDATE recruitment_applications SET current_stage=?,updated_at=?,version=version+1 WHERE account_group_id=? AND id=? AND version=?").bind(target,at,group,app.id,app.version),
      db.prepare(`INSERT INTO recruitment_stage_events(account_group_id,id,application_id,from_stage,to_stage,reason,evidence,actor_username,idempotency_key,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(group,crypto.randomUUID(),app.id,app.current_stage,target,status==='sent'?'线下通知书已发出':'候选人已线下接受通知书',offlineEvidenceDocId,scope.actorUsername,`offline-offer:${id}:${target}`,at));
  }
  writes.push(db.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
    VALUES(?,?,?,'record_offline_offer','offer-delivery',?,'{}',?,'{}',?)`).bind(group,crypto.randomUUID(),scope.actorUsername,id,JSON.stringify({applicationId:app.id,offlineEvidenceDocId,status}),at));
  await runTenantTransaction(db,scope,writes,{checks,requiredChanges:writes.map((_,i)=>i)});
  return id;
}
