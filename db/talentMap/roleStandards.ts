import {listRoleStandards} from '../roleStandards';
import {readStoredStandards} from '../roleStandardStorage';
import {managesTalentDevelopment} from '../talentDevelopmentAccess';
import {revalidateTenantScope} from '../../app/auth/accountGroupContext';
import {expectedHttpError} from '../../lib/server/httpErrors';
import {QUALIFICATION_SHARED_WORKSPACE_KEY,type RoleStandard,type StandardClause,type StandardDetailLevel} from '../../lib/qualificationRoleStandard';
import type {TenantScope} from '../accountGroupTypes';
import {tenantTransactionCheck} from '../tenantTransactions';

type Source = {id?:string;status?:string;version?:string;position?:string;positionId?:string;centerId?:string;departmentId?:string;
  centerName?:string;departmentName?:string;jobFamily?:string;levels?:unknown[]};
const text = (value:unknown) => typeof value === 'string' ? value.trim() : '';

function summary(source: Source): RoleStandard | null {
  if (![source.id,source.version,source.position,source.positionId,source.centerId,source.departmentId].every(text)) return null;
  const requirements = new Set<string>();
  const levels: NonNullable<RoleStandard["levels"]> = [];
  const detailLevels: StandardDetailLevel[] = [];
  for (const level of source.levels ?? []) {
    if (!level || typeof level !== 'object') continue;
    const record = level as {level?:unknown;summary?:unknown;requirements?:Partial<StandardClause>[]};
    const prefix = text(record.level);
    const clauses = Array.isArray(record.requirements) ? record.requirements.flatMap(r => {
      const description = text(r?.description);
      if (!description) return [];
      return [{ category: r.category, groupCode: text(r.groupCode), dimension: text(r.dimension),
        name: text(r.name), code: text(r.code), description }];
    }) : [];
    const lines = clauses.map(clause => clause.description);
    if (prefix) levels.push({ level: prefix, summary: text(record.summary), requirementCount: lines.length });
    if (clauses.length || text(record.summary)) detailLevels.push({ level: prefix, summary: text(record.summary), requirements: clauses });
    for (const line of lines.length ? lines : [text(record.summary)].filter(Boolean)) {
      const requirement = prefix ? prefix+' · '+line : line;
      requirements.add(requirement);
    }
  }
  return {id:source.id!,version:source.version!,title:source.position!,orgPositionId:text(source.positionId),
    centerId:text(source.centerId),departmentId:text(source.departmentId),centerName:text(source.centerName),
    departmentName:text(source.departmentName),jobFamily:text(source.jobFamily),levels,detailLevels,requirements:[...requirements]};
}

type OrganizationPosition = Pick<RoleStandard, "orgPositionId" | "centerId" | "departmentId">;
type WorkspaceSources = { version: number; updated_at: string; standards: string | null };

async function workspaceStandardSources(db: D1Database, group: string, filter: { ids: string[] } | OrganizationPosition, includeRetired = false) {
  const byId = "ids" in filter;
  const selector = byId ? "json_extract(s.value,'$.id') IN (SELECT value FROM json_each(?))"
    : "json_extract(s.value,'$.positionId')=? AND json_extract(s.value,'$.centerId')=? AND json_extract(s.value,'$.departmentId')=?";
  const args = byId ? [JSON.stringify(filter.ids)] : [filter.orgPositionId, filter.centerId, filter.departmentId];
  const row = await db.prepare(`SELECT w.version,w.updated_at,(SELECT json_group_array(json(s.value))
    FROM json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.standards') s
    WHERE s.type='object' AND (json_extract(s.value,'$.status')='published'
      OR (?=1 AND json_extract(s.value,'$.status')='retired')) AND ${selector}
      AND NOT EXISTS(SELECT 1 FROM role_standards rs WHERE rs.account_group_id=w.account_group_id AND rs.id=json_extract(s.value,'$.id'))) standards
    FROM qualification_workspaces w WHERE w.account_group_id=? AND w.username=?`)
    .bind(Number(includeRetired), ...args, group, QUALIFICATION_SHARED_WORKSPACE_KEY).first<WorkspaceSources>();
  return { row, standards: row?.standards ? JSON.parse(row.standards) as Source[] : [] };
}

function samePosition(standard: RoleStandard, position: OrganizationPosition) {
  return standard.orgPositionId === position.orgPositionId && standard.centerId === position.centerId
    && standard.departmentId === position.departmentId;
}

export async function publishedSkillStandard(
  db: D1Database, group: string, position: OrganizationPosition, bound: RoleStandard | null, projected?: RoleStandard | null,
) {
  const reference = bound ?? projected;
  const current = await readStoredStandards(db, group, reference ? { id: reference.id } : { orgPositionId: position.orgPositionId, status: "published" });
  const legacy = reference && current.length ? null : await workspaceStandardSources(db, group, reference ? { ids: [reference.id] } : position);
  const revisions = new Map(current.map(source => [source.id, source.revision]));
  const matches = [...current, ...(legacy?.standards ?? [])].flatMap(source => {
    if (source.status !== "published") return [];
    const standard = summary(source);
    if (!standard || !samePosition(standard, position) || (reference && reference.version !== standard.version)) return [];
    return [{ standard, revision: revisions.get(standard.id) }];
  });
  if (matches.length !== 1) return {
    standard: null, checks: [],
    notice: bound ? "该岗位绑定的任职资格标准版本当前不可用。"
      : matches.length > 1 ? "该岗位有多个已发布标准，请先明确绑定版本。" : "该岗位暂无适用的已发布任职资格标准。",
  };
  const [{ standard, revision }] = matches;
  const checks = revision !== undefined
    ? [tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=? AND id=? AND revision=? AND status='published')",
      group, standard.id, revision)]
    : [tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=? AND username=? AND version=? AND updated_at=?)
        AND NOT EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=? AND id=?)`,
      group, QUALIFICATION_SHARED_WORKSPACE_KEY, legacy!.row!.version, legacy!.row!.updated_at, group, standard.id)];
  return { standard, checks, notice: "" };
}

/** Restore published structure for existing snapshots without changing the frozen version or flat text. */
export async function roleStandardDetailsByVersion(db: D1Database, group: string, snapshots: Array<RoleStandard | null>) {
  const ids = [...new Set(snapshots.flatMap(s => s && !s.detailLevels?.length ? [s.id] : []))];
  const details = new Map<string, RoleStandard | null>();
  if (!ids.length) return details;
  const [stored, legacy] = await Promise.all([readStoredStandards(db, group, { ids }),
    workspaceStandardSources(db, group, { ids }, true)]);
  for (const source of [...stored, ...legacy.standards]) {
    if (source.status !== "published" && source.status !== "retired") continue;
    const standard = summary(source);
    if (!standard) continue;
    const key = JSON.stringify([standard.id, standard.version]);
    details.set(key, details.has(key) ? null : standard);
  }
  return details;
}

export function addRoleStandardDetails(snapshot: RoleStandard | null, sources: Map<string, RoleStandard | null>) {
  if (!snapshot || snapshot.detailLevels?.length) return snapshot;
  const source = sources.get(JSON.stringify([snapshot.id, snapshot.version]));
  if (!source || source.title !== snapshot.title || !samePosition(source, snapshot)) return snapshot;
  const pinnedPrefix = snapshot.requirements.length === 3 && source.requirements.length >= 3;
  if ((!pinnedPrefix && snapshot.requirements.length !== source.requirements.length) ||
      !snapshot.requirements.every((line, index) => line === source.requirements[index])) return snapshot;
  return { ...snapshot, detailLevels: source.detailLevels };
}

/** Only role governance sees the picker. Binding a version explicitly shares just its displayed requirements. */
export async function roleStandardChoices(db:D1Database,scope:TenantScope) {
  await revalidateTenantScope(db,scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError('access_denied');
  const row=await db.prepare(`SELECT w.version,w.updated_at,(SELECT json_group_array(json(s.value))
      FROM json_each(CASE WHEN json_valid(w.payload) THEN w.payload ELSE '{}' END,'$.standards') s
      WHERE s.type='object' AND json_extract(s.value,'$.status')='published'
        AND NOT EXISTS(SELECT 1 FROM role_standards rs WHERE rs.account_group_id=w.account_group_id AND rs.id=json_extract(s.value,'$.id'))) standards
    FROM qualification_workspaces w WHERE w.account_group_id=? AND w.username=?`).bind(scope.accountGroupId,QUALIFICATION_SHARED_WORKSPACE_KEY)
    .first<{version:number;updated_at:string;standards:string|null}>();
  const source:unknown=row?.standards ? JSON.parse(row.standards) : [];
  const declared = Array.isArray(source) ? source.filter((v):v is Source=>v && typeof v==='object' && v.status==='published') : [];
  const unique=new Map<string,Source|null>();
  for(const s of declared){
    const key=JSON.stringify([s.id,s.version]);
    unique.set(key,unique.has(key)?null:s);
  }
  const relational = await listRoleStandards(db,scope,{status:'published'});
  const revisions = new Map(relational.map(s=>[s.id,s.revision]));
  const standards:RoleStandard[]=relational.flatMap(s=>{const entry=summary(s); return entry ? [entry] : [];});
  for(const s of unique.values()){
    const entry=s && summary(s);
    if(entry && !revisions.has(entry.id)) standards.push(entry);
  }
  return {standards,revisions,version:row?.version,updatedAt:row?.updated_at};
}

export async function bindRoleStandard(db:D1Database,scope:TenantScope,org:{id:string;centerId:string;departmentId:string},selection:unknown) {
  const ref=selection as {id?:unknown;version?:unknown}|null;
  if(!ref || typeof ref.id!=='string' || typeof ref.version!=='string') throw expectedHttpError('invalid_request');
  const source=await roleStandardChoices(db,scope);
  const standard=source.standards.find(s=>s.orgPositionId===org.id && s.centerId===org.centerId && s.departmentId===org.departmentId && s.id===ref.id && s.version===ref.version);
  if(!standard) throw expectedHttpError('state_conflict');
  const revision=source.revisions.get(standard.id);
  const sourceCheck=revision
    ? tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=? AND id=? AND revision=? AND status='published')",scope.accountGroupId,standard.id,revision)
    : tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=? AND username=? AND version=? AND updated_at=?)
        AND NOT EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=? AND id=?)`,
      scope.accountGroupId,QUALIFICATION_SHARED_WORKSPACE_KEY,source.version,source.updatedAt,scope.accountGroupId,standard.id);
  return {standard,checks:[
    sourceCheck,
    tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 FROM tm_role_versions v JOIN tm_roles r ON r.account_group_id=v.account_group_id AND r.id=v.role_id
      WHERE v.account_group_id=? AND r.org_position_id=? AND json_extract(v.snapshot_json,'$.qualificationStandard.id')=?
        AND json_extract(v.snapshot_json,'$.qualificationStandard.version')=? AND (json_extract(v.snapshot_json,'$.qualificationStandard.title')<>?
          OR (json_extract(v.snapshot_json,'$.qualificationStandard.requirements')<>?
            AND json_extract(v.snapshot_json,'$.qualificationStandard.requirements')<>?)))`,
      scope.accountGroupId,org.id,standard.id,standard.version,standard.title,JSON.stringify(standard.requirements),
      // Versions bound before 0165 pinned at most three lines. Preserve their frozen prefix during expansion.
      standard.requirements.length>3 ? JSON.stringify(standard.requirements.slice(0,3)) : JSON.stringify(standard.requirements))
  ]};
}
