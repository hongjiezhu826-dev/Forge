// The caller defines inboxes(id, ...) from its authorized source. Both stores join by the same tenant and inbox ID.
// Older deliveries used random row IDs. Compare the report fields, never the candidate name alone,
// and pair a stored copy only with a preceding completion in the same inbox and job.
function contentKey(alias:string) {
  const field=(key:string)=>`json_extract(${alias}.analysis_payload,'$.${key}')`;
  const textFields=['basicInfo.name','basicInfo.email','basicInfo.phone','basicInfo.currentTitle','basicInfo.education','basicInfo.location'];
  const listFields=['strengths','gaps','risks','projectHighlights','swot.strengths','swot.weaknesses','swot.opportunities','swot.threats','missingEvidence'];
  const parts=[`coalesce(nullif(trim(${field('conclusion')}),''),'信息不足')`,
    `coalesce(nullif(trim(${field('summary')}),''),'现有材料不足，需要招聘负责人补充核验。')`,field('basicInfo.experienceYears'),
    ...textFields.map(key=>`trim(coalesce(${field(key)},''))`),
    ...listFields.map(key=>`json(CASE WHEN json_type(${alias}.analysis_payload,'$.${key}')='array' THEN ${field(key)} ELSE '[]' END)`)];
  return "json_array("+parts.join(',')+")";
}

const canonical = `canonical AS (
  SELECT r.input_snapshot->>'$.reportId' id,r.subject_id inbox_id,r.input_snapshot->>'$.jobId' job_id,
    r.input_snapshot->>'$.jobTitle' job_title,r.model,r.created_by,r.completed_at created_at,r.output_snapshot analysis_payload
  FROM inboxes i JOIN recruitment_ai_analysis_runs r ON r.account_group_id=?1 AND r.subject_id=i.id
  WHERE r.source_kind='recruitment_mail' AND r.analysis_type='mail_resume_report' AND r.subject_type='mail-inbox' AND r.status='succeeded'
)`;

export const mailReportRows = `${canonical}, stored AS (
  SELECT * FROM canonical UNION ALL
  SELECT m.id,m.inbox_id,m.job_id,m.job_title,m.model,m.created_by,m.created_at,m.analysis_payload
  FROM inboxes i JOIN recruitment_mail_analyses m ON m.account_group_id=?1 AND m.inbox_id=i.id
  WHERE NOT EXISTS(SELECT 1 FROM canonical c WHERE c.inbox_id=i.id AND c.id=m.id)
    AND m.status='succeeded' AND json_valid(m.analysis_payload) AND json_type(m.analysis_payload)='object'
), executions AS (
  SELECT 'run:'||r.id id,r.subject_id inbox_id,json_extract(r.input_snapshot,'$.data.payload.jobId') job_id,
    coalesce(json_extract(r.input_snapshot,'$.data.payload.jobTitle'),'') job_title,r.model,r.created_by,
    coalesce(nullif(r.completed_at,''),r.updated_at) created_at,r.output_snapshot analysis_payload
  FROM inboxes i JOIN recruitment_ai_analysis_runs r ON r.account_group_id=?1 AND r.subject_id=i.id
  WHERE r.analysis_type='mail_resume_match' AND r.subject_type='mail-inbox' AND r.status='succeeded'
    AND json_valid(r.input_snapshot) AND json_extract(r.input_snapshot,'$.data.payload.inboxId')=i.id
    AND length(json_extract(r.input_snapshot,'$.data.payload.jobId'))>0
    AND json_valid(r.output_snapshot) AND json_type(r.output_snapshot)='object' AND r.output_snapshot<>'{}'
    AND NOT EXISTS(SELECT 1 FROM stored s WHERE s.id='run:'||r.id)
), legacy_copies AS (
  SELECT s.inbox_id,s.job_id,s.created_by,${contentKey('s')} content,s.model,s.created_at FROM stored s
  WHERE substr(s.id,1,4)<>'run:'
), run_content AS (
  SELECT e.*,${contentKey('e')} content FROM executions e
), linked_runs AS (
  SELECT (SELECT r.id FROM run_content r WHERE r.inbox_id=l.inbox_id AND r.job_id=l.job_id AND r.created_by=l.created_by
    AND r.content=l.content AND (l.model='' OR l.model=r.model) AND r.created_at<=l.created_at
    ORDER BY r.created_at DESC,r.id DESC LIMIT 1) id FROM legacy_copies l
), mail_results AS (
  SELECT * FROM stored UNION ALL
  SELECT r.* FROM executions r WHERE r.id NOT IN (SELECT id FROM linked_runs WHERE id IS NOT NULL)
)`;

// Mail review and historical delivery share the same immutable report identity.
const insertReports = `INSERT INTO recruitment_ai_analysis_runs
  (account_group_id,id,analysis_type,subject_type,subject_id,source_kind,model,prompt_version,schema_version,version,
   input_snapshot,output_snapshot,status,progress_phase,progress_percent,created_by,started_at,completed_at,updated_at)
  SELECT ?1,'mail-report:'||id,'mail_resume_report','mail-inbox',inbox_id,'recruitment_mail',model,'mail-review','mail-report-v1',
    coalesce((SELECT max(r.version) FROM recruitment_ai_analysis_runs r WHERE r.account_group_id=?1 AND r.analysis_type='mail_resume_report'
      AND r.subject_type='mail-inbox' AND r.subject_id=?2),0)+row_number() OVER(ORDER BY created_at,id),
    json_object('reportId',id,'inboxId',inbox_id,'jobId',job_id,'jobTitle',job_title),analysis_payload,
    'succeeded','completed',100,created_by,created_at,created_at,created_at FROM pending`;

export function archiveMailReports(db:D1Database,group:string,inboxId:string) {
  return db.prepare(`WITH inboxes AS (SELECT ?2 id), ${mailReportRows}, pending AS (
    SELECT m.* FROM mail_results m WHERE NOT EXISTS(SELECT 1 FROM canonical c WHERE c.id=m.id AND c.inbox_id=m.inbox_id)
  ) ${insertReports}`).bind(group,inboxId);
}

export function saveMailReport(db:D1Database, group:string, report:{
  id:string; inboxId:string; jobId:string; jobTitle:string; model:string; createdBy:string; at:string; output:unknown;
}) {
  return db.prepare(`WITH pending AS (SELECT ?3 id,?2 inbox_id,?4 job_id,?5 job_title,?6 model,?7 created_by,?8 created_at,?9 analysis_payload)
    ${insertReports}`).bind(group,report.inboxId,report.id,report.jobId,report.jobTitle,report.model,report.createdBy,report.at,JSON.stringify(report.output));
}
