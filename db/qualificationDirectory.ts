import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AuthenticatedUser } from "../app/auth/singleUserAuth";
import { hasQualificationOwnerAuthority } from "../app/qualification/accessPolicy";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { employeeFromRow } from "./employee/mappers";
import { employeeDirectoryRows } from "./employee/archiveRoster";

type Actor = Pick<AuthenticatedUser, "userId" | "username" | "role" | "accountGroup">;

const qualificationEmployeeColumns = `id,employee_no,name,email,center_id,center_name,department_id,department_name,
  position,job_level,hire_date,employment_status,current_job_grade,qualification_level,qualification_result,
  qualification_history_payload,qualification_materials_payload,qualification_employee_id,version,status,updated_at`;

async function qualificationDirectoryConnection(actor: Actor) {
  const scope = requireTenantScope(actor);
  if (!hasQualificationOwnerAuthority(scope.effectiveRole) || scope.actorUserId !== actor.userId
    || scope.actorUsername.toLowerCase() !== actor.username.toLowerCase()) throw expectedHttpError("access_denied");
  const database = (env as { DB?: D1Database }).DB;
  if (!database) throw unexpectedDomainError();
  await revalidateTenantScope(database, scope);
  return { database, scope };
}

/** Qualification identity/qualification fields only; this does not grant employee-governance or payroll access. */
export async function listQualificationEmployeeDirectory(actor: Actor) {
  const { database, scope } = await qualificationDirectoryConnection(actor);
  const rows = await database.prepare(`SELECT ${qualificationEmployeeColumns}
    FROM ${employeeDirectoryRows("archive")} WHERE account_group_id=? AND status='active' ORDER BY name,id`)
    .bind(scope.accountGroupId).all<Record<string, unknown>>();
  await revalidateTenantScope(database, scope);
  return rows.results.map(employeeFromRow);
}

export async function getQualificationWorkflowEmployee(actor: Actor, employeeRecordId: string) {
  const { database, scope } = await qualificationDirectoryConnection(actor);
  const row = await database.prepare(`SELECT ${qualificationEmployeeColumns}
    FROM employee_records WHERE account_group_id=? AND id=? AND status='active'`)
    .bind(scope.accountGroupId, employeeRecordId).first<Record<string, unknown>>();
  await revalidateTenantScope(database, scope);
  return row ? employeeFromRow(row) : null;
}

export async function getQualificationEmployeeById(actor: Actor, employeeId: string) {
  return (await listQualificationEmployeeDirectory(actor)).find(employee => employee.id === employeeId) ?? null;
}
