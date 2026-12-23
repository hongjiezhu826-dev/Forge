import type { NineBoxAssessment } from "../talentMap/nineBox";

// The public editor uses a standalone revision even when the displayed grades come from a review period.
export function currentNineBoxAssessment(legacyAssessment: string) {
  const version = `max(coalesce(json_extract(${legacyAssessment},'$.version'),0),coalesce((
    SELECT max(json_extract(h.performance_evidence_json,'$.version'))
    FROM talent_nine_box_assessments h WHERE h.account_group_id=e.account_group_id
      AND h.employee_id=e.id AND h.source_origin IN ('standalone_nine_box','unified')),0))`;
  return `coalesce((SELECT json_object('source','nine_box','version',${version},
    'performance',cast(nullif(n.performance_band,'') AS INTEGER),
    'ability',json_extract(n.performance_evidence_json,'$.ability'),
    'potential',cast(nullif(n.potential_band,'') AS INTEGER),
    'evidence',coalesce(json_extract(n.performance_evidence_json,'$.evidence'),
      trim(coalesce(json_extract(n.performance_evidence_json,'$.text'),'') || char(10) ||
        coalesce(json_extract(n.potential_evidence_json,'$.text'),''),char(10))),
    'recordedAt',coalesce(nullif(n.published_at,''),n.updated_at),'recordedBy',n.updated_by)
    FROM talent_nine_box_assessments n WHERE n.account_group_id=e.account_group_id
      AND n.employee_id=e.id AND n.is_current=1),${legacyAssessment})`;
}

export function replaceCurrentNineBox(
  db: D1Database, group: string, employeeId: string, assessment: NineBoxAssessment,
) {
  return [
    db.prepare(`UPDATE talent_nine_box_assessments SET is_current=0
      WHERE account_group_id=? AND employee_id=? AND is_current=1`).bind(group, employeeId),
    db.prepare(`INSERT INTO talent_nine_box_assessments(account_group_id,id,employee_id,performance_band,
      potential_band,performance_evidence_json,is_current,source_origin,updated_by,updated_at)
      VALUES(?,?,?,?,?,?,1,'unified',?,?)`).bind(group, "nine_box:" + JSON.stringify([employeeId, assessment.version]),
      employeeId, String(assessment.performance ?? ""), String(assessment.potential ?? ""), JSON.stringify(assessment),
      assessment.recordedBy, assessment.recordedAt),
  ];
}
