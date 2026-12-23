export type ProbationEvidenceRef = {caseId:string;goalVersion:number;goalId:string;checkinId:string};
export type ProbationEvidence = ProbationEvidenceRef & {title:string;acceptedAt:string};

export function evidenceKey(ref:ProbationEvidenceRef) {
  return JSON.stringify([ref.caseId,ref.goalVersion,ref.goalId,ref.checkinId]);
}
export function evidenceReference(value:unknown):ProbationEvidenceRef|null {
  if(!value || typeof value!=='object' || Array.isArray(value)) return null;
  const r=value as Record<string,unknown>;
  if (![r.caseId,r.goalId,r.checkinId].every(id=>typeof id==='string' && id.length>0 && id.length<=160)
    || typeof r.goalVersion!=='number' || !Number.isSafeInteger(r.goalVersion) || r.goalVersion<1) return null;
  return {caseId:String(r.caseId),goalVersion:r.goalVersion,goalId:String(r.goalId),checkinId:String(r.checkinId)};
}
export function probationEvidenceHref(ref:ProbationEvidenceRef) {
  return '/probation/'+encodeURIComponent(ref.caseId)+'?tab=checkins#checkin-'+encodeURIComponent(ref.checkinId);
}
