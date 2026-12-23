import { expectedHttpError } from "../../../lib/server/httpErrors";
import { requireTenantScope, revalidateTenantScope } from "../../../app/auth/accountGroupContext";
import { hasCapability } from "../../../app/auth/capabilities";
import { runTenantTransaction, tenantTransactionCheck } from "../../tenantTransactions";
import { positionStandardBinding, withoutPositionStandardBinding } from "../../../lib/recruitment/positionStandardBinding";
import { bindPublishedStandardOrganization } from "../../roleStandardOrgBinding";
import { readStoredStandards } from "../../roleStandardStorage";
import { activeOrgPosition } from "../../orgPositionBridge";
import { recruitmentTenant } from "../tenancy";
import {
  integer,
  id,
  json,
  object,
  canMaintainPosition,
  parse,
  positionFor,
  positionPublic,
  text,
  type RecruitmentActor,
} from "./core";
import type { RecruitmentActionContext } from "./actionContext";

export async function bindPositionOrgStandard(database: D1Database, actor: RecruitmentActor, input: Record<string, unknown>) {
  const scope = await revalidateTenantScope(database, requireTenantScope(actor));
  if (!hasCapability(scope.effectiveRole, "recruitment.workbench.operate")) throw expectedHttpError("access_denied");
  const { positionId, orgPositionId, version } = input;
  if (typeof positionId !== "string" || !positionId.trim() || positionId.length > 150
    || (orgPositionId !== null && (typeof orgPositionId !== "string" || orgPositionId.length > 150))
    || (version !== undefined && (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1))) {
    throw expectedHttpError("invalid_request");
  }
  const group = scope.accountGroupId;
  const binding = orgPositionId?.trim() ?? "";
  const before = await database.prepare("SELECT id,version,org_position_id,profile_payload FROM recruitment_positions WHERE account_group_id=? AND id=? AND deleted_at=''")
    .bind(group, positionId.trim()).first<{ id: string; version: number; org_position_id: string; profile_payload: string }>();
  if (!before) throw expectedHttpError("resource_not_found");
  if (version !== undefined && version !== before.version) throw expectedHttpError("state_conflict");
  const org = binding ? await activeOrgPosition(database, group, binding) : null;
  if (binding && !org) throw expectedHttpError("resource_not_found");
  const content = withoutPositionStandardBinding(object(parse(before.profile_payload)));
  const profile = json({ ...content, roleStandardMode: org ? "standard" : "custom" });
  const centerId = org?.centerId ?? "", departmentId = org?.departmentId ?? "";
  const at = new Date().toISOString();
  const [updated] = await runTenantTransaction(database, scope, [
    database.prepare(`UPDATE recruitment_positions SET org_position_id=?,org_standard_unbound=?,center_id=?,department_id=?,profile_payload=?,version=version+1,updated_at=?
      WHERE account_group_id=? AND id=? AND version=? AND deleted_at='' RETURNING *`)
      .bind(binding, Number(!binding), centerId, departmentId, profile, at, group, before.id, before.version),
    database.prepare(`INSERT INTO recruitment_audit_events
      (account_group_id,id,actor_username,action,entity_type,entity_id,before_snapshot,after_snapshot,metadata,created_at)
      VALUES(?,?,?,'bind_position_org_standard','position',?,?,?,'{}',?)`)
      .bind(group, id("AUD"), scope.actorUsername, before.id, json({ orgPositionId: before.org_position_id }), json({ orgPositionId: binding }), at),
    database.prepare(`UPDATE recruitment_requisitions SET org_position_id=?,center_id=?,department_id=?,job_profile_payload=?,version=version+1,updated_at=?
      WHERE account_group_id=? AND status='position_direct' AND deleted_at='' AND id IN(
        SELECT requisition_id FROM recruitment_position_requisitions WHERE account_group_id=? AND position_id=?)`)
      .bind(binding, centerId, departmentId, profile, at, group, group, before.id),
  ], {
    requiredChanges: [0, 1],
    checks: org ? [tenantTransactionCheck(database, `EXISTS(SELECT 1 FROM forge_organization_options
      WHERE account_group_id=? AND id=? AND kind='position' AND status='active' AND center_id=? AND department_id=?)`,
      group, binding, centerId, departmentId)] : [],
  });
  return positionPublic(object(updated.results[0]));
}

function optionalRecruitmentDate(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return "";
  if (typeof value !== "string") throw expectedHttpError("invalid_request");
  const clean = value.trim();
  if (!clean) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) throw expectedHttpError("invalid_request");
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    throw expectedHttpError("invalid_request");
  }
  return clean;
}

export async function runPositionAction(
  context: RecruitmentActionContext,
  action: "create_position" | "update_position",
  input: Record<string, unknown>,
) {
  const { actor, database, persist } = context;
  const requestedKeyPosition = input.isKeyPosition;
  if (requestedKeyPosition !== undefined && typeof requestedKeyPosition !== "boolean") throw expectedHttpError("invalid_request");
  if (action === "create_position" || action === "update_position") {
    const positionId = action === "update_position" ? text(input.id, 100) : id("POS");
    const before = action === "update_position" ? await positionFor(database, positionId, actor) : null;
    if (action === "update_position" && !before) throw expectedHttpError("resource_not_found");
    const title = text(input.title, 240) || String(before?.title || "");
    const businessUnit = text(input.businessUnit, 120) || String(before?.business_unit || "");
    const department = text(input.department, 120) || String(before?.department || "");
    const authorizedHeadcount = integer(input.authorizedHeadcount, Number(before?.authorized_headcount || 1), 1, 100_000);
    const filledHeadcount = integer(input.filledHeadcount, Number(before?.filled_headcount || 0), 0, 100_000);
    const summary = input.summary !== undefined ? text(input.summary, 6_000) : String(before?.summary || "");
    const previousProfile = object(parse(before?.profile_payload));
    const profile = input.profile !== undefined || input.profilePayload !== undefined
      ? object(input.profilePayload ?? { narrative: text(input.profile, 24_000) })
      : previousProfile;
    const isKeyPosition = requestedKeyPosition ?? Boolean(profile.isKeyPosition ?? previousProfile.isKeyPosition);
    const requestedStartDate = optionalRecruitmentDate(input.recruitmentStartDate);
    const previousStartDate = typeof previousProfile.recruitmentStartDate === "string" ? previousProfile.recruitmentStartDate.trim() : "";
    const profileStartDate = optionalRecruitmentDate(profile.recruitmentStartDate);
    const requestedStatus = text(input.status, 40);
    const status = ["active", "paused", "archived"].includes(requestedStatus) ? requestedStatus : String(before?.status || "paused");
    const recruitmentStartDate = requestedStartDate !== undefined ? requestedStartDate : (profileStartDate ?? previousStartDate);
    if (!title || !businessUnit || !department) throw expectedHttpError("invalid_request");
    if (filledHeadcount > authorizedHeadcount) throw expectedHttpError("state_conflict");
    if (before && !await canMaintainPosition(database, actor, String(before.business_unit))) throw expectedHttpError("access_denied");
    if (!await canMaintainPosition(database, actor, businessUnit)) throw expectedHttpError("access_denied");
    const expectedVersion = integer(input.version, Number(before?.version || 1), 1);
    if (before && expectedVersion !== Number(before.version)) throw expectedHttpError("state_conflict");
    const previousBinding = Number(before?.org_standard_unbound) === 1
      ? { roleStandardMode: "custom" as const }
      : positionStandardBinding(previousProfile);
    const mode = input.roleStandardMode ?? (!before ? profile.roleStandardMode : undefined);
    const requestedStandard = input.roleStandardId ?? (!before ? profile.roleStandardId : undefined);
    const standardId = text(requestedStandard, 160);
    if (mode !== undefined && mode !== "standard" && mode !== "custom") throw expectedHttpError("invalid_request");
    if (requestedStandard !== undefined && typeof requestedStandard !== "string") throw expectedHttpError("invalid_request");
    const selectingStandard = mode === "standard" || Boolean(standardId || (input.targetLevel !== undefined && previousBinding.roleStandardId));
    let binding = previousBinding;
    let centerId = String(before?.center_id ?? ""), departmentId = String(before?.department_id ?? "");
    let orgStandardUnbound = Number(before?.org_standard_unbound ?? 1);
    let orgPositionId = orgStandardUnbound === 1 ? "" : String(before?.org_position_id ?? "");
    if (mode === "custom" || (mode !== "standard" && !standardId && (!before || requestedStandard !== undefined))) {
      binding = { roleStandardMode: "custom" };
      orgPositionId = "";
      orgStandardUnbound = 1;
      centerId = departmentId = "";
    } else if (selectingStandard) {
      const scope = await recruitmentTenant(database, actor);
      const [standard] = await readStoredStandards(database, scope.accountGroupId, {
        id: standardId || previousBinding.roleStandardId || "", status: "published",
      });
      if (!standard) throw expectedHttpError("resource_not_found");
      const requestedLevel = input.targetLevel ?? profile.targetLevel
        ?? (standard.id === previousBinding.roleStandardId ? previousBinding.targetLevel : undefined);
      if (requestedLevel !== undefined && typeof requestedLevel !== "string") throw expectedHttpError("invalid_request");
      const targetLevel = text(requestedLevel, 80);
      if (targetLevel && !standard.levels.some(level => level.level === targetLevel)) throw expectedHttpError("invalid_request");
      const org = await bindPublishedStandardOrganization(database, scope, standard);
      ({ centerId, departmentId, positionId: orgPositionId } = org);
      orgStandardUnbound = 0;
      binding = { roleStandardMode: "standard", roleStandardId: standard.id, roleStandardVersion: standard.version, targetLevel };
    }
    const profileContent = withoutPositionStandardBinding(profile);
    if (isKeyPosition) profileContent.isKeyPosition = true;
    else delete profileContent.isKeyPosition;
    if (recruitmentStartDate) profileContent.recruitmentStartDate = recruitmentStartDate;
    else delete profileContent.recruitmentStartDate;
    if (status !== "active" && previousProfile.recruitmentClosedAt !== undefined) profileContent.recruitmentClosedAt = previousProfile.recruitmentClosedAt;
    else delete profileContent.recruitmentClosedAt;
    const persisted = await persist(action, {
      entityId: positionId, positionId, title, businessUnit, department, authorizedHeadcount, filledHeadcount,
      summary, profilePayload: json({ ...profileContent, ...binding }), status, expectedVersion,
      centerId, departmentId, orgPositionId, orgStandardUnbound,
      ...(binding.roleStandardMode === "standard" && selectingStandard && { binding }),
      beforeSnapshot: before || {}, metadata: {},
    });
    return { item: persisted.item ? positionPublic(object(persisted.item)) : null };
  }

  throw expectedHttpError("invalid_request");
}
