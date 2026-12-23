// A verified directory alias and a username can identify the same selected interviewer.
export const interviewFeedbackCompleteSql = `(i.status='completed' AND json_array_length(i.interviewer_usernames)>0 AND (
  WITH submitted AS MATERIALIZED (
    SELECT lower(f.reviewer_username) AS reviewer,CASE WHEN json_valid(f.evidence_payload) THEN f.evidence_payload END AS evidence
    FROM recruitment_interview_feedback f WHERE f.account_group_id=i.account_group_id AND f.interview_id=i.id AND f.status='submitted'
  ), answered(ref) AS (
    SELECT reviewer FROM submitted
    UNION SELECT lower(j.value) FROM submitted s JOIN json_each(s.evidence,'$.interviewerRefs') j
      WHERE json_extract(s.evidence,'$.evaluation.version')=2
  )
  SELECT NOT EXISTS(SELECT 1 FROM json_each(i.interviewer_usernames) invited
    WHERE NOT EXISTS(SELECT 1 FROM answered WHERE ref=lower(invited.value)))
))`;
