import type { TenantScope } from "./accountGroupTypes";
import { normalizePositionTitle, organizationPositions, type MapPosition } from "./talentMap/positionDirectory.ts";
import { runTenantTransaction } from "./tenantTransactions";
import { expectedHttpError } from "../lib/server/httpErrors";

export { normalizePositionTitle };

export function activeOrgPosition(db: D1Database, group: string, id: string) {
  return db.prepare(`SELECT id,title,centerId,centerName,departmentId,departmentName FROM (${organizationPositions}) WHERE account_group_id=? AND id=?`)
    .bind(group, id).first<MapPosition>();
}

type Option = { id: string; label: string };
type BridgeInput = {
  orgPositionId?: string;
  title: string;
  centerId?: string;
  departmentId?: string;
  centerName?: string;
  departmentName?: string;
  fallbackFamily?: string;
};

export async function ensureOrgPosition(
  db: D1Database,
  scope: TenantScope,
  input: BridgeInput,
  now = new Date().toISOString(),
) {
  const group = scope.accountGroupId;
  const existing = input.orgPositionId && await activeOrgPosition(db, group, input.orgPositionId);
  if (existing) {
    const { id: orgPositionId, ...position } = existing;
    return { orgPositionId, ...position };
  }
  const title = normalizePositionTitle(input.title);
  if (!title) throw expectedHttpError("invalid_request");
  const [familyCenter, familyDepartment] = normalizePositionTitle(input.fallbackFamily ?? "").split("/").map(normalizePositionTitle);
  const findLabel = (options: Option[], label = "") =>
    options.find(option => normalizePositionTitle(option.label) === normalizePositionTitle(label));
  const list = (kind: string, center: string, department: string) =>
    db.prepare(`SELECT id,label FROM forge_organization_options
      WHERE account_group_id=? AND kind=? AND center_id=? AND department_id=? AND status='active'
      ORDER BY sort_order,label,id`).bind(group, kind, center, department).all<Option>().then(result => result.results);
  async function insert(kind: string, label: string, center: string, department: string) {
    // The caller's transaction checks the directory before executing its writes.
    await runTenantTransaction(db, scope, [db.prepare(`INSERT INTO forge_organization_options
      (id,account_group_id,kind,label,center_id,department_id,status,sort_order,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'active',0,?,?,?)
      ON CONFLICT(account_group_id,kind,label,center_id,department_id) DO NOTHING`)
      .bind(crypto.randomUUID(), group, kind, label, center, department, scope.actorUsername, now, now)]);
    const option = await db.prepare(`SELECT id,label FROM forge_organization_options
      WHERE account_group_id=? AND kind=? AND label=? AND center_id=? AND department_id=? AND status='active'`)
      .bind(group, kind, label, center, department).first<Option>();
    if (!option) throw expectedHttpError("state_conflict");
    return option;
  }
  const centers = await list("center", "", "");
  const centerLabel = normalizePositionTitle(input.centerName ?? "") || familyCenter || "未归属中心";
  const center = centers.find(option => option.id === input.centerId) ?? findLabel(centers, centerLabel)
    ?? await insert("center", centerLabel, "", "");
  const departments = await list("department", center.id, "");
  const departmentLabel = normalizePositionTitle(input.departmentName ?? "") || familyDepartment || "通用部门";
  const department = departments.find(option => option.id === input.departmentId) ?? findLabel(departments, departmentLabel)
    ?? await insert("department", departmentLabel, center.id, "");
  const position = findLabel(await list("position", center.id, department.id), title)
    ?? await insert("position", title, center.id, department.id);
  return {
    orgPositionId: position.id, centerId: center.id, centerName: center.label,
    departmentId: department.id, departmentName: department.label, title: position.label,
  };
}

export function qualificationOrgFields({ orgPositionId, centerId, centerName, departmentId, departmentName }: Awaited<ReturnType<typeof ensureOrgPosition>>) {
  return { positionId: orgPositionId, centerId, centerName, departmentId, departmentName };
}
