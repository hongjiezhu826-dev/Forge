import type { RecruitmentActor } from './types';
import { canAccessApplication, resolveRecruitmentScope } from './policy';
import { recruitmentTenant } from './tenancy';
import { mailAnalysisReport } from '../../lib/recruitment/mailAnalysisReport';
import { mailReportRows } from './mailReportRows';
import {mailInboxReadPredicate} from "./mailTenancy";

type App = { id:string; requisition_id:string; business_unit:string; department:string; created_by:string; hrbp_username:string; status:string };
type Saved = { id:string; at:string; version:number; analysis_payload:string; job_title:string; created_by:string; model:string;
  file_name:string; received_at:string };

/** Read original mail reports in place. Importing a second resume or changing the candidate's current job never overwrites them. */
export async function readMailAnalysisHistory(db:D1Database, actor:RecruitmentActor, ownerType:'candidate'|'application',
  ownerId:string, before:{at:string;id:string}|null, limit:number) {
  const tenant=await recruitmentTenant(db,actor), group=tenant.accountGroupId;
  if(!Number.isSafeInteger(limit)||limit<1||actor.role==='visitor')return [];
  const scope=await resolveRecruitmentScope(db,actor);
  const candidate=await db.prepare(`SELECT c.id,c.owner_username FROM recruitment_candidates c
    WHERE c.account_group_id=? AND c.deleted_at='' AND c.id=${ownerType==='candidate' ? '?' :
      "(SELECT candidate_id FROM recruitment_applications WHERE account_group_id=c.account_group_id AND id=? AND deleted_at='')"}`)
    .bind(group,ownerId).first<{id:string;owner_username:string}>();
  if(!candidate)return [];
  const apps=(await db.prepare(`SELECT a.id,a.requisition_id,r.business_unit,r.department,r.created_by,r.hrbp_username,r.status
    FROM recruitment_applications a JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id
    WHERE a.account_group_id=? AND a.candidate_id=? AND a.deleted_at='' AND r.deleted_at=''`).bind(group,candidate.id).all<App>()).results;
  const allowed=apps.filter(a=>canAccessApplication(scope,{id:a.id,requisition:{id:a.requisition_id,businessUnit:a.business_unit,
    department:a.department,createdBy:a.created_by,hrbpUsername:a.hrbp_username,status:a.status}})).map(a=>a.id);
  if(ownerType==='application'&&!allowed.includes(ownerId))return [];
  if(ownerType==='candidate'&&!scope.elevated&&!allowed.length&&
    (actor.role==='department_manager'||candidate.owner_username.toLowerCase()!==actor.username.toLowerCase()))return [];
  const allMail=mailInboxReadPredicate(tenant).overview;
  const reportRows=await db.prepare(`WITH inboxes AS (
    SELECT i.id,i.talent_record_id,i.file_name,coalesce(nullif(i.received_at,''),i.created_at) received_at,
      EXISTS(SELECT 1 FROM recruitment_mail_connections mc WHERE mc.account_group_id=i.account_group_id AND mc.id=i.connection_id
        AND lower(mc.owner_username)=lower(?3)) own_mail
    FROM recruitment_mail_inbox i JOIN recruitment_candidates c ON c.account_group_id=i.account_group_id AND c.id=?2 AND c.deleted_at=''
    WHERE i.account_group_id=?1 AND i.status IN ('approved','merged','deleted') AND i.talent_record_id<>''
      AND (i.talent_record_id='candidate:'||c.id OR i.talent_record_id=c.legacy_id OR EXISTS(SELECT 1 FROM recruitment_legacy_id_map m WHERE m.account_group_id=?1
        AND m.legacy_type='talent' AND m.target_type='candidate' AND m.legacy_id=i.talent_record_id AND m.target_id=c.id))
  ), ${mailReportRows}, candidate_apps AS (
    SELECT a.id,a.requisition_id,r.legacy_id FROM recruitment_applications a JOIN recruitment_requisitions r
      ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE a.account_group_id=?1 AND a.candidate_id=?2 AND a.deleted_at=''
  ), job_keys AS (
    SELECT id,requisition_id job_id FROM candidate_apps UNION SELECT id,legacy_id FROM candidate_apps WHERE legacy_id<>''
    UNION SELECT a.id,m.legacy_id FROM candidate_apps a JOIN recruitment_legacy_id_map m ON m.account_group_id=?1 AND m.legacy_type='job'
      AND m.target_type='requisition' AND m.target_id=a.requisition_id
    UNION SELECT a.id,l.position_id FROM candidate_apps a JOIN recruitment_position_requisitions l ON l.account_group_id=?1 AND l.requisition_id=a.requisition_id
    UNION SELECT a.id,o.id FROM candidate_apps a JOIN recruitment_openings o ON o.account_group_id=?1 AND o.requisition_id=a.requisition_id
  ), reports AS (
    SELECT 'mail:'||m.id id,strftime('%Y-%m-%dT%H:%M:%fZ',m.created_at) at,m.analysis_payload,m.job_title,m.model,m.created_by,
      i.file_name,i.received_at,i.own_mail,
      row_number() OVER(PARTITION BY m.inbox_id,m.job_id ORDER BY m.created_at,m.id) version,
      coalesce(link.target_id, (SELECT min(k.id) FROM job_keys k WHERE k.job_id=m.job_id HAVING count(*)=1)) application
    FROM inboxes i JOIN mail_results m ON m.inbox_id=i.id
    LEFT JOIN recruitment_legacy_id_map link ON link.account_group_id=?1 AND link.legacy_type='talent_job' AND link.target_type='application'
      AND link.legacy_id=i.talent_record_id||':'||m.job_id
    WHERE json_valid(m.analysis_payload) AND json_type(m.analysis_payload)='object'
  ) SELECT * FROM reports WHERE at IS NOT NULL AND (application IN (SELECT value FROM json_each(?4))
    OR (?5=1 AND (?6=1 OR own_mail=1)))
    AND (?7='' OR at<?7 OR (at=?7 AND id<?8)) ORDER BY at DESC,id DESC LIMIT ?9`)
    .bind(group,candidate.id,actor.username,JSON.stringify(ownerType==='application'?[ownerId]:allowed),
      Number(ownerType==='candidate' && scope.elevated && actor.role!=='department_manager'),Number(allMail),before?.at??'',before?.id??'',limit).all<Saved>();
  return reportRows.results.map(row=>{
    const report=mailAnalysisReport(JSON.parse(row.analysis_payload));
    return {id:row.id,at:row.at,item:{...report,id:row.id,ownerType,ownerId,sourceKind:'recruitment_mail' as const,
      analysisType:'application_match' as const,status:'completed' as const,version:row.version,model:row.model,positionTitle:row.job_title,
      reportTitle:row.job_title ? row.job_title+' · 简历适配分析' : '简历适配分析', matchScore:null,
      inputSources:row.job_title?[{type:'requisition',label:row.job_title}]:[],
      evidence:[],criteria:[],createdBy:row.created_by,createdAt:row.at,completedAt:row.at,updatedAt:row.at,
      sourceResume:{fileName:row.file_name,uploadedAt:row.received_at}}};
  });
}
