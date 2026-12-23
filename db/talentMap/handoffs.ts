import { prepareTenantUserSummaryInvalidation } from "../userSummaryInvalidation";
import type { TenantScope } from "../accountGroupTypes";
import { activeLeadCompany } from "./sourcingRecordEvents";
import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { hasOwnerPermissions } from "../../app/auth/roles";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { tenantTransactionCheck } from "../tenantTransactions";
import { createRecruitmentRepository } from "../recruitment/repository";
import { createRecruitmentActionContext } from "../recruitment/repository/actionContext";
import { canAccessRequisition, canMaintainPosition, positionFor, recruitmentTarget, requisitionFor } from "../recruitment/repository/core";
import { runRequisitionAction } from "../recruitment/repository/requisitionActions";
import { recruitmentAuthorizationCheck, recruitmentAuthorizationSnapshot } from "../recruitment/tenancy";
import { canAccessRequisition as mayReadRequisition, resolveRecruitmentScope } from "../recruitment/policy";
import {
  currentMapRoles,
  mapRoleGuard,
  requireMapRole,
  rolePermission,
} from "./access";
import { command, commandReceipt, date, text, version, type Data } from "./commands";

const people = `SELECT u.username,u.display_name name FROM account_group_memberships m JOIN forge_users u ON m.user_id=u.id
 WHERE m.account_group_id=? AND m.status='active' AND u.status='active' AND
 m.role IN ('owner','site_admin','hrvp','hr_specialist')`;
const columns =
  `h.id,h.recipient,h.requested_by requestedBy,h.due_on dueOn,h.note,h.status,h.result,h.version,
    h.recruitment_position_id recruitmentPositionId,h.recruitment_requisition_id recruitmentRequisitionId,
    h.synced_recruitment_status syncedRecruitmentStatus`;
type Handoff = {
  id: string;
  recipient: string;
  requestedBy: string;
  dueOn: string;
  note: string;
  status: string;
  result: string;
  version: number;
  recruitmentPositionId: string;
  recruitmentRequisitionId: string;
  syncedRecruitmentStatus: string;
};
export async function handoffView(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
  side: string,
) {
  const perm = side === "external" ? "external" : "internalManage";
  const role = await requireMapRole(db, scope, roleId, perm);
  const recipients = await db
    .prepare(people + " ORDER BY u.username")
    .bind(scope.accountGroupId)
    .all<{ username: string; name: string }>();
  const rows = await db
    .prepare(
      `SELECT ${columns} FROM tm_handoffs h WHERE h.account_group_id=? AND h.role_id=? ORDER BY h.status DESC,h.due_on,h.id`,
    )
    .bind(scope.accountGroupId, roleId)
    .all<Handoff>();
  const recruitment = side === "external" ? null : await resolveRecruitmentScope(db, recruitmentActor(scope));
  const positionMatches = `p.deleted_at='' AND p.status='active' AND (p.org_position_id=?2 OR EXISTS(
    SELECT 1 FROM tm_role_positions m WHERE m.account_group_id=p.account_group_id AND m.position_id=p.id AND m.role_id=?3))`;
  const bindings = [scope.accountGroupId, role.orgPositionId, roleId];
  const positions = recruitment?.elevated ? (await db.prepare(`SELECT p.id,p.title,p.department FROM recruitment_positions p
    WHERE p.account_group_id=?1 AND ${positionMatches} ORDER BY p.title,p.department,p.id`).bind(...bindings)
    .all<{ id: string; title: string; department: string }>()).results : [];
  const requisitions = recruitment ? (await db.prepare(`SELECT r.id,r.title,r.department,r.business_unit,r.status,r.created_by,r.hrbp_username
    FROM recruitment_requisitions r LEFT JOIN recruitment_position_requisitions l ON l.account_group_id=r.account_group_id AND l.requisition_id=r.id
    LEFT JOIN recruitment_positions p ON p.account_group_id=l.account_group_id AND p.id=l.position_id
    WHERE r.account_group_id=?1 AND r.deleted_at='' AND r.status NOT IN ('position_direct','filled','closed','cancelled','rejected')
      AND (r.org_position_id=?2 OR (${positionMatches})) ORDER BY r.title,r.id`).bind(...bindings).all<Record<string, unknown>>()).results
    .filter(row => mayReadRequisition(recruitment, recruitmentTarget(row)))
    .map(row => ({ id: String(row.id), title: String(row.title), department: String(row.department) })) : [];
  await requireMapRole(db, scope, roleId, perm);
  return { recipients: recipients.results, rows: rows.results, positions, requisitions, canCreateRequisition: Boolean(recruitment?.elevated) };
}

function recruitmentActor(scope: TenantScope) {
  return { accountGroup: scope, username: scope.actorUsername, userId: scope.actorUserId, role: scope.effectiveRole };
}
export async function myMapTasks(db: D1Database, scope: TenantScope) {
  await revalidateTenantScope(db, scope);
  const g = rolePermission(scope, "external");
  const list = await db
    .prepare(
      `SELECT * FROM (
   SELECT h.id,r.id roleId,r.title roleTitle,'handoff' kind,h.note title,h.due_on dueOn FROM tm_handoffs h JOIN ${currentMapRoles} r ON r.account_group_id=h.account_group_id AND r.id=h.role_id
    WHERE h.account_group_id=? AND h.recipient=? COLLATE NOCASE AND h.status='open' AND (${g.sql})
   UNION ALL SELECT l.id,r.id,r.title,'follow',l.name,l.next_on FROM tm_leads l JOIN ${currentMapRoles} r ON r.account_group_id=l.account_group_id AND r.id=l.role_id
    WHERE l.account_group_id=? AND l.owner_username=? COLLATE NOCASE AND l.next_on<>'' AND l.archived=0 AND l.contact='allowed' AND ${activeLeadCompany}
    AND (l.candidate_id='' OR EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=l.account_group_id AND c.id=l.candidate_id AND c.deleted_at='')) AND (${g.sql})
   UNION ALL SELECT l.id,r.id,r.title,'review',l.name,l.review_on FROM tm_leads l JOIN ${currentMapRoles} r ON r.account_group_id=l.account_group_id AND r.id=l.role_id
    WHERE l.account_group_id=? AND l.owner_username=? COLLATE NOCASE AND l.archived=0 AND l.contact<>'stopped' AND l.review_on<=date('now','+8 hours') AND ${activeLeadCompany}
    AND (l.candidate_id='' OR EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=l.account_group_id AND c.id=l.candidate_id AND c.deleted_at='')) AND (${g.sql})
   ) ORDER BY dueOn,title,id`,
    )
    .bind(
      ...[1, 2, 3].flatMap(() => [
        scope.accountGroupId,
        scope.actorUsername,
        ...g.bindings,
      ]),
    )
    .all<{
      id: string;
      roleId: string;
      roleTitle: string;
      kind: string;
      title: string;
      dueOn: string;
    }>();
  return list.results;
}
export async function actHandoff(
  db: D1Database,
  scope: TenantScope,
  input: Data,
) {
  const roleId = text(input.roleId),
    close = input.action === "close",
    perm = close ? "externalManage" : "internalManage";
  if (!close && input.action !== "create")
    throw expectedHttpError("invalid_request");
  const role = await requireMapRole(db, scope, roleId, perm);
  const group = scope.accountGroupId;
  const guard = mapRoleGuard(scope, roleId, perm);
  const now = new Date().toISOString();
  const actor = recruitmentActor(scope);
  const requestedPosition = close ? "" : text(input.recruitmentPositionId, 160, false);
  const requestedRequisition = close ? "" : text(input.recruitmentRequisitionId, 160, false);
  const id = crypto.randomUUID();
  const entity = { id, version: 1 };
  const recipient = close ? "" : text(input.recipient);
  const recipientCheck = () => tenantTransactionCheck(db,
    `EXISTS(SELECT 1 FROM (${people}) p WHERE p.username=? COLLATE NOCASE)`, group, recipient);
  const insert = (positionId: string, requisitionId: string, status: string) => db.prepare(`INSERT INTO tm_handoffs
    (account_group_id,id,role_id,recipient,requested_by,due_on,note,status,updated_at,
      recruitment_position_id,recruitment_requisition_id,synced_recruitment_status)
    VALUES(?,?,?,?,?,?,?,'open',?,?,?,?)`)
    .bind(group, id, roleId, recipient, scope.actorUsername, date(input.dueOn), text(input.note, 1000), now,
      positionId, requisitionId, status);
  if (!close && input.createRequisition === true) {
    if (requestedRequisition) throw expectedHttpError("invalid_request");
    const receipt = await commandReceipt(db, scope, "handoff.create", input, guard);
    const prior = await receipt.replay();
    if (prior) return prior;
    const repository = createRecruitmentRepository(db, scope);
    const context = await createRecruitmentActionContext({ database: db, occurredAt: now, idFactory: () => crypto.randomUUID(),
      repository: { ...repository, executeAction: cmd => repository.executeAction({ ...cmd, relatedWrites: requisitionId => [
        tenantTransactionCheck(db, guard.sql, ...guard.bindings), recipientCheck(),
        insert(requestedPosition, requisitionId, "draft"), receipt.insert(entity),
        prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:[recipient]}),
      ] }) },
    }, actor, "create_requisition", crypto.randomUUID());
    try {
      await runRequisitionAction(context, "create_requisition", {
        recruitmentPositionId: requestedPosition, orgPositionId: role.orgPositionId, title: input.title ?? role.title,
        businessUnit: input.businessUnit ?? role.centerName, department: input.department ?? role.departmentName,
        businessReason: input.businessReason ?? input.reason, headcount: input.headcount,
      });
      return entity;
    } catch (error) {
      const done = await receipt.replay();
      if (done) return done;
      throw error;
    }
  }
  return command(
    db,
    scope,
    "handoff." + input.action,
    input,
    guard,
    async () => {
      if (close) {
        const id = text(input.id),
          v = version(input.version);
        return {
          entity: { id, version: v + 1 },
          statements: [
            db
              .prepare(
                "UPDATE tm_handoffs SET status='done',result=?,version=version+1,updated_at=? WHERE account_group_id=? AND role_id=? AND id=? AND version=? AND status='open' AND (recipient=? COLLATE NOCASE OR ?=1)",
              )
              .bind(
                text(input.result, 1000),
                now,
                group,
                roleId,
                id,
                v,
                scope.actorUsername,
                hasOwnerPermissions(scope.effectiveRole) ? 1 : 0,
              ),
            prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true}),
          ],
          required: [0],
        };
      }
      const checks = [recipientCheck()];
      let positionId = requestedPosition, status = "";
      if (requestedPosition || requestedRequisition) {
        checks.push(recruitmentAuthorizationCheck(db, scope, await recruitmentAuthorizationSnapshot(db, scope)));
      }
      if (requestedRequisition) {
        const requisition = await requisitionFor(db, requestedRequisition, actor);
        if (!requisition) throw expectedHttpError("resource_not_found");
        if (!await canAccessRequisition(db, actor, requestedRequisition)) throw expectedHttpError("access_denied");
        status = String(requisition.status);
        positionId = String(requisition.position_id);
        if (requestedPosition && requestedPosition !== positionId) throw expectedHttpError("state_conflict");
        checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM recruitment_requisitions r
          WHERE r.account_group_id=? AND r.id=? AND r.version=? AND r.deleted_at=''
            AND coalesce((SELECT l.position_id FROM recruitment_position_requisitions l
              WHERE l.account_group_id=r.account_group_id AND l.requisition_id=r.id),'')=?)`,
          group, requestedRequisition, requisition.version, positionId));
      }
      if (positionId) {
        const position = await positionFor(db, positionId, actor);
        if (!position) throw expectedHttpError("resource_not_found");
        if (!requestedRequisition && !await canMaintainPosition(db, actor, String(position.business_unit))) throw expectedHttpError("access_denied");
        checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM recruitment_positions
          WHERE account_group_id=? AND id=? AND version=? AND deleted_at='')`, group, positionId, position.version));
      }
      return { entity, checks, statements: [insert(positionId, requestedRequisition, status),
        prepareTenantUserSummaryInvalidation(db,scope,{directUsernames:[recipient]})], required: [0] };
    },
  );
}
