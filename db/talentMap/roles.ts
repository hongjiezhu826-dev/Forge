import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { DomainError, expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import {
  currentMapRoles,
  directoryFrom,
  roleColumns,
  rolePermission,
  type MapRole,
} from "./access";
import { insertCompany } from "./sourcing";
import { roleJdChoices } from "./roleJd";
import { selectRoleJd } from "../../lib/talent/roleJdExcerpt";
import { command, text, version, type Data } from "./commands";
import {readRoleStandard} from "../../lib/qualificationRoleStandard";
import {addRoleStandardDetails,bindRoleStandard,roleStandardChoices,roleStandardDetailsByVersion} from "./roleStandards";
import { bindPublishedStandardOrganization, findPublishedStandardForMap } from "../roleStandardOrgBinding";
import {jobPrefix, mapPositions, type MapPosition} from "./positionDirectory";
import {sourcingJobPosition} from "./sourcingJobs";
import {readSuccessionRoster} from "../../lib/talent/successionRoster";

export type VisibleRole = MapRole & {
  internal: number;
  internalManage: number;
  external: number;
  externalManage: number;
};
export async function listMapRoles(
  db: D1Database,
  scope: TenantScope,
  search?: string,
): Promise<VisibleRole[]> {
  await revalidateTenantScope(db, scope);
  const internal = rolePermission(scope, "internal"),
    manage = rolePermission(scope, "internalManage"),
    external = rolePermission(scope, "external"),
    externalManage = rolePermission(scope, "externalManage");
  const roles = (
    await db
      .prepare(
        `SELECT * FROM (SELECT ${roleColumns},(${internal.sql}) internal,(${manage.sql}) internalManage,
    (${external.sql}) external,(${externalManage.sql}) externalManage FROM ${currentMapRoles} r WHERE r.account_group_id=?)
    WHERE (internal OR external) ${search === undefined ? "" : "AND instr(lower(title || ' ' || centerName || ' ' || departmentName),lower(?))>0"}
    ORDER BY centerName,departmentName,title,id ${search === undefined ? "" : "LIMIT 8"}`,
      )
      .bind(
        ...internal.bindings,
        ...manage.bindings,
        ...external.bindings,
        ...externalManage.bindings,
        scope.accountGroupId,
        ...(search === undefined ? [] : [search]),
      )
      .all<VisibleRole>()
  ).results.map(role=>({...role,qualificationStandard:readRoleStandard(role.qualificationStandard)}));
  const details = await roleStandardDetailsByVersion(db, scope.accountGroupId, roles.map(role => role.qualificationStandard));
  return roles.map(role => ({ ...role, qualificationStandard: addRoleStandardDetails(role.qualificationStandard, details) }));
}
function ids(input: unknown) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 200)
    throw expectedHttpError("invalid_request");
  return [...new Set(input.map((value) => text(value, 160)))].sort();
}
type Option = {
  id: string;
  title: string;
  centerId: string;
  departmentId: string;
  centerName: string;
  departmentName: string;
};
const directoryQuery = `SELECT p.id,p.label title,c.id centerId,d.id departmentId,c.label centerName,d.label departmentName
  ${directoryFrom}
  WHERE p.account_group_id=? AND p.kind='position' AND p.status='active'`;

export async function mapSetup(db: D1Database, scope: TenantScope) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole))
    throw expectedHttpError("access_denied");
  const group = scope.accountGroupId;
  const [positions, departments, recruitment, people, grants, links, storedRoles] =
    await Promise.all([
      db
        .prepare(
          directoryQuery +
            " ORDER BY c.sort_order,d.sort_order,p.sort_order,title",
        )
        .bind(group)
        .all<Option>(),
      db
        .prepare(
          "SELECT d.id,d.label name,c.id centerId,c.label centerName FROM forge_organization_options d JOIN forge_organization_options c ON c.account_group_id=d.account_group_id AND c.id=d.center_id WHERE d.account_group_id=? AND d.kind='department' AND d.status='active' AND c.kind='center' AND c.status='active' ORDER BY c.sort_order,d.sort_order,d.label",
        )
        .bind(group)
        .all<{
          id: string;
          name: string;
          centerId: string;
          centerName: string;
        }>(),
      db
        .prepare(
          "SELECT id,title,business_unit centerName,department departmentName,version FROM recruitment_positions WHERE account_group_id=? AND deleted_at='' AND status='active' ORDER BY title,id",
        )
        .bind(group)
        .all<{
          id: string;
          title: string;
          centerName: string;
          departmentName: string;
          version: number;
        }>(),
      db
        .prepare(
          `SELECT u.username,CASE WHEN u.display_name='' THEN u.username ELSE u.display_name END name,
      (m.role IN ('owner','site_admin','hrvp','hr_specialist')) recruiting
      FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id WHERE m.account_group_id=? AND m.status='active' AND u.status='active' AND m.role<>'visitor' ORDER BY name`,
        )
        .bind(group)
        .all<{ username: string; name: string; recruiting: number }>(),
      db
        .prepare(
          "SELECT role_id roleId,kind,username FROM tm_role_members WHERE account_group_id=? ORDER BY username",
        )
        .bind(group)
        .all<{ roleId: string; kind: string; username: string }>(),
      db
        .prepare(
          `SELECT l.role_id roleId,l.position_id positionId,p.title,p.business_unit centerName,p.department departmentName
           FROM tm_role_positions l LEFT JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
           WHERE l.account_group_id=? ORDER BY l.position_id`,
        )
        .bind(group)
        .all<{ roleId: string; positionId: string; title: string | null; centerName: string | null; departmentName: string | null }>(),
      db.prepare(`SELECT ${roleColumns} FROM ${currentMapRoles} r WHERE r.account_group_id=?`).bind(group).all<MapRole>(),
    ]);
  return {
    standards: (await roleStandardChoices(db,scope)).standards,
    positions: [...positions.results,...storedRoles.results.filter(r=>r.orgPositionId.startsWith(jobPrefix)).map(r=>({
      id:r.orgPositionId,title:r.title,centerId:r.centerId,centerName:r.centerName,departmentId:r.departmentId,departmentName:r.departmentName,
    }))],
    departments: departments.results,
    recruitment: recruitment.results,
    people: people.results,
    members: grants.results,
    links: links.results,
    roles: storedRoles.results.map(role => ({ ...role, qualificationStandard: readRoleStandard(role.qualificationStandard) })),
  };
}

export async function saveRole(
  db: D1Database,
  scope: TenantScope,
  input: Data,
) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole))
    throw expectedHttpError("access_denied");
  const registering = input.action === "register_sourcing_role";
  const starting = registering || input.action === "start_sourcing";
  const part = !starting ? input.section : undefined;
  if (part !== undefined && part !== "settings" && part !== "access") throw expectedHttpError("invalid_request");
  const jobId = registering && input.recruitmentPositionId !== undefined ? text(input.recruitmentPositionId) : "";
  const standardId = registering ? "" : text(input.roleStandardId, 160, false);
  const requested = jobId ? "" : text(input.positionId, 160, !standardId);
  const expected = starting ? 0 : version(input.version ?? (standardId && !requested ? 0 : undefined));
  const group = scope.accountGroupId;
  return command(
    db,
    scope,
    registering ? "register_sourcing_role" : starting ? "start_sourcing" : "role",
    input,
    { sql: "1", bindings: [] },
    async () => {
      let requestedPosition = requested;
      let reference = input.standardReference;
      if (standardId && !requestedPosition) {
        const standard = await findPublishedStandardForMap(db, group, standardId);
        if (!standard) throw expectedHttpError("resource_not_found");
        const fields = await bindPublishedStandardOrganization(db, scope, standard);
        requestedPosition = fields.positionId;
        reference = { id: standard.id, version: standard.version };
      }
      const source = jobId ? await sourcingJobPosition(db,group,jobId) : undefined;
      const directoryPosition = source?.position ?? await db.prepare(`SELECT id,title,centerId,departmentId,centerName,departmentName FROM ${mapPositions} o WHERE o.account_group_id=? AND o.id=?
        AND (o.sourceJobId IS NULL OR EXISTS(SELECT 1 FROM tm_roles r WHERE r.account_group_id=o.account_group_id AND r.org_position_id=o.id))`)
        .bind(group,requestedPosition).first<MapPosition>();
      if (!directoryPosition) throw expectedHttpError("resource_not_found");
      const {id:positionKey,title,centerId,departmentId,centerName,departmentName}=directoryPosition;
      const org:MapPosition={id:positionKey,title,centerId,departmentId,centerName,departmentName};
      const positionId=org.id;
      const previous = await db
        .prepare(
          `SELECT r.id,r.version,r.standard,r.owner_username owner,json_extract(v.snapshot_json,'$.jdSource') jdSource,json_extract(v.snapshot_json,'$.qualificationStandard') shared,
            json_extract(v.snapshot_json,'$.sourcingRecruitmentId') sourcingJob,
            json_extract(v.snapshot_json,'$.successionRoster') successionRoster,
            json_extract(v.snapshot_json,'$.roleSkills') roleSkills FROM tm_roles r
            LEFT JOIN tm_role_versions v ON v.account_group_id=r.account_group_id AND v.role_id=r.id AND v.version=r.version
            WHERE r.account_group_id=? AND r.org_position_id=?`,
        )
        .bind(group, positionId)
        .first<{ id: string; version: number; standard: string; owner: string; jdSource:string | null; shared: string | null; sourcingJob:string|null; successionRoster: string | null; roleSkills: string | null }>();
      if (!starting && (previous?.version ?? 0) !== expected)
        throw expectedHttpError("state_conflict");
      if (part === "access" && (!previous || !Array.isArray(input.internalManagers) || !Array.isArray(input.recruiters)))
        throw expectedHttpError("invalid_request");
      const [members, positions] = previous && part ? await Promise.all([
        db.prepare("SELECT kind,username FROM tm_role_members WHERE account_group_id=? AND role_id=? ORDER BY username").bind(group,previous.id)
          .all<{ kind: string; username: string }>().then(rows => rows.results),
        db.prepare("SELECT position_id id FROM tm_role_positions WHERE account_group_id=? AND role_id=? ORDER BY position_id").bind(group,previous.id)
          .all<{ id: string }>().then(rows => rows.results.map(row => row.id)),
      ]) : [[], []];
      const originalInternal = members.filter(m => m.kind === "internal").map(m => m.username);
      const originalExternal = members.filter(m => m.kind === "external").map(m => m.username);
      const internal = part === "settings" ? originalInternal : starting ? [] : ids(input.internalManagers);
      const recruiters = part === "settings" ? originalExternal : starting ? [] : ids(input.recruiters);
      const preserveLinks = part === "access" || (part === "settings" && input.recruitmentPositionIds === undefined);
      const links = preserveLinks ? positions : starting ? (jobId ? [jobId] : []) : ids(input.recruitmentPositionIds);
      // A recruiting-backed role always retains its own vacancy when the user edits related positions.
      if (!starting && positionId.startsWith(jobPrefix)) {
        const origin=positionId.slice(jobPrefix.length);
        if (!links.includes(origin)) links.push(origin);
      }
      const preview = part === "access" || (starting && previous) ? undefined :
        (await roleJdChoices(db,group,[{positionId,jobs:links}])).get(positionId);
      const requestedJd = text(input.jdSource,500,false);
      const jd = preview && selectRoleJd(preview.sources, requestedJd || previous?.jdSource || "");
      if (requestedJd && (!jd || jd.key !== requestedJd || jd.digest !== input.jdDigest)) {
        throw new DomainError({status:409,code:"ROLE_JD_CHANGED",reasonCode:"role_jd_changed",publicMessage:"招聘 JD 已变更，请核对最新原文再保存。"});
      }
      if (part === "settings" && preview && preview.sources.length > 1 && !jd)
        throw expectedHttpError("invalid_request");
      const standard = part === "access" ? previous!.standard : jd?.text ?? (starting ? "" : text(input.standard,Math.max(4000,previous?.standard.length ?? 0),false));
      const sourceKey = part === "access" ? previous!.jdSource : jd?.key;
      const successionRoster = readSuccessionRoster(previous?.successionRoster);
      const id = previous?.id ?? crypto.randomUUID(),
        next = expected + 1,
        now = new Date().toISOString(),
        owner = part ? previous?.owner || scope.actorUsername : starting ? scope.actorUsername : text(input.ownerUsername || scope.actorUsername);
      const checks = [
        tenantTransactionCheck(
          db,
          `EXISTS(SELECT 1 FROM ${mapPositions} o WHERE o.account_group_id=? AND id=? AND centerId=? AND departmentId=? AND title=?)`,
          group,
          positionId,
          org.centerId,
          org.departmentId,
          org.title,
        ),
      ];
      if (source) checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=? AND version=? AND status='active' AND deleted_at='')`,group,jobId,source.job.version));
      if (source && !source.linked) checks.push(tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 FROM tm_role_positions l
        JOIN tm_roles r ON r.account_group_id=l.account_group_id AND r.id=l.role_id JOIN ${mapPositions} o ON o.account_group_id=r.account_group_id AND o.id=r.org_position_id
        WHERE l.account_group_id=? AND l.position_id=? AND l.role_id<>?)`,group,jobId,id));
      if (jd) {
        checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')",group,jd.jobId,jd.jobVersion));
        if (jd.requisitionId) checks.push(tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM recruitment_position_requisitions l JOIN recruitment_requisitions q ON q.account_group_id=l.account_group_id AND q.id=l.requisition_id WHERE l.account_group_id=? AND l.position_id=? AND q.id=? AND q.version=? AND q.deleted_at='')",group,jd.jobId,jd.requisitionId,jd.requisitionVersion));
      }
      let qualificationStandard = readRoleStandard(previous?.shared);
      if (reference !== undefined && (!starting || Boolean(standardId && !requested)) && part !== "access") {
        if (reference === null) qualificationStandard = null;
        else {
          const binding = await bindRoleStandard(db,scope,org,reference);
          qualificationStandard = binding.standard;
          checks.push(...binding.checks);
        }
      }
      if (registering && previous) {
        if (jobId && !await db.prepare("SELECT 1 FROM tm_role_positions WHERE account_group_id=? AND role_id=? AND position_id=?")
          .bind(group,previous.id,jobId).first()) {
          const updated=previous.version+1;
          const statements=[
            db.prepare("UPDATE tm_roles SET version=?,updated_at=? WHERE account_group_id=? AND id=? AND version=?")
              .bind(updated,now,group,previous.id,previous.version),
            db.prepare("INSERT INTO tm_role_positions(account_group_id,role_id,position_id) VALUES(?,?,?)").bind(group,previous.id,jobId),
            db.prepare(`INSERT INTO tm_role_versions(account_group_id,role_id,version,snapshot_json,actor_id,created_at)
              SELECT account_group_id,role_id,?,json_set(snapshot_json,'$.sourcingRecruitmentId',?,
                '$.recruitmentPositionIds',json((SELECT json_group_array(position_id) FROM tm_role_positions WHERE account_group_id=? AND role_id=?))),
                ?,? FROM tm_role_versions WHERE account_group_id=? AND role_id=? AND version=?`)
              .bind(updated,jobId,group,previous.id,scope.actorUserId,now,group,previous.id,previous.version),
          ];
          return {entity:{id:previous.id,version:updated},statements,checks,required:[0,1,2]};
        }
        return { entity: { id:previous.id, version:previous.version }, statements: [], checks };
      }
      const company = input.action === "start_sourcing"
        ? insertCompany(db, group, id, crypto.randomUUID(), input, scope.actorUsername, now)
        : null;
      if (company && previous) {
        return { entity: previous, statements: company, checks, required: [0] };
      }
      const checkInternal = part ? internal.filter(name => !originalInternal.includes(name)) : internal;
      const checkRecruiters = part ? recruiters.filter(name => !originalExternal.includes(name)) : recruiters;
      const checkOwner = part && previous ? [] : [owner];
      for (const username of new Set([...checkOwner, ...checkInternal, ...checkRecruiters])) {
        checks.push(
          tenantTransactionCheck(
            db,
            `EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
        WHERE m.account_group_id=? AND m.status='active' AND m.role<>'visitor' AND u.status='active' AND u.username=? COLLATE NOCASE)
        OR (?=1 AND ?=? COLLATE NOCASE)`,
            group,
            username,
            scope.platformRole === "platform_owner" ? 1 : 0,
            username,
            scope.actorUsername,
          ),
        );
      }
      for (const username of checkRecruiters)
        checks.push(
          tenantTransactionCheck(
            db,
            `EXISTS(SELECT 1 FROM account_group_memberships m JOIN forge_users u ON u.id=m.user_id WHERE m.account_group_id=?
              AND u.username=? COLLATE NOCASE AND u.status='active' AND m.status='active' AND m.role IN ('owner','site_admin','hrvp','hr_specialist'))`,
            group,
            username,
          ),
        );
      for (const key of links.filter(key => !part || !positions.includes(key)))
        checks.push(
          tenantTransactionCheck(
            db,
            "EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=? AND status='active' AND deleted_at='')",
            group,
            key,
          ),
        );
      const values = [
        org.centerId,
        org.departmentId,
        org.title,
        org.centerName,
        org.departmentName,
        standard,
        owner,
        next,
        now,
      ];
      const write = previous
        ? db
            .prepare(
              "UPDATE tm_roles SET center_id=?,department_id=?,title=?,center_name=?,department_name=?,standard=?,owner_username=?,version=?,updated_at=? WHERE account_group_id=? AND id=? AND version=?",
            )
            .bind(...values, group, id, expected)
        : db
            .prepare(
              "INSERT INTO tm_roles(center_id,department_id,title,center_name,department_name,standard,owner_username,version,updated_at,account_group_id,id,org_position_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            )
            .bind(...values, group, id, positionId);
      const statements = [write];
      if (part !== "settings") statements.push(db
          .prepare(
            "DELETE FROM tm_role_members WHERE account_group_id=? AND role_id=?",
          )
          .bind(group, id));
      if (!preserveLinks) statements.push(db
          .prepare(
            "DELETE FROM tm_role_positions WHERE account_group_id=? AND role_id=?",
          )
          .bind(group, id));
      if (part !== "settings") for (const [kind, names] of [
        ["internal", internal],
        ["external", recruiters],
      ] as const)
        for (const username of names) {
          statements.push(
            db
              .prepare("INSERT INTO tm_role_members VALUES(?,?,?,?)")
              .bind(group, id, kind, username),
          );
        }
      if (!preserveLinks) for (const p of links)
        statements.push(
          db
            .prepare("INSERT INTO tm_role_positions VALUES(?,?,?)")
            .bind(group, id, p),
        );
      statements.push(
        db
          .prepare("INSERT INTO tm_role_versions VALUES(?,?,?,?,?,?)")
          .bind(
            group,
            id,
            next,
            JSON.stringify({
              org,
              standard,
              ...(sourceKey && {jdSource:sourceKey}),
              ...(qualificationStandard ? {qualificationStandard} : {}),
              ...(successionRoster ? {successionRoster} : {}),
              ...(previous?.roleSkills && {roleSkills:JSON.parse(previous.roleSkills)}),
              owner,
              internal,
              recruiters,
              recruitmentPositionIds: links,
              ...(jobId ? {sourcingRecruitmentId:jobId} : previous?.sourcingJob && links.includes(previous.sourcingJob) ? {sourcingRecruitmentId:previous.sourcingJob} : {}),
            }),
            scope.actorUserId,
            now,
          ),
      );
      if (company) statements.push(...company);
      return {
        entity: { id, version: next },
        statements,
        checks,
        required: [0],
      };
    },
  );
}

export async function deleteRole(db: D1Database, scope: TenantScope, input: Data) {
  await revalidateTenantScope(db, scope);
  if (!managesTalentDevelopment(scope.effectiveRole))
    throw expectedHttpError("access_denied");
  const roleId = text(input.roleId), expected = version(input.version);
  if (expected <= 0) throw expectedHttpError("invalid_request");
  const group = scope.accountGroupId;
  return command(db, scope, "delete_role", input, { sql: "1", bindings: [] }, async () => {
    const existing = await db.prepare("SELECT id,version FROM tm_roles WHERE account_group_id=? AND id=?")
      .bind(group, roleId).first<{ id: string; version: number }>();
    if (!existing) throw expectedHttpError("resource_not_found");
    if (existing.version !== expected) throw expectedHttpError("state_conflict");

    const companies = "SELECT id FROM tm_companies WHERE account_group_id=?1 AND role_id=?2";
    const leads = "SELECT id FROM tm_leads WHERE account_group_id=?1 AND role_id=?2";
    const position = "SELECT org_position_id FROM tm_roles WHERE account_group_id=?1 AND id=?2";
    const companyContacts = `SELECT id FROM tm_company_contacts WHERE account_group_id=?1 AND company_id IN (${companies})`;
    const referralContacts = `SELECT id FROM tm_referral_contacts WHERE account_group_id=?1 AND org_position_id=(${position})`;
    const ownedRows = (table: string, where: string) =>
      db.prepare(`DELETE FROM ${table} WHERE account_group_id=?1 AND ${where}`).bind(group, roleId);
    const eventEntities = [
      ["company", companies], ["lead", leads],
      ["company_contact", companyContacts],
      ["referral_contact", referralContacts],
      ["followup", `SELECT id FROM tm_followups WHERE account_group_id=?1 AND lead_id IN (${leads})`],
    ];
    const statements = [
      ...eventEntities.map(([kind, ids]) => ownedRows("tm_sourcing_record_events", `entity_type='${kind}' AND entity_id IN (${ids})`)),
      ownedRows("shared_external_contacts", `(id IN (${companyContacts}) OR id IN (${referralContacts}))`),
      ownedRows("role_target_companies", "role_id=?2"),
      ownedRows("person_lifecycle_links", `lead_id IN (${leads})`),
      ownedRows("tm_followups", `lead_id IN (${leads})`),
      ownedRows("tm_transfers", `lead_id IN (${leads})`),
      ownedRows("tm_leads", "role_id=?2"),
      ownedRows("tm_company_contacts", `company_id IN (${companies})`),
      ownedRows("tm_companies", "role_id=?2"),
      ownedRows("tm_referral_contacts", `org_position_id=(${position})`),
      ownedRows("tm_review_entries", "role_id=?2"),
      // Department periods also hold nominations, development actions and cross-role priority decisions.
      db.prepare(`UPDATE tm_review_periods SET version=version+1, document=json_set(
        json_remove(document,(SELECT fullkey FROM json_each(document,'$.roles') WHERE value->>'$.id'=?2)),
        '$.priorities',(SELECT json_group_array(json(value)) FROM json_each(document,'$.priorities') p
          WHERE p.value->>'$.roleId'<>?2 AND NOT EXISTS(SELECT 1 FROM json_each(p.value,'$.candidates') WHERE value=?2)))
        WHERE account_group_id=?1 AND EXISTS(SELECT 1 FROM json_each(document,'$.roles') WHERE value->>'$.id'=?2)`)
        .bind(group, roleId),
      prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true}),
      ...["tm_handoffs", "tm_role_members", "tm_role_positions", "tm_role_versions"].map(table => ownedRows(table, "role_id=?2")),
      db.prepare("DELETE FROM tm_roles WHERE account_group_id=? AND id=? AND version=?").bind(group, roleId, expected),
    ];
    return { entity: existing, statements, required: [statements.length - 1] };
  });
}
