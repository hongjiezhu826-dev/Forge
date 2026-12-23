import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { mapPositions, organizationPositions, recruitingPositions, type MapPosition } from "./positionDirectory";

export type SourcingJob = {id:string; title:string; centerName:string; departmentName:string; registered:number};
type Job = MapPosition & {jobId:string; version:number; orgPositionId:string; orgStandardUnbound:number};

export function sourcingJobLink(position: string, role = "r") {
  return `(EXISTS(SELECT 1 FROM tm_role_positions l WHERE l.account_group_id=${role}.account_group_id
    AND l.role_id=${role}.id AND l.position_id=${position}.id)
    OR (${position}.org_position_id<>'' AND ${position}.org_position_id=${role}.org_position_id AND ${position}.org_standard_unbound=0))`;
}

export async function listSourcingJobs(db:D1Database, scope:TenantScope) {
  await revalidateTenantScope(db,scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const rows=await db.prepare(`SELECT j.id,j.title,j.business_unit centerName,j.department departmentName,
    EXISTS(SELECT 1 FROM tm_roles r
      JOIN ${mapPositions} o ON o.account_group_id=r.account_group_id AND o.id=r.org_position_id
      WHERE r.account_group_id=j.account_group_id AND ${sourcingJobLink("j")}) registered
    FROM recruitment_positions j WHERE j.account_group_id=? AND j.status='active' AND j.deleted_at=''
    ORDER BY j.business_unit,j.department,j.title,j.id`).bind(scope.accountGroupId).all<SourcingJob>();
  return rows.results;
}

export async function sourcingJobPosition(db:D1Database, group:string, jobId:string) {
  const job=await db.prepare(`SELECT * FROM (${recruitingPositions}) WHERE account_group_id=? AND jobId=? AND status='active' AND deleted_at=''`)
    .bind(group,jobId).first<Job>();
  if (!job) throw expectedHttpError("resource_not_found");
  const existing=await db.prepare(`SELECT o.* FROM tm_role_positions l JOIN tm_roles r ON r.account_group_id=l.account_group_id AND r.id=l.role_id
    JOIN ${mapPositions} o ON o.account_group_id=r.account_group_id AND o.id=r.org_position_id
    WHERE l.account_group_id=? AND l.position_id=? ORDER BY (o.sourceJobId=l.position_id) DESC,r.id LIMIT 1`).bind(group,jobId).first<MapPosition>();
  if (existing) return {job,position:existing,linked:true};
  if (job.orgStandardUnbound) return { job, position: job, linked: false };
  if (job.orgPositionId) {
    const position = await db.prepare(`SELECT * FROM (${organizationPositions}) WHERE account_group_id=? AND id=?`)
      .bind(group, job.orgPositionId).first<MapPosition>();
    if (position) return { job, position, linked: false };
  }
  // Old sourcing records used an org position. Reuse a unique match in the same department, including an audited rename.
  const choices=await db.prepare(`WITH names(title,priority) AS (
    SELECT ?2,0 UNION ALL SELECT json_extract(a.before_snapshot,'$.title'),1 FROM recruitment_audit_events a
    WHERE a.account_group_id=?1 AND a.entity_type='position' AND a.entity_id=?3 AND a.action='update_position'
      AND coalesce(json_extract(a.before_snapshot,'$.business_unit'),json_extract(a.before_snapshot,'$.businessUnit'))=?4
      AND json_extract(a.before_snapshot,'$.department')=?5)
    SELECT o.*,min(n.priority) priority FROM (${organizationPositions}) o JOIN names n ON n.title=o.title
    WHERE o.account_group_id=?1 AND o.centerName=?4 AND o.departmentName=?5
      AND NOT EXISTS(SELECT 1 FROM recruitment_positions other WHERE other.account_group_id=?1 AND other.id<>?3
        AND other.status='active' AND other.deleted_at='' AND other.business_unit=?4 AND other.department=?5 AND other.title IN (?2,o.title))
      AND NOT EXISTS(SELECT 1 FROM tm_roles r JOIN tm_role_positions l ON l.account_group_id=r.account_group_id AND l.role_id=r.id
        WHERE r.account_group_id=?1 AND r.org_position_id=o.id)
    GROUP BY o.id ORDER BY priority,o.id LIMIT 2`).bind(group,job.title,jobId,job.centerName,job.departmentName).all<MapPosition & {priority:number}>();
  const [first,second]=choices.results;
  return {job,position:first && first.priority!==second?.priority ? first : job,linked:false};
}

/** Current recruiting labels apply to sourcing only. Historical role versions retain their saved names. */
export async function sourcingRoleLabels(db:D1Database, group:string, roleIds:string[]) {
  const labels=new Map<string,{id:string;title:string|null}>();
  if (!roleIds.length) return labels;
  const rows=await db.prepare(`SELECT r.id roleId,j.id,j.title,
    json_extract(v.snapshot_json,'$.sourcingRecruitmentId') primaryId,
    (r.title=j.title AND r.center_name=j.business_unit AND r.department_name=j.department OR
      EXISTS(SELECT 1 FROM recruitment_audit_events a WHERE a.account_group_id=j.account_group_id AND a.entity_id=j.id
        AND a.entity_type='position' AND a.action='update_position' AND json_extract(a.before_snapshot,'$.title')=r.title
        AND coalesce(json_extract(a.before_snapshot,'$.business_unit'),json_extract(a.before_snapshot,'$.businessUnit'))=r.center_name
        AND json_extract(a.before_snapshot,'$.department')=r.department_name)) followsOriginalName
    FROM tm_roles r JOIN recruitment_positions j ON j.account_group_id=r.account_group_id AND ${sourcingJobLink("j")}
    LEFT JOIN tm_role_versions v ON v.account_group_id=r.account_group_id AND v.role_id=r.id AND v.version=r.version
    WHERE r.account_group_id=? AND r.id IN (SELECT value FROM json_each(?)) AND j.deleted_at=''
    ORDER BY r.id,j.id`).bind(group,JSON.stringify(roleIds)).all<{roleId:string;id:string;title:string;primaryId:string|null;followsOriginalName:number}>();
  const multiple=new Set<string>();
  for (const row of rows.results) {
    if (row.primaryId && row.primaryId!==row.id) continue;
    if (labels.has(row.roleId)) multiple.add(row.roleId);
    // A separately named key role can use a recruiting JD without adopting that vacancy's title.
    labels.set(row.roleId,{id:row.id,title:row.primaryId || row.followsOriginalName ? row.title : null});
  }
  for (const id of multiple) labels.delete(id);
  return labels;
}
