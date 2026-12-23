import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { canonicalEmployeeRows } from "../employee/canonicalDirectory";
import { currentNineBoxAssessment, replaceCurrentNineBox } from "../talentDevelopment/nineBoxUnification";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { runTenantTransaction } from "../tenantTransactions";

type Grade = 1 | 2 | 3;
export type NineBoxAssessment = {
  source: "nine_box";
  version: number;
  performance: Grade | null;
  ability: Grade | null;
  potential: Grade | null;
  evidence: string;
  recordedAt: string;
  recordedBy: string;
};
export type NineBoxEmployee = {
  id: string;
  employeeNo: string;
  name: string;
  centerId: string;
  departmentId: string;
  centerName: string;
  departmentName: string;
  position: string;
  assessment: NineBoxAssessment | null;
};
export type NineBoxView = { employees: NineBoxEmployee[]; canEdit: boolean };

const employeeDirectory = canonicalEmployeeRows("active_roster");
// Keep existing history intact even if an old release stored a single JSON object instead of an array.
const reviewHistory = `CASE WHEN json_valid(e.talent_review_payload)
  THEN CASE WHEN json_type(e.talent_review_payload)='array' THEN e.talent_review_payload
    ELSE json_array(json(e.talent_review_payload)) END
  ELSE json_array(e.talent_review_payload) END`;
const latestAssessment = `(SELECT j.value FROM json_each(${reviewHistory}) j
  WHERE j.type='object' AND j.value->>'source'='nine_box'
  ORDER BY CAST(j.value->>'version' AS INTEGER) DESC, j.key DESC LIMIT 1)`;
const currentAssessment = currentNineBoxAssessment(latestAssessment);
const departmentsGranted = `EXISTS(SELECT 1 FROM employee_manager_scopes m
  JOIN forge_organization_options c ON c.account_group_id=m.account_group_id AND c.id=m.center_id
    AND c.kind='center' AND c.status='active'
  JOIN forge_organization_options d ON d.account_group_id=m.account_group_id AND d.id=m.department_id
    AND d.center_id=c.id AND d.kind='department' AND d.status='active'
  WHERE m.account_group_id=e.account_group_id AND m.status='active' AND m.user_id=?
    AND e.center_id=m.center_id AND e.department_id=m.department_id)`;

function assessmentOf(value: string | null): NineBoxAssessment | null {
  if (!value) return null;
  return JSON.parse(value) as NineBoxAssessment;
}

export async function nineBoxEmployees(db: D1Database, scope: TenantScope): Promise<NineBoxView> {
  await revalidateTenantScope(db,scope);
  const canEdit=managesTalentDevelopment(scope.effectiveRole);
  if (!canEdit && scope.effectiveRole!=="department_manager") return {employees:[],canEdit:false};
  const rows=await db.prepare(`SELECT e.id,e.employee_no employeeNo,e.name,e.center_id centerId,e.department_id departmentId,
    COALESCE(c.label,e.center_name) centerName,COALESCE(d.label,e.department_name) departmentName,e.position,
    ${currentAssessment} assessment
    FROM ${employeeDirectory} e
    LEFT JOIN forge_organization_options c ON c.account_group_id=e.account_group_id AND c.id=e.center_id AND c.kind='center' AND c.status='active'
    LEFT JOIN forge_organization_options d ON d.account_group_id=e.account_group_id AND d.id=e.department_id
      AND d.center_id=e.center_id AND d.kind='department' AND d.status='active'
    WHERE e.account_group_id=? AND (?${canEdit?"":` OR ${departmentsGranted}`})
    ORDER BY centerName,departmentName,e.position,e.name,e.employee_no,e.id`)
    .bind(scope.accountGroupId, Number(canEdit), ...(canEdit ? [] : [scope.actorUserId]))
    .all<Omit<NineBoxEmployee,"assessment"> & {assessment:string | null}>();
  return { canEdit, employees:rows.results.map(row=>({...row,assessment:assessmentOf(row.assessment)})) };
}

function grade(value: unknown): Grade | null {
  if (value === null || value === undefined) return null;
  if (value === 1 || value === 2 || value === 3) return value;
  throw expectedHttpError("invalid_request");
}

export async function saveNineBoxAssessment(db: D1Database, scope: TenantScope, body: Record<string,unknown>) {
  await revalidateTenantScope(db,scope);
  if (!managesTalentDevelopment(scope.effectiveRole)) throw expectedHttpError("access_denied");
  const {employeeId, version}=body;
  if (typeof employeeId!=="string" || !employeeId || employeeId.length>150 ||
      typeof version!=="number" || !Number.isSafeInteger(version) || version<0) {
    throw expectedHttpError("invalid_request");
  }
  const group=scope.accountGroupId;
  const existing=await db.prepare(`SELECT ${currentAssessment} assessment
    FROM ${employeeDirectory} e WHERE e.account_group_id=? AND e.id=?`)
    .bind(group,employeeId).first<{assessment:string|null}>();
  if (!existing) throw expectedHttpError("resource_not_found");
  const before=assessmentOf(existing.assessment);
  if ((before?.version ?? 0)!==version) throw expectedHttpError("state_conflict");
  let performance, ability, potential, evidence;
  if (body.action === "move") {
    const x = grade(body.x), y = grade(body.y);
    const validPair = (x !== null && y !== null) || (x === null && y === null);
    if ((body.axis !== undefined && body.axis !== "performance") || !validPair) {
      throw expectedHttpError("invalid_request");
    }
    performance = x;
    potential = y;
    ability = before?.ability ?? null;
    evidence = before?.evidence ?? "";
  } else {
    performance = grade(body.performance);
    potential = grade(body.potential);
    ability = body.ability !== undefined ? grade(body.ability) : (before?.ability ?? null);
    evidence = typeof body.evidence === "string" ? body.evidence.trim() : "";
    if (evidence.length > 2000) {
      throw expectedHttpError("invalid_request");
    }
  }
  const recordedAt=new Date().toISOString();
  const assessment:NineBoxAssessment={source:"nine_box",version:version+1,performance,ability,potential,evidence,recordedAt,recordedBy:scope.actorUsername};
  const update=db.prepare(`UPDATE employee_records AS e
    SET talent_review_payload=json_insert(${reviewHistory},'$[#]',json(?)),version=version+1,updated_by=?,updated_at=?
    WHERE e.account_group_id=? AND e.id=?
      AND EXISTS(SELECT 1 FROM ${employeeDirectory} visible WHERE visible.account_group_id=e.account_group_id AND visible.id=e.id)
      AND ${currentAssessment} IS ?`)
    .bind(JSON.stringify(assessment),scope.actorUsername,recordedAt,group,employeeId,existing.assessment);
  const audit=db.prepare(`INSERT INTO employee_audit_events(account_group_id,id,employee_id,actor_username,action,detail,before_snapshot,after_snapshot,created_at)
    VALUES(?,?,?,?,'nine_box_assessed','录入全员九宫格盘点',?,?,?)`)
    .bind(group,crypto.randomUUID(),employeeId,scope.actorUsername,JSON.stringify(before ?? {}),JSON.stringify(assessment),recordedAt);
  await runTenantTransaction(db,scope,[update,audit,...replaceCurrentNineBox(db,group,employeeId,assessment)],{requiredChanges:[0,1,3]});
  return assessment;
}
