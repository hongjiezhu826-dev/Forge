import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import type { TenantScope } from "../accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { resolveRecruitmentScope, canManageRequisition } from "../recruitment/policy";
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from "../recruitment/tenancy";
import { canRecordOfflineResult } from "../../lib/recruitment/offlineResult";
import { hiringRosterMatch, type RosterConfirmation } from "./hiredRosterMatch";
import { feishuHiringManagerId } from "../core/feishuDirectory";
import { prepareRecruitmentEvidence } from "../hrEvidenceLinks";
import { activePeople } from "../probation/access";

type Source = { application_id: string; application_version: number; current_stage: string; candidate_id: string; candidate_version: number;
  candidate_status: string; profile_payload: string; name: string; email: string; phone: string; current_title: string;
  requisition_id: string; requisition_version: number; channel_source: string; requisition_org_position_id: string;
  business_unit: string; department: string; title: string; created_by: string; hrbp_username: string; status: string };
type Position = { id: string; org_position_id: string; version: number; filled_headcount: number; authorized_headcount: number; status: string; profile_payload: string };
type ExistingEmployee = {
  id: string; status: string; source_application_id: string; version: number; employment_status: string;
  hire_date: string; org_position_id: string; probation_ends_on: string;
};

function addMonths(date: string, months: number) {
  const day = new Date(date + "T00:00:00Z");
  const originalDay = day.getUTCDate();
  day.setUTCDate(1);
  day.setUTCMonth(day.getUTCMonth() + months);
  const lastDay = new Date(day.valueOf());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  day.setUTCDate(Math.min(originalDay, lastDay.getUTCDate()));
  return day.toISOString().slice(0, 10);
}

const latestOffer = `SELECT id,version,json_extract(values_json,'$.probationMonths') months FROM recruitment_offer_deliveries
  WHERE account_group_id=? AND application_id=? AND status IN ('accepted','sent','approved')
  ORDER BY CASE status WHEN 'accepted' THEN 0 WHEN 'sent' THEN 1 ELSE 2 END,updated_at DESC,id DESC LIMIT 1`;

/** Prepare the derived employee so hiring, projection and audits can commit together. */
export async function prepareHiredEmployeeProjection(database: D1Database, scope: TenantScope, applicationId: string,
  now: string, hireDate: string, transition = false, selected: { departmentId?: string; positionId?: string; offline?: boolean } & RosterConfirmation = {}) {
  const authorization = await recruitmentAuthorizationSnapshot(database, scope);
  const actor = { userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole, accountGroup: scope };
  const permissions = await resolveRecruitmentScope(database, actor);
  const source = await database.prepare(`SELECT a.id application_id,a.version application_version,a.current_stage,a.source channel_source,
    c.id candidate_id,c.version candidate_version,c.status candidate_status,c.profile_payload,c.name,c.email,c.phone,c.current_title,
    r.id requisition_id,r.version requisition_version,r.business_unit,r.department,r.title,r.created_by,r.hrbp_username,r.status,
    r.org_position_id requisition_org_position_id
    FROM recruitment_applications a JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
    WHERE a.account_group_id=? AND a.id=? AND a.deleted_at=''`).bind(scope.accountGroupId, applicationId).first<Source>();
  if (!source) throw expectedHttpError("resource_not_found");
  if (!canManageRequisition(permissions, { id: source.requisition_id, businessUnit: source.business_unit, department: source.department,
    createdBy: source.created_by, hrbpUsername: source.hrbp_username, status: source.status })) throw expectedHttpError("access_denied");
  if (!(transition && selected.offline && canRecordOfflineResult(source.current_stage, "hired"))
    && !(transition ? ["accepted", "hired"] : ["hired"]).includes(source.current_stage)) throw expectedHttpError("state_conflict");
  const group = scope.accountGroupId;
  const checks = [recruitmentAuthorizationCheck(database, scope, authorization), tenantTransactionCheck(database,
    `EXISTS(SELECT 1 FROM recruitment_applications a
      JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
      JOIN recruitment_requisitions r ON r.account_group_id=a.account_group_id AND r.id=a.requisition_id AND r.deleted_at=''
      WHERE a.account_group_id=? AND a.id=? AND a.version=? AND a.current_stage=? AND a.deleted_at='' AND c.version=? AND r.version=?)`,
    group, applicationId, source.application_version, source.current_stage, source.candidate_version, source.requisition_version)];
  const statements: D1PreparedStatement[] = [];
  const linkedPosition = await database.prepare(`SELECT p.id,p.org_position_id,p.version,p.filled_headcount,p.authorized_headcount,p.status,p.profile_payload
    FROM recruitment_positions p JOIN recruitment_position_requisitions l ON l.account_group_id=p.account_group_id AND l.position_id=p.id
    WHERE p.account_group_id=? AND l.requisition_id=? AND p.deleted_at=''`).bind(group, source.requisition_id).first<Position>();
  const existing = await database.prepare(`SELECT id,status,source_application_id,version,hire_date,employment_status,org_position_id,probation_ends_on
    FROM employee_records
    WHERE account_group_id=? AND (source_application_id=? OR source_candidate_id=?)
    ORDER BY CASE WHEN source_application_id=? THEN 0 ELSE 1 END LIMIT 1`)
    .bind(group, applicationId, source.candidate_id, applicationId).first<ExistingEmployee>();
  const sameHire = !existing?.source_application_id || existing.source_application_id === applicationId;
  const hiredOn = (sameHire && existing?.hire_date) || hireDate || now.slice(0, 10);
  const newHire = transition && source.current_stage !== "hired";
  const directHire = newHire && source.status === "position_direct";
  if (directHire && (!linkedPosition || !["active", "paused"].includes(linkedPosition.status)
    || linkedPosition.filled_headcount >= linkedPosition.authorized_headcount)) throw expectedHttpError("state_conflict");
  const positionToFill = newHire && linkedPosition && (directHire || linkedPosition.status === "active") ? linkedPosition : null;
  if (positionToFill) {
    const position = positionToFill;
    const capacityCheck = directHire ? "AND filled_headcount<authorized_headcount" : "";
    const profile = JSON.parse(position.profile_payload) as Record<string, unknown>;
    const autoClosed = position.filled_headcount + 1 >= position.authorized_headcount;
    const before = {
      filledHeadcount: position.filled_headcount, version: position.version, status: position.status,
      autoClosed: false, recruitmentClosedAt: profile.recruitmentClosedAt ?? null,
    };
    const after = {
      filledHeadcount: Math.min(position.authorized_headcount, position.filled_headcount + 1), version: position.version + 1,
      status: autoClosed ? "paused" : position.status, autoClosed,
      recruitmentClosedAt: autoClosed ? hiredOn : before.recruitmentClosedAt,
    };
    const profilePayload = autoClosed ? JSON.stringify({ ...profile, recruitmentClosedAt: hiredOn }) : position.profile_payload;
    checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM recruitment_positions p
      JOIN recruitment_position_requisitions l ON l.account_group_id=p.account_group_id AND l.position_id=p.id
      WHERE p.account_group_id=? AND p.id=? AND p.version=? AND p.deleted_at='' AND p.status=? AND l.requisition_id=? ${capacityCheck})`,
      group, position.id, position.version, position.status, source.requisition_id));
    statements.push(database.prepare(`UPDATE recruitment_positions SET filled_headcount=MIN(authorized_headcount,filled_headcount+1),
      status=?,profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? ${capacityCheck}
      AND EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND current_stage='hired' AND deleted_at='')`)
      .bind(after.status, profilePayload, now, group, position.id, position.version, group, applicationId));
    const action = directHire ? "direct_position_hire" : autoClosed ? "position_auto_closed_on_hire" : "position_hire_filled";
    statements.push(database.prepare(`INSERT INTO recruitment_audit_events(account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
      VALUES(?,?,?,?,'position',?,?,?,?,?)`).bind(group, crypto.randomUUID(), scope.actorUsername, action, position.id,
      JSON.stringify(before), JSON.stringify(after), JSON.stringify({ applicationId, candidateId: source.candidate_id }), now));
    if (!directHire && autoClosed) {
      const openings = await database.prepare(`SELECT id FROM recruitment_openings
        WHERE account_group_id=? AND requisition_id=? AND status<>'closed'`).bind(group, source.requisition_id).all<{ id: string }>();
      for (const opening of openings.results) {
        statements.push(database.prepare(`UPDATE recruitment_openings SET status='closed',closed_at=?,updated_at=?,version=version+1
          WHERE account_group_id=? AND requisition_id=? AND id=? AND status<>'closed'`).bind(now, now, group, source.requisition_id, opening.id));
      }
    }
  }
  const projected = await database.prepare("SELECT 1 FROM recruitment_hire_outcomes WHERE account_group_id=? AND application_id=?")
    .bind(group, applicationId).first();
  const offer = projected ? null : await database.prepare(latestOffer).bind(group, applicationId)
    .first<{id: string; version: number; months: string | number | null}>();
  const months = Number(offer?.months);
  const probationMonths = Number.isInteger(months) && months >= 1 && months <= 12 ? months : 3;
  const endsOn = addMonths(hiredOn, probationMonths);
  const orgPositionId = selected.positionId || linkedPosition?.org_position_id || source.requisition_org_position_id
    || (sameHire ? existing?.org_position_id : "") || "";
  const pending = sameHire && (!existing || (existing.status === "active" && existing.employment_status === "probation"));
  let employeeId: string | null = existing?.id || crypto.randomUUID();
  let prior: unknown = existing;
  if (existing) checks.push(tenantTransactionCheck(database,`EXISTS(SELECT 1 FROM employee_records WHERE account_group_id=? AND id=?
    AND version=? AND status=? AND (source_application_id=? OR source_candidate_id=?))`,group,employeeId,existing.version,existing.status,applicationId,source.candidate_id));
  if (!existing) {
    type Unit = { center_id:string; center_name:string; department_id:string; department_name:string };
    const units = `SELECT c.id center_id,c.label center_name,d.id department_id,d.label department_name
      FROM forge_organization_options c JOIN forge_organization_options d ON d.account_group_id=c.account_group_id AND d.center_id=c.id
      AND d.kind='department' AND d.status='active' WHERE c.account_group_id=? AND c.kind='center' AND c.status='active'`;
    const matches = await database.prepare(units+" AND (c.id=? OR c.label=?) AND (d.id=? OR d.label=?) LIMIT 2")
      .bind(group,source.business_unit,source.business_unit,source.department,source.department).all<Unit>();
    let organization = matches.results.length === 1 ? matches.results[0] : null;
    if (selected.departmentId) {
      const choice = await database.prepare(units+` AND d.id=? AND (c.id=? OR c.label=? OR NOT EXISTS(SELECT 1 FROM forge_organization_options known
        WHERE known.account_group_id=c.account_group_id AND known.kind='center' AND known.status='active' AND (known.id=? OR known.label=?)))`)
        .bind(group,selected.departmentId,source.business_unit,source.business_unit,source.business_unit,source.business_unit).first<Unit>();
      if (!choice || organization && organization.department_id !== choice.department_id) throw expectedHttpError("invalid_request");
      organization = choice;
    } else if (!organization && transition && await database.prepare(units+" LIMIT 1").bind(group).first()) {
      throw expectedHttpError("invalid_request");
    }
    let position = source.title.trim() || (transition ? "" : source.current_title);
    if (selected.positionId) {
      const row = organization && await database.prepare(`SELECT label FROM forge_organization_options WHERE account_group_id=? AND id=? AND kind='position'
        AND status='active' AND center_id=? AND department_id=?`)
        .bind(group,selected.positionId,organization.center_id,organization.department_id).first<{label:string}>();
      if (!organization || !row) throw expectedHttpError("invalid_request");
      position = row.label;
      checks.push(tenantTransactionCheck(database,`EXISTS(SELECT 1 FROM forge_organization_options WHERE account_group_id=? AND id=? AND label=?
        AND kind='position' AND status='active' AND center_id=? AND department_id=?)`,group,selected.positionId,position,organization.center_id,organization.department_id));
    }
    if (!position && transition) throw expectedHttpError("invalid_request");
    if (!organization && (selected.confirmedRosterEmployeeNo || selected.distinctRosterPerson)) throw expectedHttpError("invalid_request");
    if (organization) checks.push(tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_organization_options c
      JOIN forge_organization_options d ON d.account_group_id=c.account_group_id AND d.center_id=c.id AND d.kind='department' AND d.status='active'
      WHERE c.account_group_id=? AND c.id=? AND c.status='active' AND d.id=?)`, group, organization.center_id, organization.department_id));
    const match = organization && await hiringRosterMatch(database,scope,{...selected, name:source.name, hireDate:hireDate || now.slice(0,10),
      centerId:organization.center_id,departmentId:organization.department_id,interactive:transition});
    if (match) checks.push(...match.checks);
    if (match?.deferred) employeeId = null;
    else if (match?.master) {
      employeeId = match.master.id;
      prior = {id:employeeId,employeeNo:match.master.number,version:match.master.version};
      statements.push(database.prepare(`UPDATE employee_records SET source_candidate_id=?,source_application_id=?,
        hire_date=CASE WHEN hire_date='' THEN ? ELSE hire_date END,position=CASE WHEN trim(position)='' THEN ? ELSE position END,
        org_position_id=coalesce(nullif(?,''),org_position_id),probation_ends_on=?,
        version=version+1,updated_by=?,updated_at=?
        WHERE account_group_id=? AND id=? AND version=? AND source_candidate_id='' AND source_application_id=''`)
        .bind(source.candidate_id,applicationId,hiredOn,position,orgPositionId,endsOn,scope.actorUsername,now,group,employeeId,match.master.version));
    } else statements.push(database.prepare(`INSERT INTO employee_records(account_group_id,id,employee_no,name,email,center_id,center_name,department_id,department_name,
      position,hire_date,org_position_id,probation_ends_on,employment_status,source_candidate_id,source_application_id,created_by,created_at,updated_by,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,'probation',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND current_stage='hired' AND deleted_at='')`)
      .bind(group, employeeId, `REC-${source.candidate_id}`.slice(0,80), source.name, source.email, organization?.center_id || "", organization?.center_name || source.business_unit,
        organization?.department_id || "", organization?.department_name || source.department, position, hiredOn, orgPositionId, endsOn,
        source.candidate_id, applicationId, scope.actorUsername, now, scope.actorUsername, now, group, applicationId));
  } else if (existing.status === "active" && !existing.source_application_id) {
    statements.push(database.prepare(`UPDATE employee_records SET source_application_id=?,version=version+1,updated_by=?,updated_at=?
      WHERE account_group_id=? AND id=? AND version=? AND source_application_id='' AND status='active'
      AND EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND current_stage='hired' AND deleted_at='')`)
      .bind(applicationId, scope.actorUsername, now, group, employeeId, existing.version, group, applicationId));
  }
  if (employeeId && !projected && (!existing || existing.status === "active")) {
    checks.push(tenantTransactionCheck(database, `NOT EXISTS(SELECT 1 FROM recruitment_hire_outcomes WHERE account_group_id=? AND application_id=?)`,
      group, applicationId));
    if (offer) checks.push(tenantTransactionCheck(database,
      `EXISTS(SELECT 1 FROM (${latestOffer}) WHERE id=? AND version=?)`, group, applicationId, offer.id, offer.version));
    if (linkedPosition && !positionToFill) checks.push(tenantTransactionCheck(database, `EXISTS(
      SELECT 1 FROM recruitment_positions p JOIN recruitment_position_requisitions l
        ON l.account_group_id=p.account_group_id AND l.position_id=p.id
      WHERE p.account_group_id=? AND p.id=? AND p.version=? AND p.deleted_at='' AND l.requisition_id=?)`,
      group, linkedPosition.id, linkedPosition.version, source.requisition_id));
    if (pending && existing && (orgPositionId !== existing.org_position_id || !existing.probation_ends_on)) {
      statements.push(database.prepare(`UPDATE employee_records SET org_position_id=?,probation_ends_on=coalesce(nullif(probation_ends_on,''),?),
        version=version+1,updated_by=?,updated_at=? WHERE account_group_id=? AND id=? AND source_application_id=?`)
        .bind(orgPositionId, endsOn, scope.actorUsername, now, group, employeeId, applicationId));
    }
    const caseId = pending ? await database.prepare(`SELECT id FROM probation_cases WHERE account_group_id=? AND employee_id=?
      AND deleted_at IS NULL AND stage<>'archived'`).bind(group, employeeId).first<string>("id") ?? "" : "";
    statements.push(database.prepare(`INSERT INTO person_lifecycle_links(account_group_id,id,candidate_id,application_id,employee_id,probation_case_id,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,id) DO UPDATE SET candidate_id=excluded.candidate_id,
      employee_id=excluded.employee_id,updated_at=excluded.updated_at`)
      .bind(group, "hire:" + applicationId, source.candidate_id, applicationId, employeeId, caseId, now, now));
    statements.push(database.prepare(`INSERT INTO recruitment_hire_outcomes(account_group_id,id,application_id,candidate_id,position_id,
      requisition_id,org_position_id,employee_id,probation_case_id,channel_source,interviewer_usernames_json,hired_on,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,(SELECT json_group_array(username) FROM (
        SELECT DISTINCT lower(trim(j.value)) username FROM recruitment_interviews i,json_each(i.interviewer_usernames) j
        WHERE i.account_group_id=? AND i.application_id=? AND i.status<>'cancelled' AND j.type='text' AND trim(j.value)<>'' ORDER BY username)),?,?`)
      .bind(group, crypto.randomUUID(), applicationId, source.candidate_id, linkedPosition?.id ?? "", source.requisition_id,
        orgPositionId, employeeId, caseId, source.channel_source, group, applicationId, hiredOn, now));
    if (pending) {
      const leaderId = await feishuHiringManagerId(database, group, source.email, source.phone);
      const manager = await database.prepare(`SELECT p.id,p.name FROM (${activePeople}) p
        WHERE p.account_group_id=? AND p.can_manage_case AND (p.id=? OR EXISTS(SELECT 1 FROM recruitment_participants r
          WHERE r.account_group_id=p.account_group_id AND r.requisition_id=? AND r.status='active'
            AND r.participant_role='hiring_manager' AND r.username=p.username COLLATE NOCASE))
        ORDER BY (p.id=?) DESC,p.id LIMIT 1`).bind(group, leaderId, source.requisition_id, leaderId).first<{id: string; name: string}>();
      statements.push(database.prepare(`INSERT INTO probation_intake_queue(account_group_id,id,employee_id,source_application_id,
        source_offer_delivery_id,org_position_id,suggested_starts_on,suggested_ends_on,suggested_probation_months,
        suggested_manager_user_id,suggested_manager_name,status,probation_case_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(group, crypto.randomUUID(), employeeId, applicationId, offer?.id ?? "", orgPositionId, hiredOn,
          existing?.probation_ends_on || endsOn, probationMonths, manager?.id ?? "", manager?.name ?? "",
          caseId ? "converted" : "pending", caseId, now, now));
      statements.push(...await prepareRecruitmentEvidence(database, scope, applicationId, caseId || employeeId, now));
    }
  }
  if (employeeId && statements.length) statements.push(database.prepare(`INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
    VALUES(?,?,?,?,'hire_sync','招聘入职同步员工档案',?,?,?)`).bind(group, crypto.randomUUID(), employeeId, scope.actorUsername,
      JSON.stringify(prior || {}), JSON.stringify({ candidateId: source.candidate_id, applicationId, hireDate }), now));
  let profile: Record<string, unknown> = {};
  try { profile = JSON.parse(source.profile_payload) as Record<string, unknown>; } catch { /* Retain the established legacy empty-profile fallback. */ }
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) profile = {};
  if (source.candidate_status !== "hired" || profile.libraryEntrySource !== "hired_auto") statements.push(database.prepare(`UPDATE recruitment_candidates
    SET status='hired',profile_payload=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=? AND deleted_at=''
    AND EXISTS(SELECT 1 FROM recruitment_applications WHERE account_group_id=? AND id=? AND candidate_id=recruitment_candidates.id AND current_stage='hired' AND deleted_at='')`)
    .bind(JSON.stringify({ ...profile, libraryEntrySource: "hired_auto" }), now, group, source.candidate_id, source.candidate_version, group, applicationId));
  return { employeeId, statements, checks, requiredChanges: statements.map((_, index) => index) };
}

export async function syncHiredEmployeeProjection(database: D1Database, scope: TenantScope, applicationId: string, now: string, hireDate = "") {
  const prepared = await prepareHiredEmployeeProjection(database, scope, applicationId, now, hireDate);
  if (prepared.statements.length) prepared.statements.push(prepareTenantUserSummaryInvalidation(database,scope,{allSubjects:true}));
  await runTenantTransaction(database, scope, prepared.statements, { checks: prepared.checks, requiredChanges: prepared.requiredChanges });
  return prepared.employeeId;
}
