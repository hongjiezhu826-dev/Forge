import { env } from "cloudflare:workers";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { hasOwnerPermissions } from "../app/auth/roles";
import { expectedHttpError, unexpectedDomainError } from "../lib/server/httpErrors";
import { tenantBindings, tenantMutationGuard, type TenantScope } from "./tenantScope";

export type OrganizationOptionKind = "center" | "department" | "position";
export type OrganizationOption = {
  id: string; kind: OrganizationOptionKind; label: string; centerId: string; departmentId: string;
  status: "active" | "disabled"; sortOrder: number; updatedAt: string;
};
export type OrganizationDirectory = { centers: OrganizationOption[]; departments: OrganizationOption[]; positions: OrganizationOption[] };

function clip(value: unknown, max = 120) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function optionFrom(row: Record<string, unknown>): OrganizationOption {
  const kind = String(row.kind);
  if (kind !== "center" && kind !== "department" && kind !== "position") throw expectedHttpError("invalid_request");
  return { id: String(row.id), kind, label: String(row.label), centerId: String(row.center_id), departmentId: String(row.department_id),
    status: row.status === "disabled" ? "disabled" : "active", sortOrder: Number(row.sort_order), updatedAt: String(row.updated_at) };
}

async function ready(scope: TenantScope, write = false) {
  const database = (env as { DB?: D1Database }).DB;
  if (!database) throw unexpectedDomainError();
  const current = await revalidateTenantScope(database, scope);
  if (write && !hasOwnerPermissions(current.effectiveRole)) throw expectedHttpError("access_denied");
  return { database, scope: current };
}

// Schema and legacy backfill are migration-owned. A read must not copy another
// enterprise's recruitment directory or silently create unassigned records.
export async function listOrganizationDirectory(scope: TenantScope, options: { includeDisabled?: boolean } = {}): Promise<OrganizationDirectory> {
  const { database } = await ready(scope);
  const result = await database.prepare(`SELECT * FROM forge_organization_options WHERE account_group_id=?
    ${options.includeDisabled ? "" : "AND status='active'"} ORDER BY kind,sort_order,label`)
    .bind(...tenantBindings(scope)).all<Record<string, unknown>>();
  const values = result.results.map(optionFrom);
  const activeCenters = new Set(values.filter((item) => item.kind === "center" && item.status === "active").map((item) => item.id));
  const activeDepartments = new Set(values.filter((item) => item.kind === "department" && item.status === "active" && activeCenters.has(item.centerId)).map((item) => item.id));
  return {
    centers: values.filter((item) => item.kind === "center"),
    departments: values.filter((item) => item.kind === "department" && (options.includeDisabled || activeCenters.has(item.centerId))),
    positions: values.filter((item) => item.kind === "position" && (options.includeDisabled || (activeCenters.has(item.centerId) && activeDepartments.has(item.departmentId)))),
  };
}

// This predicate is repeated in the write: parents can be deleted while a form is open.
function parentGuard(scope: TenantScope, kind: OrganizationOptionKind, centerId: string, departmentId: string) {
  if (kind === "center") return { sql: "1=1", bindings: [] as unknown[], centerId: "", departmentId: "" };
  let sql = "EXISTS(SELECT 1 FROM forge_organization_options parent_center WHERE parent_center.account_group_id=? AND parent_center.id=? AND parent_center.kind='center')";
  const bindings = tenantBindings(scope, centerId);
  if (kind === "position") {
    sql += " AND EXISTS(SELECT 1 FROM forge_organization_options parent_department WHERE parent_department.account_group_id=? AND parent_department.id=? AND parent_department.kind='department' AND parent_department.center_id=?)";
    bindings.push(...tenantBindings(scope, departmentId, centerId));
  }
  return { sql, bindings, centerId, departmentId: kind === "department" ? "" : departmentId };
}

async function checkedParents(database: D1Database, scope: TenantScope, kind: OrganizationOptionKind, centerId: string, departmentId: string) {
  const guard = parentGuard(scope, kind, centerId, departmentId);
  if (!await database.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) throw expectedHttpError("resource_not_found");
  return guard;
}

async function findOption(database: D1Database, scope: TenantScope, id: string) {
  const row = await database.prepare("SELECT * FROM forge_organization_options WHERE account_group_id=? AND id=?")
    .bind(...tenantBindings(scope, id)).first<Record<string, unknown>>();
  if (!row) throw expectedHttpError("resource_not_found");
  return optionFrom(row);
}

function audit(database: D1Database, scope: TenantScope, action: string, id: string, before: unknown, after: unknown, now: string) {
  return database.prepare(`INSERT INTO account_group_audit_events(id,account_group_id,actor_user_id,actor_username,
    actor_platform_role,action,entity_type,entity_id,before_snapshot,after_snapshot,created_at)
    SELECT ?,?,?,?,?,?,'organization_option',?,?,?,? WHERE changes()=1`)
    .bind(crypto.randomUUID(), scope.accountGroupId, scope.actorUserId, scope.actorUsername, scope.platformRole,
      action, id, JSON.stringify(before), JSON.stringify(after), now);
}

export async function createOrganizationOption(context: TenantScope, input: { kind: OrganizationOptionKind; label: unknown; centerId?: unknown; departmentId?: unknown }) {
  const { database, scope } = await ready(context, true);
  const label = clip(input.label);
  if (!label || !["center", "department", "position"].includes(input.kind)) throw expectedHttpError("invalid_request");
  const parent = await checkedParents(database, scope, input.kind, clip(input.centerId), clip(input.departmentId));
  const guard = tenantMutationGuard(scope);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const result = await database.batch([
    database.prepare(`INSERT OR IGNORE INTO forge_organization_options(id,account_group_id,kind,label,center_id,department_id,status,sort_order,created_by,created_at,updated_at)
      SELECT ?,?,?,?,?,?,'active',(SELECT COALESCE(MAX(sort_order),-1)+1 FROM forge_organization_options
        WHERE account_group_id=? AND kind=? AND center_id=? AND department_id=?),?,?,? WHERE ${guard.sql} AND ${parent.sql} RETURNING id`)
      .bind(id, scope.accountGroupId, input.kind, label, parent.centerId, parent.departmentId, ...tenantBindings(scope, input.kind, parent.centerId, parent.departmentId),
        scope.actorUsername, now, now, ...guard.bindings, ...parent.bindings),
    audit(database, scope, "create_organization_option", id, null, { kind: input.kind, label, centerId: parent.centerId, departmentId: parent.departmentId }, now),
  ]);
  if (result[0].results.length !== 1) throw expectedHttpError("state_conflict");
  return listOrganizationDirectory(scope, { includeDisabled: true });
}

export async function updateOrganizationOption(context: TenantScope, input: { id: unknown; label?: unknown; centerId?: unknown; departmentId?: unknown; status?: unknown }) {
  const { database, scope } = await ready(context, true);
  const item = await findOption(database, scope, clip(input.id, 80));
  const label = input.label === undefined ? item.label : clip(input.label);
  if (!label || (input.status !== undefined && input.status !== "active" && input.status !== "disabled")) throw expectedHttpError("invalid_request");
  const parent = await checkedParents(database, scope, item.kind, input.centerId === undefined ? item.centerId : clip(input.centerId), input.departmentId === undefined ? item.departmentId : clip(input.departmentId));
  const status = input.status === undefined ? item.status : input.status;
  const now = new Date().toISOString();
  const guard = tenantMutationGuard(scope);
  const result = await database.batch([
    database.prepare(`UPDATE OR IGNORE forge_organization_options SET label=?,center_id=?,department_id=?,status=?,updated_at=?,created_by=?
      WHERE account_group_id=? AND id=? AND updated_at=? AND ${guard.sql} AND ${parent.sql} RETURNING id`)
      .bind(label, parent.centerId, parent.departmentId, status, now, scope.actorUsername,
        ...tenantBindings(scope, item.id, item.updatedAt), ...guard.bindings, ...parent.bindings),
    audit(database, scope, "update_organization_option", item.id, item, { ...item, label, centerId: parent.centerId, departmentId: parent.departmentId, status }, now),
  ]);
  if (result[0].results.length !== 1) throw expectedHttpError("state_conflict");
  return listOrganizationDirectory(scope, { includeDisabled: true });
}

export async function deleteOrganizationOption(context: TenantScope, input: unknown) {
  const { database, scope } = await ready(context, true);
  const item = await findOption(database, scope, clip(input, 80));
  const guard = tenantMutationGuard(scope);
  const result = await database.batch([
    database.prepare(`DELETE FROM forge_organization_options WHERE account_group_id=? AND id=? AND updated_at=? AND ${guard.sql}
      AND NOT EXISTS(SELECT 1 FROM forge_organization_options child WHERE child.account_group_id=?
        AND ((?='center' AND child.center_id=? AND child.kind IN('department','position'))
          OR (?='department' AND child.department_id=? AND child.kind='position'))) RETURNING id`)
      .bind(...tenantBindings(scope, item.id, item.updatedAt), ...guard.bindings, scope.accountGroupId, item.kind, item.id, item.kind, item.id),
    audit(database, scope, "delete_organization_option", item.id, item, null, new Date().toISOString()),
  ]);
  if (result[0].results.length !== 1) throw expectedHttpError("state_conflict");
  return listOrganizationDirectory(scope, { includeDisabled: true });
}
