import type { TenantScope } from "../accountGroupTypes";
import { activeLeadCompany } from "./sourcingRecordEvents";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { createRecruitmentRepository } from "../recruitment/repository";
import { createRecruitmentActionContext } from "../recruitment/repository/actionContext";
import { runCandidateAction } from "../recruitment/repository/candidateActions";
import { runApplicationAction } from "../recruitment/repository/applicationActions";
import { canAccessApplication } from "../recruitment/repository/core";
import {
  runTenantTransaction,
  tenantRequireChanges,
  tenantTransactionCheck,
} from "../tenantTransactions";
import { mapRoleGuard, requireMapRole } from "./access";
import {
  commandReceipt,
  text,
  version,
  type Data,
  type Entity,
} from "./commands";
import { requireLead } from "./sourcing";
import { assertTalentContactAllowed, talentContactAllowedCheck } from "../talentContactPolicies";
import { buildCandidateWorkExperienceStatements } from "../recruitment/candidateWorkExperiences";
import { linkMarketCompany } from "./sharedMarketPool";
import { sourcingJobLink } from "./sourcingJobs";

export async function transferLead(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
  action: "promote" | "convert",
  input: Data,
): Promise<Entity> {
  await requireMapRole(db, scope, roleId, "externalManage");
  const guard = mapRoleGuard(scope, roleId, "externalManage"),
    group = scope.accountGroupId;
  const receipt = await commandReceipt(
    db,
    scope,
    "sourcing." + action,
    input,
    guard,
  );
  const prior = await receipt.replay();
  if (prior) return prior;
  const lead = await requireLead(db, scope, roleId, input.leadId),
    expected = version(input.version);
  const subject = { candidateId: lead.candidateId, leadId: lead.id };
  await assertTalentContactAllowed(db, scope, subject);
  if (
    lead.version !== expected ||
    !lead.verified ||
    lead.contact !== "allowed"
  ) {
    const committed = await receipt.replay();
    if (committed) return committed;
    throw expectedHttpError("state_conflict");
  }
  const now = new Date().toISOString(),
    result = { id: lead.id, version: expected + 1 };
  const actor = {
    accountGroup: scope,
    userId: scope.actorUserId,
    username: scope.actorUsername,
    role: scope.effectiveRole,
  };
  const checks = [
    tenantTransactionCheck(db, guard.sql, ...guard.bindings),
    talentContactAllowedCheck(db, scope, subject),
    tenantTransactionCheck(
      db,
      `EXISTS(SELECT 1 FROM tm_leads l WHERE l.account_group_id=? AND l.id=? AND l.role_id=? AND l.version=? AND l.archived=0 AND l.verified=1 AND l.contact='allowed' AND ${activeLeadCompany})`,
      group,
      lead.id,
      roleId,
      expected,
    ),
  ];
  const company = await db.prepare(`SELECT id,name FROM tm_companies WHERE account_group_id=? AND id=? AND role_id=?`)
    .bind(group, lead.companyId, roleId).first<{ id: string; name: string }>();
  if (!company) throw expectedHttpError("resource_not_found");
  const companyName = company.name;
  const sharedCompany = linkMarketCompany(db, group, company, scope.actorUsername, now);
  const positionId = action === "convert" ? text(input.positionId) : "";
  if (action === "convert") {
    if (!lead.candidateId || !lead.interested)
      throw expectedHttpError("state_conflict");
    const pv = version(input.positionVersion);
    checks.push(
      tenantTransactionCheck(
        db,
        `EXISTS(SELECT 1 FROM tm_roles r JOIN recruitment_positions p ON p.account_group_id=r.account_group_id AND ${sourcingJobLink("p")}
       WHERE r.account_group_id=? AND r.id=? AND p.id=? AND p.status='active' AND p.deleted_at='' AND p.version=?)`,
        group,
        roleId,
        positionId,
        pv,
      ),
    );
  }
  function related(entityId: string) {
    const upd =
      action === "promote"
        ? db
            .prepare(
              "UPDATE tm_leads SET candidate_id=?,version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?",
            )
            .bind(entityId, now, group, lead.id, expected)
        : db
            .prepare(
              "UPDATE tm_leads SET version=version+1,updated_at=? WHERE account_group_id=? AND id=? AND version=?",
            )
            .bind(now, group, lead.id, expected);
    const writes = [...checks, upd, tenantRequireChanges(db)];
    if (action === "convert") {
      writes.push(
        tenantTransactionCheck(
          db,
          `EXISTS(SELECT 1 FROM recruitment_candidates c JOIN recruitment_applications a ON a.account_group_id=c.account_group_id AND a.candidate_id=c.id
          WHERE c.account_group_id=? AND c.id=? AND a.id=? AND c.deleted_at='' AND a.deleted_at=''
          AND (c.status='active' OR (c.status IN ('archived','hired') AND a.current_stage IN ('hired','withdrawn','rejected','talent_pool'))))`,
          group, lead.candidateId, entityId,
        ),
        tenantTransactionCheck(
          db,
          `EXISTS(SELECT 1 FROM recruitment_applications a JOIN recruitment_position_requisitions m ON m.account_group_id=a.account_group_id AND m.requisition_id=a.requisition_id
        WHERE a.account_group_id=? AND a.id=? AND a.candidate_id=? AND m.position_id=? AND a.deleted_at='')`,
          group,
          entityId,
          lead.candidateId,
          positionId,
        ),
        db
          .prepare(
            "INSERT INTO tm_transfers VALUES(?,?,?,?,?,?) ON CONFLICT(account_group_id,lead_id,position_id) DO NOTHING",
          )
          .bind(group, lead.id, positionId, entityId, scope.actorUsername, now),
        tenantTransactionCheck(db,"EXISTS(SELECT 1 FROM tm_transfers WHERE account_group_id=? AND lead_id=? AND position_id=? AND application_id=?)",group,lead.id,positionId,entityId),
      );
    } else
      writes.push(
        talentContactAllowedCheck(db, scope, { candidateId: entityId, leadId: lead.id }),
        tenantTransactionCheck(
          db,
          "EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at='' AND status='active')",
          group,
          entityId,
        ),
      );
    const candidateId = action === "promote" ? entityId : lead.candidateId;
    const applicationId = action === "convert" ? entityId : "";
    writes.push(...sharedCompany, ...buildCandidateWorkExperienceStatements(db, group, {
      candidateId, sourceKind: "sourcing", sourceDocId: lead.id, updatedAt: now,
      experiences: [{ companyName, jobTitle: lead.title }],
    }), db.prepare(`INSERT INTO person_lifecycle_links(account_group_id,id,lead_id,candidate_id,application_id,created_at,updated_at)
        VALUES(?1,coalesce((SELECT id FROM person_lifecycle_links WHERE account_group_id=?1 AND lead_id=?3
          AND application_id IN (?5,'') ORDER BY (application_id=?5) DESC,id LIMIT 1),?2),?3,?4,?5,?6,?6)
        ON CONFLICT(account_group_id,id) DO UPDATE SET candidate_id=excluded.candidate_id,
          application_id=coalesce(nullif(excluded.application_id,''),person_lifecycle_links.application_id),updated_at=excluded.updated_at`)
      .bind(group, applicationId ? `sourcing:${lead.id}:${applicationId}` : `sourcing:${lead.id}`,
        lead.id, candidateId, applicationId, now),
    receipt.insert(action === "convert" ? {...result,id:entityId} : result));
    return writes;
  }
  async function existingApplication() {
    const original = await db.prepare("SELECT application_id FROM tm_transfers WHERE account_group_id=? AND lead_id=? AND position_id=?")
      .bind(group,lead.id,positionId).first<string>("application_id");
    const row = await db
      .prepare(
        `SELECT a.id FROM recruitment_applications a JOIN recruitment_position_requisitions m ON m.account_group_id=a.account_group_id AND m.requisition_id=a.requisition_id
      WHERE a.account_group_id=? AND m.position_id=? AND a.candidate_id=? AND a.deleted_at='' AND (?4 IS NULL OR a.id=?4)
      ORDER BY a.current_stage IN ('hired','withdrawn','rejected','talent_pool'),a.created_at DESC,a.id LIMIT 1`,
      )
      .bind(group, positionId, lead.candidateId, original)
      .first<{ id: string }>();
    if (original && !row) throw expectedHttpError("resource_not_found");
    if (row && !(await canAccessApplication(db, actor, row.id)))
      throw expectedHttpError("access_denied");
    return row?.id;
  }
  try {
    let linked: string | undefined;
    if (action === "promote") {
      const choice = text(input.candidateId, 160, false);
      if (lead.candidateId && choice && lead.candidateId !== choice)
        throw expectedHttpError("state_conflict");
      linked = lead.candidateId || choice || undefined;
      if (linked) await assertTalentContactAllowed(db, scope, { candidateId: linked, leadId: lead.id });
      if (!linked && input.distinct !== true)
        checks.push(
          tenantTransactionCheck(
            db,
            "(SELECT count(*) FROM recruitment_candidates WHERE account_group_id=? AND name=? COLLATE NOCASE AND deleted_at='')=1",
            group,
            lead.name,
          ),
        );
      // The count runs after creation inside the same transaction and includes the new candidate.
    } else linked = await existingApplication();
    if (linked) {
      await runTenantTransaction(db, scope, related(linked));
      return action === "convert" ? {...result,id:linked} : result;
    }
    const repository = createRecruitmentRepository(db, scope);
    const bound = {
      ...repository,
      executeAction: (cmd: Parameters<typeof repository.executeAction>[0]) =>
        repository.executeAction({ ...cmd, relatedWrites: related }),
    };
    const operation =
      action === "promote" ? "create_candidate" : "create_application";
    const ctx = await createRecruitmentActionContext(
      {
        database: db,
        repository: bound,
        occurredAt: now,
        idFactory: () => crypto.randomUUID(),
      },
      actor,
      operation,
      crypto.randomUUID(),
    );
    if (action === "promote")
      await runCandidateAction(ctx, "create_candidate", {
        name: lead.name,
        currentTitle: lead.title,
        source: "人才地图",
        profilePayload: { libraryEntrySource: "manual_talent_pool" },
      });
    else {
      const application = await runApplicationAction(ctx, "create_application", {
        positionId,
        candidateId: lead.candidateId,
        expectedPositionVersion: input.positionVersion,
        includePositionHistory: true,
        source: "人才地图寻访",
      });
      if (typeof application.item?.id !== "string") throw expectedHttpError("state_conflict");
      return {...result,id:application.item.id};
    }
    return result;
  } catch (error) {
    const done = await receipt.replay();
    if (done) return done;
    if (action === "convert") {
      const existing = await existingApplication();
      if (existing) {
        await runTenantTransaction(db, scope, related(existing));
        return {...result,id:existing};
      }
    }
    throw error;
  }
}
