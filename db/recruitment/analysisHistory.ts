import { expectedHttpError } from "../../lib/server/httpErrors";
import { canAccessApplication, resolveRecruitmentScope } from "./policy";
import { analysisPublic, recruitmentTarget } from "./repository/core";
import { canAccessAnalysis } from "./repository/recycle";
import { readMailAnalysisHistory } from "./mailAnalysisHistory";
import { recruitmentTenant } from "./tenancy";
import type { RecruitmentActor } from "./types";

const PAGE_SIZE = 10;
type Cursor = {at:string; id:string};
type HistoryRow = Record<string,unknown> & {id:string; history_at:string};

function parseCursor(value:string | null):Cursor | null {
  if (!value) return null;
  try {
    const cursor = JSON.parse(value);
    if (typeof cursor.at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cursor.at)
      && typeof cursor.id === "string" && cursor.id.length > 0 && cursor.id.length <= 250) return {at:cursor.at,id:cursor.id};
  } catch { /* Invalid cursor. */ }
  throw expectedHttpError("invalid_request");
}

export async function readAnalysisHistory(db:D1Database,actor:RecruitmentActor,params:URLSearchParams) {
  const tenant = await recruitmentTenant(db,actor);
  if (tenant.effectiveRole === "visitor") throw expectedHttpError("access_denied");
  const type = params.get("ownerType"), id = params.get("ownerId"), applicationId = params.get("applicationId");
  if ((type !== "application" && type !== "candidate") || !id || id.length > 100
    || (applicationId !== null && (!applicationId || applicationId.length > 100 || type !== "candidate"))) throw expectedHttpError("invalid_request");
  const before = parseCursor(params.get("cursor"));
  if (!await canAccessAnalysis(db,actor,{subject_type:type,subject_id:id})) throw expectedHttpError("access_denied");

  const group = tenant.accountGroupId;
  const rows = await db.prepare(`SELECT r.id,r.business_unit,r.department,r.created_by,r.hrbp_username,r.status,r.title,a.id AS app_id
    FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE a.account_group_id=? AND a.deleted_at='' AND ${type === "candidate" ? "a.candidate_id" : "a.id"}=?
    AND (? IS NULL OR a.id=?)`).bind(group,id,applicationId,applicationId).all<Record<string,unknown>>();
  const scope = await resolveRecruitmentScope(db,actor);
  const applications = rows.results.filter(r=>canAccessApplication(scope,{id:String(r.app_id),requisition:recruitmentTarget(r)}))
    .map(r=>({app:String(r.app_id),req:String(r.id),title:String(r.title)}));
  if ((type === "application" || applicationId) && !applications.length) throw expectedHttpError("access_denied");

  const match = `(run.analysis_type='application_match' AND run.subject_type='application' AND run.subject_id IN (SELECT app FROM visible)
    AND EXISTS(SELECT 1 FROM visible v WHERE v.app=run.subject_id AND (run.application_id='' OR run.application_id=v.app)
      AND (run.requisition_id='' OR run.requisition_id=v.req)))`;
  const profile = `(run.analysis_type='candidate_profile' AND run.subject_type='candidate' AND run.subject_id=?3
    AND ((run.application_id='' AND run.requisition_id='') OR EXISTS(SELECT 1 FROM visible v
      WHERE (run.application_id='' OR run.application_id=v.app) AND (run.requisition_id='' OR run.requisition_id=v.req))))`;
  const predicate = type === "application" ? match : applicationId ? profile : `(${profile} OR ${match})`;
  // Sort on the immutable enqueue/start time. A later review or cancellation does not move older pages.
  const sql = `WITH visible AS (SELECT json_extract(value,'$.app') AS app,json_extract(value,'$.req') AS req FROM json_each(?1)),
    eligible AS (SELECT run.id,COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(nullif(run.queued_at,''),nullif(run.started_at,''),nullif(run.completed_at,''),run.updated_at)),'0001-01-01T00:00:00.000Z') AS history_at
      FROM recruitment_ai_analysis_runs run WHERE run.account_group_id=?2 AND ${predicate}),
    page AS (SELECT id,history_at FROM eligible WHERE ?4 IS NULL OR (history_at,id)<(?4,?5) ORDER BY history_at DESC,id DESC LIMIT ?6)
    SELECT run.id,run.analysis_type,run.subject_type,run.subject_id,run.requisition_id,run.application_id,
      run.model,run.prompt_version,run.schema_version,run.version,run.input_snapshot,run.output_snapshot,
      run.status,run.queued_at,run.progress_phase,run.progress_percent,run.review_status,run.reviewed_by,
      run.review_note,run.supersedes_run_id,run.error_message,run.created_by,run.started_at,run.completed_at,
      run.updated_at,page.history_at
    FROM page JOIN recruitment_ai_analysis_runs run ON run.account_group_id=?2 AND run.id=page.id
    ORDER BY page.history_at DESC,page.id DESC`;
  const [records,mail] = await Promise.all([
    db.prepare(sql).bind(JSON.stringify(applications),group,id,before?.at ?? null,before?.id ?? null,PAGE_SIZE+1).all<HistoryRow>(),
    applicationId ? Promise.resolve([]) : readMailAnalysisHistory(db,actor,type,id,before,PAGE_SIZE+1),
  ]);
  const titles = new Map(applications.map(a=>[a.app,a.title]));
  const native = records.results.map(record=>{
    const data=analysisPublic(record);
    const title=data.inputSources.find(source=>source.type==="requisition")?.label || titles.get(String(record.application_id || record.subject_id));
    return {id:record.id,at:record.history_at,item:{...data,id:record.id,positionTitle:title}};
  });
  const merged = [...native,...mail].sort((a,b)=>a.at===b.at ? (a.id===b.id ? 0 : a.id<b.id ? 1 : -1) : a.at<b.at ? 1 : -1);
  const page = merged.slice(0,PAGE_SIZE);
  const last = page.at(-1);
  return {items:page.map(entry=>entry.item),nextCursor:last && merged.length>page.length ? JSON.stringify({at:last.at,id:last.id}) : null};
}
