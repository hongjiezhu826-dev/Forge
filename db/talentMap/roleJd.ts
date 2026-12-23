import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { jdSourceLabel, jdFromRecruitmentReason, roleJdExcerpt, selectRoleJd, type RoleJdPreview } from "../../lib/talent/roleJdExcerpt";
import type { TenantScope } from "../accountGroupTypes";
import { mapPositions } from "./positionDirectory";
import { commandHash, text } from "./commands";

type Request = {positionId:string; jobs?:string[]};
type SourceRow = {positionId:string; id:string; title:string; center:string; department:string; profile:string; summary:string; version:number; savedKey:string};
type Requisition = {jobId:string; id:string; title:string; profile:string; reason:string; version:number};
const directory = `SELECT p.id,p.title,p.centerName center,p.departmentName department,p.sourceJobId
  FROM ${mapPositions} p WHERE p.account_group_id=?1`;

/** Read only the JD sources for requested organization positions, in one tenant. */
export async function roleJdChoices(db:D1Database, group:string, requests:Request[]) {
  const previews = new Map<string, RoleJdPreview>();
  if (!requests.length) return previews;
  const query = `WITH directory AS (${directory}),
    requested AS (SELECT json_extract(value,'$.positionId') positionId,json_extract(value,'$.jobs') jobs FROM json_each(?2)),
    scope AS (SELECT o.*,q.jobs,r.id roleId,
      coalesce(json_extract(v.snapshot_json,'$.jdSource'),'') savedKey,
      EXISTS(SELECT 1 FROM tm_role_positions l WHERE l.account_group_id=?1 AND l.role_id=r.id) hasLinks
      FROM requested q JOIN directory o ON o.id=q.positionId
      LEFT JOIN tm_roles r ON r.account_group_id=?1 AND r.org_position_id=o.id
      LEFT JOIN tm_role_versions v ON v.account_group_id=?1 AND v.role_id=r.id AND v.version=r.version)
    SELECT s.id positionId,p.id,p.title,p.business_unit center,p.department,p.profile_payload profile,p.summary,p.version,s.savedKey
      FROM scope s JOIN recruitment_positions p ON p.account_group_id=?1 AND p.deleted_at=''
      WHERE (s.jobs IS NULL AND EXISTS(SELECT 1 FROM tm_role_positions l WHERE l.account_group_id=?1 AND l.role_id=s.roleId AND l.position_id=p.id))
        OR (s.jobs IS NOT NULL AND p.id IN (SELECT value FROM json_each(s.jobs)) AND
          (p.status='active' OR EXISTS(SELECT 1 FROM tm_role_positions l WHERE l.account_group_id=?1 AND l.role_id=s.roleId AND l.position_id=p.id)))
        OR (((s.jobs IS NULL AND s.hasLinks=0) OR json_array_length(s.jobs)=0)
          AND p.status IN ('active','paused') AND p.title=s.title AND p.business_unit=s.center AND p.department=s.department
          AND (p.id=s.sourceJobId OR (s.sourceJobId IS NULL AND
            (SELECT count(*) FROM directory d WHERE d.sourceJobId IS NULL AND d.title=s.title AND d.center=s.center AND d.department=s.department)=1)))
      ORDER BY p.title,p.id`;
  const rows = (await db.prepare(query).bind(group, JSON.stringify(requests)).all<SourceRow>()).results;
  const excerpts = new Map(rows.map(row => [row.id,roleJdExcerpt(row.profile,"")]));
  const missing = [...excerpts].filter(([,content]) => !content).map(([id]) => id);
  const fallback = missing.length ? (await db.prepare(`SELECT l.position_id jobId,r.id,r.title,r.job_profile_payload profile,r.business_reason reason,r.version
    FROM recruitment_position_requisitions l JOIN recruitment_requisitions r ON r.account_group_id=l.account_group_id AND r.id=l.requisition_id
    WHERE l.account_group_id=?1 AND r.deleted_at='' AND l.position_id IN (SELECT value FROM json_each(?2)) ORDER BY r.title,r.id`).bind(group,JSON.stringify(missing)).all<Requisition>()).results : [];
  await Promise.all(rows.map(async row => {
    let preview = previews.get(row.positionId);
    if (!preview) { preview = {sources:[],savedKey:row.savedKey}; previews.set(row.positionId,preview); }
    const direct = excerpts.get(row.id);
    const sources = direct ? [{req:"",version:0,profile:row.profile,title:row.title,text:direct}] : fallback.filter(r => r.jobId === row.id)
      .map(r => ({req:r.id,version:r.version,profile:r.profile,title:r.title,text:roleJdExcerpt(r.profile,"") || jdFromRecruitmentReason(r.reason)})).filter(r => r.text);
    const summary=roleJdExcerpt("{}",row.summary);
    if (!sources.length && summary) sources.push({req:"",version:0,profile:row.profile,title:row.title,text:summary});
    for (const item of sources) {
      const key = JSON.stringify([row.id,item.req]);
      const digest = await commandHash([key,item.text]);
      preview.sources.push({key,jobId:row.id,title:row.title,jobVersion:row.version,requisitionId:item.req,requisitionVersion:item.version,organization:[row.center,row.department].filter(Boolean).join(" / "),
        label:jdSourceLabel(item.title,item.profile,item.text),text:item.text,digest});
    }
  }));
  for (const preview of previews.values()) {
    const names=preview.sources.map(s=>s.organization+" / "+s.label);
    for (const [index,source] of preview.sources.entries()) {
      if (names.indexOf(names[index])!==names.lastIndexOf(names[index])) source.label+=" · "+(source.requisitionId || source.jobId);
    }
    preview.sources.sort((a,b)=>a.label.localeCompare(b.label,"zh-CN") || a.key.localeCompare(b.key));
  }
  return previews;
}

export async function previewRoleJd(db:D1Database,scope:TenantScope,positionId:string,jobIds:string[] | undefined) {
  await revalidateTenantScope(db,scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const id = text(positionId);
  if (jobIds && jobIds.length > 200) throw expectedHttpError("invalid_request");
  const org=await db.prepare("SELECT id FROM ("+directory+") WHERE id=?2").bind(scope.accountGroupId,id).first("id");
  if (!org) throw expectedHttpError("resource_not_found");
  const choices = await roleJdChoices(db,scope.accountGroupId,[{positionId:id,jobs:jobIds?.map(v=>text(v))}]);
  return choices.get(id) ?? {sources:[],savedKey:""};
}

export async function withCurrentRoleJds<T extends {orgPositionId:string;standard:string}>(db:D1Database,group:string,roles:T[]) {
  const previews = await roleJdChoices(db,group,roles.map(r=>({positionId:r.orgPositionId})));
  return roles.map(role => {
    const preview = previews.get(role.orgPositionId);
    const jd = preview && selectRoleJd(preview.sources,preview.savedKey);
    return jd ? {...role,standard:jd.text} : role;
  });
}
