/** Only an approved conversion has an effective date of its own. Manual processing keeps the saved deadline. */
export const regularizationDate = (caseAlias: "c" | "scoped") =>
  `CASE WHEN json_extract(${caseAlias}.record_json,'$.review.decision')='转正' THEN NULLIF(json_extract(${caseAlias}.record_json,'$.review.effectiveOn'),'') END`;

export const taskDueDate = (caseAlias: "c" | "scoped") =>
  `CASE WHEN t.task_key='record' THEN COALESCE(${regularizationDate(caseAlias)},t.due_on) ELSE t.due_on END`;

export const canDocumentDelivery = (caseAlias: "c" | "scoped") =>
  `(json_extract(${caseAlias}.record_json,'$.review.decision')='不予录用' OR
    date(json_extract(${caseAlias}.record_json,'$.review.recorded.at'),'+8 hours','+7 days')<=date('now','+8 hours'))`;

// Older pending deliveries hold the trial end date. Resolve them without rewriting the queue or a claimed delivery.
export const deliveryDueDate = `CASE WHEN d.task_key='record' AND d.status='pending' AND d.first_send_at=0 AND d.lease_token='' THEN
  COALESCE((SELECT ${regularizationDate("c")} FROM probation_cases c WHERE c.account_group_id=d.account_group_id
    AND c.id=d.case_id AND c.stage='closing' AND c.deleted_at IS NULL),d.due_on) ELSE d.due_on END`;
