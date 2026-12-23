import { interviewFeedbackCompleteSql } from './interviewFeedbackRoles';

export type LegacyOfferDispatch = {eventId:string;sentAt:string};
export type NextInterview = {previousInterviewId:string;roundNumber:number;completedAt:string;hrRecommendedAdvance?:boolean};

// Both queries correlate to a live, tenant-scoped application named a. The same predicates guard writes.
const offlineSentAt = `COALESCE(
 (SELECT json_extract(d.evidence_payload,'$.sentAt') FROM recruitment_decisions d
  WHERE d.account_group_id=e.account_group_id AND d.application_id=e.application_id AND e.idempotency_key='decision:'||d.id
    AND d.decision IN ('offer','advance') AND d.decided_by=e.actor_username AND d.created_at=e.created_at
    AND json_valid(d.evidence_payload) AND length(trim(json_extract(d.evidence_payload,'$.evidence')))>0),
 (SELECT json_extract(log.after_snapshot,'$.sentAt') FROM recruitment_audit_events log
  WHERE log.account_group_id=e.account_group_id AND log.entity_type='application' AND log.entity_id=e.application_id
    AND log.action='transition_application' AND log.actor_username=e.actor_username AND log.created_at=e.created_at
    AND json_valid(log.after_snapshot) AND json_extract(log.after_snapshot,'$.eventId')=e.id
    AND json_extract(log.after_snapshot,'$.candidateId')=a.candidate_id AND length(trim(e.evidence))>0)
)`;

export const legacyOfferDispatchSql = `(WITH latest_offer AS MATERIALIZED (
 SELECT e.* FROM recruitment_stage_events e WHERE e.account_group_id=a.account_group_id AND e.application_id=a.id AND e.to_stage='offer'
 ORDER BY e.created_at DESC,e.rowid DESC LIMIT 1
), offline AS MATERIALIZED (
 SELECT e.id,e.created_at,${offlineSentAt} AS sent_at FROM latest_offer e WHERE e.idempotency_key NOT LIKE 'native-offer:%'
)
SELECT json_object('eventId',receipt.id,'sentAt',CASE WHEN receipt.id LIKE 'ASE-OFFLINE-%' THEN substr(receipt.sent_at,1,10) ELSE receipt.sent_at END) FROM offline receipt
WHERE receipt.sent_at GLOB '????-??-??[T ]??:??*' AND julianday(receipt.sent_at)<=julianday(receipt.created_at)
  AND NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries o WHERE o.account_group_id=a.account_group_id AND o.application_id=a.id
    AND (o.status NOT IN ('revoked','rejected','declined') OR (o.attempt_id<>'' AND COALESCE(julianday(o.updated_at),1e99)>=julianday(receipt.sent_at)))))`;

const feedbackForRound = `EXISTS(SELECT 1 FROM json_each(i.interviewer_usernames) member
 WHERE lower(member.value)=lower(f.reviewer_username))`;
const lastFeedback = `COALESCE((SELECT MAX(f.submitted_at) FROM recruitment_interview_feedback f
 WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id AND f.status='submitted' AND ${feedbackForRound}),'')`;
const factTime = `MAX(COALESCE(NULLIF(i.completed_at,''),i.updated_at),${lastFeedback})`;
export const nextInterviewSql = `(WITH latest_round AS MATERIALIZED (
 SELECT i.* FROM recruitment_interviews i WHERE i.account_group_id=a.account_group_id AND i.application_id=a.id AND i.status<>'cancelled'
 ORDER BY i.round_number DESC,i.scheduled_at DESC,i.id DESC LIMIT 1), latest_fact AS MATERIALIZED (
 SELECT i.*,${factTime} AS fact_time FROM latest_round i)
 SELECT json_object('previousInterviewId',i.id,'roundNumber',i.round_number+1,'completedAt',i.fact_time,
   'hrRecommendedAdvance',json(CASE WHEN i.round_number=1 AND (i.interview_type='hr' OR i.title='HR面') AND NOT EXISTS(SELECT 1 FROM recruitment_interview_feedback f
     WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id AND f.status='submitted' AND ${feedbackForRound}
       AND f.version=(SELECT MAX(newer.version) FROM recruitment_interview_feedback newer WHERE newer.account_group_id=f.account_group_id
         AND newer.interview_id=f.interview_id AND lower(newer.reviewer_username)=lower(f.reviewer_username) AND newer.status='submitted')
       AND f.recommendation NOT IN ('yes','strong_yes')) THEN 'true' ELSE 'false' END)) FROM latest_fact i
 WHERE a.current_stage='interview' AND a.status='active' AND i.status='completed' AND i.round_number<99
   AND EXISTS(SELECT 1 FROM recruitment_position_requisitions l JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
     WHERE l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id AND p.status='active' AND p.deleted_at='')
   AND ${interviewFeedbackCompleteSql}
   AND NOT EXISTS(SELECT 1 FROM recruitment_decisions d WHERE d.account_group_id=a.account_group_id AND d.application_id=a.id
     AND d.decision IN ('hold','recommend_hire') AND julianday(d.created_at)>=julianday(i.fact_time))
   AND NOT EXISTS(SELECT 1 FROM recruitment_offer_deliveries o WHERE o.account_group_id=a.account_group_id AND o.application_id=a.id
     AND o.status NOT IN ('revoked','rejected','declined'))
 LIMIT 1)`;

export function requireApplicationWorkflowFact(db:D1Database, group:string, applicationId:string,
 kind:'legacyOffer'|'nextInterview', expectedId:string) {
  const legacy=kind==='legacyOffer', expression=legacy ? legacyOfferDispatchSql : nextInterviewSql;
  const stage=legacy ? 'offer':'interview', key=legacy ? '$.eventId':'$.previousInterviewId';
  return db.prepare(`WITH fact AS MATERIALIZED (SELECT ${expression} AS payload FROM recruitment_applications a
    WHERE a.account_group_id=? AND a.id=? AND a.current_stage=? AND a.deleted_at='')
    SELECT json(CASE WHEN EXISTS(SELECT 1 FROM fact WHERE payload IS NOT NULL AND (?='' OR json_extract(payload,'${key}')=?))
      THEN 'true' ELSE 'TENANT_WRITE_CONFLICT' END) AS checked`).bind(group,applicationId,stage,expectedId,expectedId);
}

export async function readApplicationWorkflowFacts(db:D1Database, group:string,
  apps: ReadonlyArray<{id:string;stage:unknown;canViewOffer?:boolean;canScheduleInterview?:boolean;canDecide?:boolean}>) {
  const result=new Map<string,{legacyOfferDispatch?:LegacyOfferDispatch;nextInterview?:NextInterview;latestFeedbackAt?:string}>();
  const allowed=apps.filter(a=>(a.canViewOffer && (a.stage==='offer' || a.stage==='accepted')) || ((a.canScheduleInterview || a.canDecide) && a.stage==='interview'));
  if (!allowed.length) return result;
  const rows=await db.prepare(`SELECT a.id,
    CASE WHEN a.current_stage IN ('offer','accepted') THEN ${legacyOfferDispatchSql} END legacy,
    CASE WHEN a.current_stage='interview' THEN ${nextInterviewSql} END followup,
    CASE WHEN a.current_stage='interview' THEN (SELECT MAX(fb.submitted_at) FROM recruitment_interviews i JOIN recruitment_interview_feedback fb
      ON fb.account_group_id=i.account_group_id AND fb.interview_id=i.id WHERE i.account_group_id=a.account_group_id AND i.application_id=a.id
      AND i.status='completed' AND fb.status='submitted') END latestFeedbackAt
    FROM recruitment_applications a JOIN json_each(?) allowlist ON allowlist.value=a.id WHERE a.account_group_id=? AND a.deleted_at=''`)
    .bind(JSON.stringify(allowed.map(a=>a.id)),group).all<{id:string;legacy:string|null;followup:string|null;latestFeedbackAt:string|null}>();
  const rights=new Map(allowed.map(a=>[a.id,a]));
  for (const row of rows.results) {
    const app=rights.get(row.id)!;
    const nextInterview: NextInterview | undefined=row.followup && app.canScheduleInterview ? JSON.parse(row.followup) : undefined;
    if (nextInterview && !app.canDecide) delete nextInterview.hrRecommendedAdvance;
    result.set(row.id,{...(row.legacy && app.canViewOffer ? {legacyOfferDispatch:JSON.parse(row.legacy) as LegacyOfferDispatch} : {}),
      ...(nextInterview ? {nextInterview} : {}),
      ...(row.latestFeedbackAt && (app.canScheduleInterview || app.canDecide) ? {latestFeedbackAt:row.latestFeedbackAt} : {})});
  }
  return result;
}
