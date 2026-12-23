import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { normalizeRoleSkillName, readRoleStandard } from "../../lib/qualificationRoleStandard";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { isSkillLevel, legacyRoleSkill, readRoleSkills, sameSkillStandard, skillReviewStates, standardSkillAxes,
  type RoleSkillsRecord, type RoleSkillsRoster, type RoleSkillsView, type SkillRequirement, type SkillReview,
  type SkillStandardReference } from "../../lib/talent/roleSkills";
import { readSuccessionRoster, successionGroupKeys, type SuccessionRoster } from "../../lib/talent/successionRoster";
import type { TenantScope } from "../accountGroupTypes";
import { prepareRoleSkillWrites, prepareSkillAssessmentWrites, roleSkillsForPosition,
  skillAssessmentAxisCategory } from "../talentDevelopment/skills";
import { currentSuccessionRoster } from "../talentDevelopment/successionUnification";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { tenantTransactionCheck } from "../tenantTransactions";
import { mapRoleGuard, requireMapRole, type MapRole } from "./access";
import { command, text, version, type Data } from "./commands";
import { bindRoleStandard, publishedSkillStandard, roleStandardChoices } from "./roleStandards";

function snapshots(db: D1Database, group: string, roleId: string, current: number) {
  return db.prepare(`SELECT json_extract(snapshot_json,'$.roleSkills') skills,json_extract(snapshot_json,'$.successionRoster') succession,
    json_extract(snapshot_json,'$.qualificationStandard') boundStandard
    FROM tm_role_versions WHERE account_group_id=? AND role_id=? AND version=?`)
    .bind(group,roleId,current).first<{skills:string|null; succession:string|null; boundStandard:string|null}>();
}

async function roleSkillContext(db: D1Database, group: string, role: MapRole) {
  const row = await snapshots(db, group, role.id, role.version);
  const record = readRoleSkills(row?.skills);
  const bound = readRoleStandard(row?.boundStandard);
  const [shared, source, succession] = await Promise.all([
    roleSkillsForPosition(db, group, role.orgPositionId),
    publishedSkillStandard(db, group, role, bound, role.qualificationStandard),
    currentSuccessionRoster(db, group, role, readSuccessionRoster(row?.succession)),
  ]);
  const requirements = new Map(record.requirements.map(skill => [skill.id, skill]));
  for (const { id, name, requiredLevel, status, category } of shared) {
    if (category === skillAssessmentAxisCategory) continue;
    if (status === "active") requirements.set(id, { id, name, requiredLevel });
    else requirements.delete(id);
  }
  const axes = source.standard ? standardSkillAxes(source.standard, requirements.size > 0) : [];
  const assigned = new Set<string>();
  const targetSet = record.targets?.find(set => sameSkillStandard(set.standardReference, source.standard));
  const targetLevels = new Map(targetSet?.levels.map(({ skillId, level }) => [skillId, level]));
  const skills = axes.length ? axes.map(({ groupCode, ...axis }) => {
    const codes = new Set(axis.levelDetails.flatMap(detail => detail.items.flatMap(item => item.code ? [item.code] : [])));
    if (groupCode && axes.filter(item => item.groupCode === groupCode).length === 1) codes.add(groupCode);
    const linked = shared.find(skill => requirements.has(skill.id) && !assigned.has(skill.id) && codes.has(skill.linkedCriterionId ?? ""));
    const sameName = [...requirements.values()].find(skill => !assigned.has(skill.id) &&
      normalizeRoleSkillName(skill.name) === normalizeRoleSkillName(axis.name));
    const id = (linked ?? sameName)?.id ?? JSON.stringify(["skill", role.orgPositionId, axis.id]);
    assigned.add(id);
    return { ...axis, id, targetLevel: null };
  }) : [...requirements.values()].map(legacyRoleSkill);
  const standardSkills = skills.map(skill => {
    const targetLevel = targetLevels.get(skill.id);
    return targetLevel === undefined ? skill : { ...skill, targetLevel, hasManualTarget: targetLevel !== null };
  });
  return { record, source, bound, requirements: [...requirements.values()], standardSkills, targetSet, roster: succession?.roster ?? null };
}

async function readSkillRoster(
  db: D1Database, group: string, role: MapRole, assigned: SuccessionRoster | null, editable: boolean,
): Promise<RoleSkillsRoster | null> {
  if (!assigned) return null;
  const roster: RoleSkillsRoster = { incumbents: [], successors: [], highPotential: [] };
  const ids = Object.values(assigned).flat().map(employee => employee.id);
  if (!ids.length) return roster;
  const { results } = await db.prepare(`SELECT id,qualification_level qualificationLevel
    FROM employee_records WHERE account_group_id=? AND id IN (SELECT value FROM json_each(?))
      AND (?=1 OR (center_id=? AND department_id=? AND status='active' AND deleted_at=''))`)
    .bind(group, JSON.stringify(ids), Number(editable), role.centerId, role.departmentId)
    .all<{ id: string; qualificationLevel: string }>();
  const levels = new Map(results.map(({ id, qualificationLevel }) => [id, qualificationLevel.trim()]));
  for (const key of successionGroupKeys) {
    roster[key] = assigned[key].flatMap(employee => {
      const qualificationLevel = levels.get(employee.id);
      return qualificationLevel === undefined ? [] : [{ ...employee, qualificationLevel }];
    });
  }
  return roster;
}

export async function getRoleSkills(db: D1Database, scope: TenantScope, id: string): Promise<RoleSkillsView> {
  const role = await requireMapRole(db,scope,text(id),"internal");
  const editable=managesTalentDevelopment(scope.effectiveRole);
  const group=scope.accountGroupId;
  const { record, source, requirements, standardSkills, roster: assigned } = await roleSkillContext(db, group, role);
  const [available, roster] = await Promise.all([
    editable ? roleStandardChoices(db, scope) : null,
    readSkillRoster(db, group, role, assigned, editable),
  ]);
  const choices = available?.standards.filter(s =>
    s.orgPositionId === role.orgPositionId && s.centerId === role.centerId && s.departmentId === role.departmentId) ?? [];
  const oldBasisChanged = record.basis && (record.basis.id !== source.standard?.id || record.basis.version !== source.standard.version);
  const rosterIds=new Set(roster ? Object.values(roster).flat().map(person=>person.id) : []);
  const reviews = record.reviews.filter(review => rosterIds.has(review.employeeId) && (review.level || !oldBasisChanged));
  return {requirements,reviews,updatedAt:record.updatedAt,basis:record.basis,roleId:role.id,version:role.version,
    editable,standard:source.standard,standardNotice:source.notice,standardSkills,standards:choices,roster};
}

function entries(value:unknown,max:number): Data[] {
  if (!Array.isArray(value) || value.length>max || value.some(row=>!row || typeof row!=="object" || Array.isArray(row)))
    throw expectedHttpError("invalid_request");
  return value as Data[];
}

function skillPatch(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw expectedHttpError("invalid_request");
  const fields = value as Data;
  const { skillId, level } = fields;
  if (level !== null && !isSkillLevel(level)) throw expectedHttpError("invalid_request");
  return { fields, skillId: text(skillId, 512), level };
}

function skillStandard(value: unknown): SkillStandardReference {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw expectedHttpError("invalid_request");
  const { id, version } = value as Data;
  return { id: text(id), version: text(version) };
}

async function skillWriteContext(db: D1Database, scope: TenantScope, roleId: string, expected: number, reference: SkillStandardReference) {
  const role = await requireMapRole(db, scope, roleId, "internalManage");
  if (role.version !== expected) throw expectedHttpError("state_conflict");
  const context = await roleSkillContext(db, scope.accountGroupId, role);
  if (!sameSkillStandard(reference, context.source.standard)) throw expectedHttpError("state_conflict");
  const projected = !context.bound && role.qualificationStandard;
  const checks = projected ? [...context.source.checks, tenantTransactionCheck(db, `EXISTS(
    SELECT 1 FROM org_role_qualification_standards WHERE account_group_id=? AND role_id=?
      AND json_extract(snapshot,'$.id')=? AND json_extract(snapshot,'$.version')=?)`,
    scope.accountGroupId, roleId, projected.id, projected.version)] : context.source.checks;
  return { role, ...context, source: { ...context.source, checks } };
}

function updateSkillSnapshot(db: D1Database, scope: TenantScope, roleId: string, expected: number, record: RoleSkillsRecord) {
  const next = expected + 1;
  const { updatedAt } = record;
  const group = scope.accountGroupId;
  return { entity: { id: roleId, version: next }, required: [0, 1], statements: [
    db.prepare("UPDATE tm_roles SET version=?,updated_at=? WHERE account_group_id=? AND id=? AND version=?")
      .bind(next, updatedAt, group, roleId, expected),
    db.prepare(`INSERT INTO tm_role_versions(account_group_id,role_id,version,snapshot_json,actor_id,created_at)
      SELECT account_group_id,role_id,?,json_set(snapshot_json,'$.roleSkills',json(?)),?,?
      FROM tm_role_versions WHERE account_group_id=? AND role_id=? AND version=?`)
      .bind(next, JSON.stringify(record), scope.actorUserId, updatedAt, group, roleId, expected),
  ] };
}

function saveSkillTarget(db: D1Database, scope: TenantScope, input: Data, roleId: string, expected: number) {
  const { skillId, level } = skillPatch(input.target);
  const standardReference = skillStandard(input.standardReference);
  return command(db, scope, "role.skill.target", input, mapRoleGuard(scope, roleId, "internalManage"), async () => {
    const { record, source, standardSkills, targetSet } = await skillWriteContext(db, scope, roleId, expected, standardReference);
    if (!standardSkills.some(skill => skill.id === skillId)) throw expectedHttpError("state_conflict");
    const targets = (record.targets ?? []).filter(set => set !== targetSet);
    const levels = targetSet?.levels.filter(grade => grade.skillId !== skillId) ?? [];
    levels.push({ skillId, level });
    targets.push({ standardReference, levels });
    const updatedAt = new Date().toISOString();
    return { ...updateSkillSnapshot(db, scope, roleId, expected, { ...record, targets, updatedAt }), checks: source.checks };
  });
}

function saveSkillAssessment(db: D1Database, scope: TenantScope, input: Data, roleId: string, expected: number) {
  const { fields, skillId, level } = skillPatch(input.assessment);
  const employeeId = text(fields.employeeId);
  const reference = skillStandard(input.standardReference);
  const group = scope.accountGroupId;
  return command(db, scope, "role.skill.assess", input, mapRoleGuard(scope, roleId, "internalManage"), async () => {
    const { role, record, source, standardSkills, roster } = await skillWriteContext(db, scope, roleId, expected, reference);
    const skill = standardSkills.find(item => item.id === skillId);
    if (!skill || !roster || !Object.values(roster).some(people => people.some(person => person.id === employeeId))) {
      throw expectedHttpError("state_conflict");
    }
    const evidence = text(fields.evidence, 300, false);
    const reviews = record.reviews.filter(review => review.employeeId !== employeeId || review.skillId !== skillId);
    if (level) reviews.push({ employeeId, skillId, level, evidence });
    const updatedAt = new Date().toISOString();
    const update = updateSkillSnapshot(db, scope, roleId, expected, { ...record, reviews, updatedAt });
    return { ...update, checks: [
      ...source.checks,
      tenantTransactionCheck(db, "NOT EXISTS(SELECT 1 FROM role_skills WHERE account_group_id=? AND id=? AND org_position_id<>?)",
        group, skillId, role.orgPositionId),
    ], statements: [
      ...update.statements,
      db.prepare(`INSERT INTO role_skills(account_group_id,id,org_position_id,name,category,required_level,updated_at)
        VALUES(?,?,?,?,?,'',?) ON CONFLICT(account_group_id,id) DO NOTHING`)
        .bind(group, skillId, role.orgPositionId, skill.name, skillAssessmentAxisCategory, updatedAt),
      ...prepareSkillAssessmentWrites(db, group, [{ employeeId, roleSkillId: skillId, assessedLevel: level ?? "",
        standardVersionAtAssess: source.standard?.version ?? "", evidenceNote: evidence }], scope.actorUserId, updatedAt),
    ] };
  });
}

export async function saveRoleSkills(db:D1Database,scope:TenantScope,input:Data) {
  await revalidateTenantScope(db,scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const roleId=text(input.roleId),expected=version(input.version),group=scope.accountGroupId;
  if (Object.hasOwn(input, "target")) {
    if (Object.hasOwn(input, "assessment")) throw expectedHttpError("invalid_request");
    return saveSkillTarget(db, scope, input, roleId, expected);
  }
  if (Object.hasOwn(input, "assessment")) return saveSkillAssessment(db, scope, input, roleId, expected);
  const requirements:SkillRequirement[]=entries(input.requirements,50).map(row=>({
    id:text(row.id,80),name:text(row.name,120),requiredLevel:text(row.requiredLevel,160,false),
  }));
  const skillIds=new Set(requirements.map(skill=>skill.id));
  const uniqueNames=new Set(requirements.map(skill=>skill.name.normalize("NFKC").replace(/\s+/gu," ").toLowerCase()));
  if(skillIds.size!==requirements.length || uniqueNames.size!==requirements.length) throw expectedHttpError("invalid_request");
  const reviews:SkillReview[]=entries(input.reviews,800).map(row=>{
    const skillId=text(row.skillId,80), employeeId=text(row.employeeId,160);
    if (!skillIds.has(skillId)) throw expectedHttpError("invalid_request");
    if (Object.hasOwn(row, "level")) {
      if (!isSkillLevel(row.level)) throw expectedHttpError("invalid_request");
      return { skillId, employeeId, level: row.level, evidence: text(row.evidence, 300, false) };
    }
    const state=text(row.state,16);
    if (!Object.hasOwn(skillReviewStates,state)) throw expectedHttpError("invalid_request");
    return {skillId,state:state as keyof typeof skillReviewStates,employeeId,evidence:text(row.evidence,300)};
  });
  if(new Set(reviews.map(review=>JSON.stringify([review.employeeId,review.skillId]))).size!==reviews.length) throw expectedHttpError("invalid_request");
  return command(db,scope,"role.skills.save",input,mapRoleGuard(scope,roleId,"internalManage"),async()=>{
    const role=await requireMapRole(db,scope,roleId,"internalManage");
    if (role.version!==expected) throw expectedHttpError("state_conflict");
    // Every saved set has a published standard from this exact organization position.
    const binding=await bindRoleStandard(db,scope,{id:role.orgPositionId,centerId:role.centerId,departmentId:role.departmentId},input.standardReference);
    const row=await snapshots(db,group,roleId,expected);
    const roster=(await currentSuccessionRoster(db,group,role,readSuccessionRoster(row?.succession)))?.roster;
    const employeeIds=new Set(roster ? Object.values(roster).flat().map(employee=>employee.id) : []);
    if(reviews.some(review=>!employeeIds.has(review.employeeId))) throw expectedHttpError("state_conflict");
    const previous=readRoleSkills(row?.skills);
    const sameStandard=previous.basis?.id===binding.standard.id && previous.basis?.version===binding.standard.version;
    const previousReviews=new Map(previous.reviews.map(review=>[JSON.stringify([review.employeeId,review.skillId]),review]));
    const shared=await roleSkillsForPosition(db,group,role.orgPositionId);
    const existingSkills=new Set(shared.map(skill=>skill.id));
    const changedReviews=reviews.filter(review=>{
      const prior=previousReviews.get(JSON.stringify([review.employeeId,review.skillId]));
      return !sameStandard || !existingSkills.has(review.skillId) || !prior || prior.state!==review.state ||
        prior.level !== review.level || prior.evidence!==review.evidence;
    });
    const updatedAt=new Date().toISOString(),next=expected+1;
    return {entity:{id:roleId,version:next},required:[0,1],checks:binding.checks,statements:[
      db.prepare("UPDATE tm_roles SET version=?,updated_at=? WHERE account_group_id=? AND id=? AND version=?")
        .bind(next,updatedAt,group,roleId,expected),
      db.prepare(`INSERT INTO tm_role_versions(account_group_id,role_id,version,snapshot_json,actor_id,created_at)
        SELECT account_group_id,role_id,?,json_set(snapshot_json,'$.qualificationStandard',json(?),'$.roleSkills',json(?)),?,?
        FROM tm_role_versions WHERE account_group_id=? AND role_id=? AND version=?`)
        .bind(next,JSON.stringify(binding.standard),JSON.stringify({...previous,requirements,reviews,updatedAt,
          basis:{id:binding.standard.id,version:binding.standard.version}}),scope.actorUserId,updatedAt,group,roleId,expected),
      ...prepareRoleSkillWrites(db,group,role.orgPositionId,requirements,updatedAt),
      ...prepareSkillAssessmentWrites(db,group,changedReviews.map(review=>({
        employeeId:review.employeeId,roleSkillId:review.skillId,assessedLevel:review.level ?? review.state,
        standardVersionAtAssess:binding.standard.version,evidenceNote:review.evidence,
      })),scope.actorUserId,updatedAt),
    ]};
  });
}
