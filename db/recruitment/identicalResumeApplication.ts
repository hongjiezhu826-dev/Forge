/** Both aliases must belong to the same enterprise, and only live candidate resume files count. */
const sharedResumeFingerprint = (candidate: "?" | "current.candidate_id") => `EXISTS(SELECT 1 FROM recruitment_documents original
  JOIN recruitment_documents copy ON copy.account_group_id=original.account_group_id AND copy.sha256=original.sha256
    AND copy.entity_type='candidate' AND copy.document_type='resume' AND copy.deleted_at=''
  WHERE original.account_group_id=a.account_group_id AND original.entity_id=a.candidate_id
    AND original.entity_type='candidate' AND original.document_type='resume' AND original.deleted_at=''
    AND length(original.sha256)=64 AND copy.entity_id=${candidate})`;

export const identicalResumeApplication = `SELECT a.*,coalesce(l.position_id,'') position_id FROM recruitment_applications a
  JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
  JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
  LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=a.account_group_id AND l.requisition_id=a.requisition_id
  WHERE a.account_group_id=? AND a.candidate_id<>? AND a.deleted_at='' AND a.status='active'
    AND a.current_stage NOT IN ('rejected','withdrawn','talent_pool')
    AND ((?<>'' AND l.position_id=?) OR a.requisition_id=?)
    AND ${sharedResumeFingerprint("?")}`;

export function identicalApplicationArgs(group:string,candidateId:string,positionId:string,requisitionId:string) {
  return [group,candidateId,positionId,positionId,requisitionId,candidateId];
}

/** Hide only an untouched screening duplicate when an independently visible application already progressed. */
export async function supersededScreeningCards(db:D1Database,group:string,visibleIds:string[]) {
  if (visibleIds.length<2) return new Set<string>();
  const matches=await db.prepare(`WITH visible AS MATERIALIZED (
    SELECT source.*,link.position_id FROM recruitment_applications source LEFT JOIN recruitment_position_requisitions link
      ON link.account_group_id=source.account_group_id AND link.requisition_id=source.requisition_id
    WHERE source.account_group_id=? AND source.id IN (SELECT value FROM json_each(?))
      AND source.deleted_at='' AND source.status='active'
  ) SELECT a.id FROM visible a
    WHERE a.current_stage IN ('new','screening') AND a.version=1
    AND NOT EXISTS(SELECT 1 FROM recruitment_interviews i WHERE i.account_group_id=a.account_group_id AND i.application_id=a.id)
    AND NOT EXISTS(SELECT 1 FROM recruitment_decisions d WHERE d.account_group_id=a.account_group_id AND d.application_id=a.id)
    AND NOT EXISTS(SELECT 1 FROM recruitment_recommendations r WHERE r.account_group_id=a.account_group_id AND r.application_id=a.id)
    AND NOT EXISTS(SELECT 1 FROM recruitment_documents d WHERE d.account_group_id=a.account_group_id AND d.entity_type='application' AND d.entity_id=a.id AND d.deleted_at='')
    AND NOT EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs rs WHERE rs.account_group_id=a.account_group_id AND rs.subject_type='application' AND rs.subject_id=a.id)
    AND NOT EXISTS(SELECT 1 FROM recruitment_stage_events e WHERE e.account_group_id=a.account_group_id AND e.application_id=a.id AND e.from_stage<>'')
    AND EXISTS(SELECT 1 FROM visible current WHERE current.candidate_id<>a.candidate_id AND
      (current.requisition_id=a.requisition_id OR current.position_id=a.position_id)
      AND current.current_stage IN ('interview','interview_passed','offer','accepted')
      AND ${sharedResumeFingerprint("current.candidate_id")})`)
    .bind(group,JSON.stringify(visibleIds)).all<{id:string}>();
  return new Set(matches.results.map(row=>row.id));
}
