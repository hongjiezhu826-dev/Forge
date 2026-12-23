import { insertCompanyContact } from "./companyContacts";
import type { TenantScope } from "../accountGroupTypes";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { tenantTransactionCheck } from "../tenantTransactions";
import { assertTalentContactAllowed, candidateContactBlockedSql, talentContactAllowedCheck, talentContactPolicyWrites } from "../talentContactPolicies";
import { mapRoleGuard, requireMapRole } from "./access";
import { channelNames, channelOf } from "../../lib/talent/sourcingChannels";
import { sourcingJobLink } from "./sourcingJobs";
import { canAccessApplication, resolveRecruitmentScope } from "../recruitment/policy";
import {
  command,
  date,
  text,
  version,
  type Data,
  type Entity,
} from "./commands";
import { transferLead } from "./sourcingTransfer";
import { readSourcingTransfers, type SourcingTransfer } from "./transferReceipt";
import { linkMarketCompany, syncMarketContact } from "./sharedMarketPool";
import { activeLeadCompany, changeCompanyVisibility, recordEvent, removed, restoreLead, withdrawFollowup } from "./sourcingRecordEvents";

const companyColumns =
  "id,name,target_title targetTitle,reason,owner_username owner,version,updated_at updatedAt";
export const leadColumns = `l.id,l.role_id roleId,l.company_id companyId,l.name,l.title,l.source,l.verified_on verifiedOn,l.review_on reviewOn,
  l.verified,l.contact,l.interested,l.contacted,l.candidate_id candidateId,l.owner_username owner,l.next_on nextOn,l.version,l.updated_at updatedAt`;
export type Lead = {
  id: string;
  roleId: string;
  companyId: string;
  name: string;
  title: string;
  source: string;
  verifiedOn: string;
  reviewOn: string;
  verified: number;
  contact: string;
  interested: number;
  contacted: number;
  candidateId: string;
  owner: string;
  nextOn: string;
  version: number;
  updatedAt: string;
};
type Company = {
  id: string;
  name: string;
  targetTitle: string;
  reason: string;
  owner: string;
  version: number;
  updatedAt: string;
  contactCount: number;
};
const activeLead = `l.archived=0 AND ${activeLeadCompany}`;
const activeCandidateLink = `l.candidate_id='' OR EXISTS(SELECT 1 FROM recruitment_candidates c WHERE c.account_group_id=l.account_group_id AND c.id=l.candidate_id AND c.deleted_at='')`;
export const visibleLead = `${activeLead} AND (${activeCandidateLink})`;
const workspaceLead = `${activeLead} AND (l.candidate_trashed=1 OR ${activeCandidateLink})`;

async function recruitmentPipeline(db: D1Database, scope: TenantScope, roleId: string) {
  const group = scope.accountGroupId;
  const access = await resolveRecruitmentScope(db, {
    accountGroup: scope, userId: scope.actorUserId, username: scope.actorUsername, role: scope.effectiveRole,
  });
  const rows = await db.prepare(`SELECT a.id applicationId,c.id candidateId,c.name,c.current_title title,
    a.current_stage stage,p.id positionId,q.id requisitionId,q.business_unit businessUnit,q.department,
    q.created_by createdBy,q.hrbp_username hrbpUsername,q.status requisitionStatus,
    coalesce(nullif(origin.source,''),a.source) source
    FROM tm_roles r
    JOIN recruitment_positions p ON p.account_group_id=r.account_group_id AND p.deleted_at='' AND ${sourcingJobLink("p")}
    JOIN recruitment_position_requisitions l ON l.account_group_id=p.account_group_id AND l.position_id=p.id
    JOIN recruitment_requisitions q ON q.account_group_id=l.account_group_id AND q.id=l.requisition_id AND q.deleted_at=''
    JOIN recruitment_applications a ON a.account_group_id=q.account_group_id AND a.requisition_id=q.id
    JOIN recruitment_candidates c ON c.account_group_id=a.account_group_id AND c.id=a.candidate_id AND c.deleted_at=''
    LEFT JOIN tm_transfers t ON t.account_group_id=a.account_group_id AND t.position_id=p.id AND t.application_id=a.id AND a.source='人才地图寻访'
    LEFT JOIN tm_leads origin ON origin.account_group_id=t.account_group_id AND origin.id=t.lead_id
      AND origin.role_id=r.id AND origin.archived=0 AND NOT ${removed("lead", "origin")} AND NOT ${removed("company", "origin", "company_id")}
    WHERE r.account_group_id=? AND r.id=? AND a.deleted_at='' AND a.status='active'
      AND a.current_stage NOT IN ('hired','withdrawn','rejected','talent_pool')
      AND q.status NOT IN ('filled','staffed','closed','cancelled','rejected')
    ORDER BY a.updated_at DESC,a.id,p.id,origin.id IS NULL,origin.id`).bind(group, roleId).all<{
      applicationId: string; candidateId: string; name: string; title: string; stage: string; source: string; positionId: string;
      requisitionId: string; businessUnit: string; department: string; createdBy: string; hrbpUsername: string; requisitionStatus: string;
    }>();
  const channels = Object.entries(channelNames).map(([channel, name]) => ({ channel, name, count: 0,
    candidates: [] as Array<Pick<(typeof rows.results)[number], "applicationId" | "candidateId" | "name" | "title" | "stage" | "source" | "positionId">>,
  }));
  const byChannel = new Map(channels.map(channel => [channel.channel, channel]));
  const seen = new Set<string>();
  for (const { requisitionId, businessUnit, department, createdBy, hrbpUsername, requisitionStatus, ...candidate } of rows.results) {
    if (seen.has(candidate.candidateId) || !canAccessApplication(access, { id: candidate.applicationId,
      requisition: { id: requisitionId, businessUnit, department, createdBy, hrbpUsername, status: requisitionStatus },
    })) continue;
    seen.add(candidate.candidateId);
    const channel = byChannel.get(channelOf(candidate.source))!;
    channel.candidates.push(candidate);
    channel.count++;
  }
  return channels;
}
export async function requireLead(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
  leadId: unknown,
) {
  const row = await db
    .prepare(
      `SELECT ${leadColumns} FROM tm_leads l WHERE l.account_group_id=? AND l.role_id=? AND l.id=? AND ${visibleLead}`,
    )
    .bind(scope.accountGroupId, roleId, text(leadId))
    .first<Lead>();
  if (!row) throw expectedHttpError("resource_not_found");
  return row;
}
export async function sourceWorkspace(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
) {
  await requireMapRole(db, scope, roleId, "external");
  const group = scope.accountGroupId;
  const [companies, leads, followups, transfers, positions, members, removedCompanies, removedLeads, pipeline] =
    await Promise.all([
      db
        .prepare(
          `SELECT ${companyColumns},(SELECT COUNT(*) FROM tm_company_contacts k WHERE k.account_group_id=c.account_group_id
            AND k.company_id=c.id AND NOT ${removed("company_contact","k")}) contactCount FROM tm_companies c
            WHERE c.account_group_id=? AND c.role_id=? AND NOT ${removed("company","c")} ORDER BY c.name,c.target_title`,
        )
        .bind(group, roleId)
        .all<Company>(),
      db
        .prepare(
          `SELECT ${leadColumns},l.candidate_trashed FROM tm_leads l WHERE l.account_group_id=? AND l.role_id=? AND ${workspaceLead} ORDER BY l.updated_at DESC,l.id`,
        )
        .bind(group, roleId)
        .all<Lead & { candidate_trashed: number }>(),
      db
        .prepare(
          `SELECT f.id,f.lead_id leadId,f.outcome,f.note,f.owner_username owner,f.next_on nextOn,f.actor_username actor,f.created_at createdAt,
      w.reason withdrawnReason,w.actor_username withdrawnBy,w.created_at withdrawnAt,
      EXISTS(SELECT 1 FROM tm_sourcing_record_events base WHERE base.account_group_id=f.account_group_id AND base.entity_type='followup'
        AND base.entity_id=f.id AND base.action='recorded') hasOwnerSnapshot
      FROM tm_followups f JOIN tm_leads l ON l.account_group_id=f.account_group_id AND l.id=f.lead_id
      LEFT JOIN tm_sourcing_record_events w ON w.account_group_id=f.account_group_id AND w.entity_type='followup' AND w.entity_id=f.id AND w.action='withdraw'
      WHERE l.account_group_id=? AND l.role_id=? AND ${workspaceLead} ORDER BY f.created_at DESC,f.rowid DESC`,
        )
        .bind(group, roleId)
        .all<{
          id: string;
          leadId: string;
          outcome: string;
          note: string;
          owner: string;
          nextOn: string;
          actor: string;
          createdAt: string;
          withdrawnReason: string | null; withdrawnBy: string | null; withdrawnAt: string | null; hasOwnerSnapshot: number;
        }>(),
      readSourcingTransfers(db, scope, roleId),
      db
        .prepare(
          `SELECT p.id,p.title,p.business_unit businessUnit,p.department,p.version,p.status
      FROM tm_roles r JOIN recruitment_positions p ON p.account_group_id=r.account_group_id AND ${sourcingJobLink("p")}
      WHERE r.account_group_id=? AND r.id=? AND p.deleted_at='' AND p.status='active' ORDER BY p.title,p.id`,
        )
        .bind(group, roleId)
        .all<{ id: string; title: string; businessUnit: string; department: string; version: number; status: string }>(),
      db
        .prepare(
          `SELECT DISTINCT u.username,u.display_name name FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=? AND m.status='active'
      WHERE u.status='active' AND m.role IN ('owner','site_admin','hrvp','hr_specialist') ORDER BY u.username`,
        )
        .bind(group)
        .all<{ username: string; name: string }>(),
      db.prepare(`SELECT c.id,c.name,c.target_title title,c.version FROM tm_companies c WHERE c.account_group_id=? AND
        c.role_id=? AND ${removed("company","c")} ORDER BY c.name,c.target_title`)
        .bind(group,roleId).all<{id:string;name:string;title:string;version:number}>(),
      db.prepare(`SELECT l.id,l.name,l.title,l.version,c.name company FROM tm_leads l JOIN tm_companies c
        ON c.account_group_id=l.account_group_id AND c.id=l.company_id WHERE l.account_group_id=? AND l.role_id=?
        AND l.archived=1 AND l.name<>'' AND ${activeLeadCompany} AND ${removed("lead","l")}
        AND (l.candidate_id='' OR EXISTS(SELECT 1 FROM recruitment_candidates a WHERE a.account_group_id=l.account_group_id AND a.id=l.candidate_id AND a.deleted_at=''))
        ORDER BY c.name,l.name,l.id`).bind(group,roleId).all<{id:string;name:string;title:string;company:string;version:number}>(),
      recruitmentPipeline(db, scope, roleId),
    ]);
  await requireMapRole(db, scope, roleId, "external");
  const manage=mapRoleGuard(scope,roleId,"externalManage");
  const canManage=Boolean(await db.prepare("SELECT 1 WHERE "+manage.sql).bind(...manage.bindings).first());
  return {
    companies: companies.results,
    leads: leads.results.map(({ candidate_trashed, ...lead }) => ({ ...lead, candidateTrashed: Boolean(candidate_trashed) })),
    followups: followups.results,
    transfers,
    recruitmentPipeline: pipeline,
    positions: canManage ? positions.results : [],
    members: canManage ? members.results : [],
    removedCompanies: canManage ? removedCompanies.results : [], removedLeads: canManage ? removedLeads.results : [],
  };
}
export async function externalSummary(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
) {
  await requireMapRole(db, scope, roleId, "external");
  const p = mapRoleGuard(scope, roleId, "external");
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(DISTINCT c.name COLLATE NOCASE) FROM tm_companies c WHERE c.account_group_id=? AND c.role_id=? AND NOT ${removed("company","c")}) companies,
    COUNT(DISTINCT CASE WHEN l.verified=1 AND l.interested=1 AND l.contact='allowed' THEN coalesce(nullif(l.candidate_id,''),l.id) END) engaged,
    COUNT(DISTINCT CASE WHEN EXISTS(SELECT 1 FROM tm_transfers t JOIN recruitment_applications a ON a.account_group_id=t.account_group_id AND a.id=t.application_id AND a.deleted_at='' WHERE t.account_group_id=l.account_group_id AND t.lead_id=l.id) THEN coalesce(nullif(l.candidate_id,''),l.id) END) converted
    FROM tm_leads l WHERE l.account_group_id=? AND l.role_id=? AND ${visibleLead} HAVING (${p.sql})`,
    )
    .bind(
      scope.accountGroupId,
      roleId,
      scope.accountGroupId,
      roleId,
      ...p.bindings,
    )
    .first<{ companies: number; engaged: number; converted: number }>();
  if (!row) throw expectedHttpError("resource_not_found");
  return row;
}
export async function searchCandidates(
  db: D1Database,
  scope: TenantScope,
  roleId: string,
  query: string,
) {
  await requireMapRole(db, scope, roleId, "externalManage");
  const term = text(query, 160, false);
  if (!term) return [];
  const guard = mapRoleGuard(scope, roleId, "externalManage");
  return (
    await db
      .prepare(
        `SELECT c.id,c.name,c.current_title title FROM recruitment_candidates c
    WHERE c.account_group_id=? AND c.deleted_at='' AND c.status='active' AND (instr(lower(c.name),lower(?))>0 OR c.id=?)
      AND NOT ${candidateContactBlockedSql} AND (${guard.sql})
    ORDER BY c.name,c.id LIMIT 50`,
      )
      .bind(scope.accountGroupId, term, term, ...guard.bindings)
      .all<{ id: string; name: string; title: string }>()
  ).results;
}
export function insertCompany(
  db: D1Database, group: string, roleId: string, companyId: string, input: Data, owner: string, now: string,
) {
  const name = text(input.name);
  const company = db.prepare(`INSERT INTO tm_companies(account_group_id,id,role_id,name,target_title,reason,owner_username,version,updated_at)
    VALUES(?,?,?,?,?,?,?,1,?)`)
    .bind(group, companyId, roleId, name, text(input.targetTitle), text(input.reason, 1500, false), owner, now);
  const shared = linkMarketCompany(db, group, { id: companyId, name }, owner, now);
  const contact = insertCompanyContact(db, group, companyId, input, now);
  return [company, ...shared, ...(contact ? [contact.statement, syncMarketContact(db, group, contact.id, "company_contact", owner)] : [])];
}

export async function sourceAction(
  db: D1Database,
  scope: TenantScope,
  input: Data,
): Promise<Entity & {applicationId?: string; transfer?: SourcingTransfer}> {
  const roleId = text(input.roleId),
    action = text(input.action, 36),
    group = scope.accountGroupId,
    actor = scope.actorUsername;
  await requireMapRole(db, scope, roleId, "externalManage");
  if (action === "promote") return transferLead(db, scope, roleId, action, input);
  if (action === "convert") {
    const saved = await transferLead(db, scope, roleId, action, input);
    const leadId = text(input.leadId), positionId = text(input.positionId);
    const [transfer] = await readSourcingTransfers(db,scope,roleId,{leadId,positionId});
    await requireMapRole(db,scope,roleId,"externalManage");
    // Older command receipts store the lead ID. New receipts also pin the original application.
    if (!transfer || (saved.id !== leadId && transfer.applicationId !== saved.id)) throw expectedHttpError("resource_not_found");
    return {id:leadId,version:saved.version,applicationId:transfer.applicationId,transfer};
  }
  const access = mapRoleGuard(scope, roleId, "externalManage");
  return command(db, scope, "sourcing." + action, input, access, async () => {
    const now = new Date().toISOString();
    if (action === "removeCompany" || action === "restoreCompany") return changeCompanyVisibility(db,scope,roleId,input,now);
    if (action === "restoreLead") return restoreLead(db,scope,roleId,input,now);
    const owner = text(input.owner || actor),
      checks: D1PreparedStatement[] = [];
    if (owner.toLowerCase() !== actor.toLowerCase())
      checks.push(
        tenantTransactionCheck(
          db,
          `EXISTS(SELECT 1 FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
       WHERE m.account_group_id=? AND u.username=? COLLATE NOCASE AND u.status='active' AND m.status='active' AND m.role IN ('owner','hrvp','site_admin','hr_specialist'))`,
          group,
          owner,
        ),
      );
    if (action === "company") {
      const id = crypto.randomUUID();
      const statements = insertCompany(db, group, roleId, id, input, owner, now);
      return {
        entity: { id, version: 1 },
        statements,
        checks,
        required: [0],
      };
    }
    if (action === "lead") {
      const id = crypto.randomUUID(),
        companyId = text(input.companyId),
        candidateId = text(input.candidateId, 160, false);
      const candidate = candidateId
        ? await db
            .prepare(
              "SELECT name,version FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at='' AND status='active'",
            )
            .bind(group, candidateId)
            .first<{ name: string; version: number }>()
        : null;
      if (candidateId && !candidate)
        throw expectedHttpError("resource_not_found");
      const name = candidate?.name ?? text(input.name),
        contact = text(input.contact, 12),
        verified = input.verified === true || !!candidate;
      if (!["pending", "allowed"].includes(contact))
        throw expectedHttpError("invalid_request");
      const verifiedOn = date(input.verifiedOn),
        reviewOn = date(input.reviewOn);
      if (reviewOn < verifiedOn) throw expectedHttpError("invalid_request");
      if (candidate) {
        await assertTalentContactAllowed(db, scope, { candidateId });
        checks.push(
          tenantTransactionCheck(
            db,
            "EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND version=? AND deleted_at='' AND status='active')",
            group,
            candidateId,
            candidate.version,
          ),
          talentContactAllowedCheck(db, scope, { candidateId }),
        );
      }
      if (input.distinct !== true)
        checks.push(
          tenantTransactionCheck(
            db,
            `NOT EXISTS(SELECT 1 FROM tm_leads l WHERE l.account_group_id=? AND l.role_id=? AND lower(l.name)=lower(?) AND ${visibleLead})`,
            group,
            roleId,
            name,
          ),
        );
      checks.push(
        tenantTransactionCheck(
          db,
          `EXISTS(SELECT 1 FROM tm_companies c WHERE c.account_group_id=? AND c.role_id=? AND c.id=? AND NOT ${removed("company","c")})`,
          group,
          roleId,
          companyId,
        ),
      );
      const st = db
        .prepare(
          `INSERT INTO tm_leads(account_group_id,id,role_id,company_id,name,title,source,verified_on,review_on,verified,contact,candidate_id,owner_username,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          group,
          id,
          roleId,
          companyId,
          name,
          text(input.title),
          text(input.source, 1000),
          verifiedOn,
          reviewOn,
          verified ? 1 : 0,
          contact,
          candidateId,
          owner,
          now,
        );
      return {
        entity: { id, version: 1 },
        statements: [st],
        checks,
        required: [0],
      };
    }
    const lead = await requireLead(db, scope, roleId, input.leadId),
      expected = version(input.version);
    const subject = { candidateId: lead.candidateId, leadId: lead.id };
    if (action === "follow" || action === "verify") {
      await assertTalentContactAllowed(db, scope, subject);
      checks.push(talentContactAllowedCheck(db, scope, subject));
    }
    if (lead.version !== expected) throw expectedHttpError("state_conflict");
    if (action === "withdrawFollowup") return withdrawFollowup(db,scope,lead,input,now);
    checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM tm_leads l WHERE l.account_group_id=? AND l.id=? AND l.role_id=? AND ${visibleLead})`,group,lead.id,roleId));
    const statements: D1PreparedStatement[] = [];
    const predicate =
      " WHERE account_group_id=? AND role_id=? AND id=? AND version=? AND archived=0";
    const keys = [group, roleId, lead.id, expected];
    if (action === "follow") {
      if (lead.contact !== "allowed") throw expectedHttpError("state_conflict");
      const outcome = text(input.outcome, 24);
      if (
        !["contacted", "interested", "declined", "unreachable"].includes(
          outcome,
        )
      )
        throw expectedHttpError("invalid_request");
      const next = date(input.nextOn, false),
        note = text(input.note, 2000);
      const followupId = crypto.randomUUID();
      statements.push(
        db
          .prepare(
            "UPDATE tm_leads SET contacted=1,interested=?,next_on=?,owner_username=?,version=version+1,updated_at=?" +
              predicate,
          )
          .bind(
            outcome === "interested"
              ? 1
              : outcome === "declined"
                ? 0
                : lead.interested,
            next,
            owner,
            now,
            ...keys,
          ),
      );
      statements.push(
        db
          .prepare("INSERT INTO tm_followups VALUES(?,?,?,?,?,?,?,?,?)")
          .bind(
            group,
            followupId,
            lead.id,
            outcome,
            note,
            owner,
            next,
            actor,
            now,
          ),
      );
      statements.push(recordEvent(db,scope,"followup",followupId,expected+1,"recorded",now,"",lead.owner));
    } else if (action === "stop") {
      const reason = text(input.note, 2000);
      statements.push(
        db
          .prepare(
            "UPDATE tm_leads SET contact='stopped',next_on='',owner_username=?,version=version+1,updated_at=?" +
              predicate,
          )
          .bind(owner, now, ...keys),
      );
      statements.push(
        db
          .prepare("INSERT INTO tm_followups VALUES(?,?,?,?,?,?,?,?,?)")
          .bind(
            group,
            crypto.randomUUID(),
            lead.id,
            "stopped",
            reason,
            owner,
            "",
            actor,
            now,
          ),
      );
      statements.push(...talentContactPolicyWrites(db, scope, {
        ...subject, id: `talent-map:${lead.id}`, status: "do_not_contact", reason, source: "talent_map",
      }, now));
      if (lead.candidateId) {
        statements.push(
          db
            .prepare(
              "UPDATE tm_leads SET contact='stopped',next_on='',version=version+1,updated_at=? WHERE account_group_id=? AND candidate_id=? AND id<>? AND archived=0",
            )
            .bind(now, group, lead.candidateId, lead.id),
        );
      }
    } else if (action === "verify") {
      if (lead.contact === "stopped") throw expectedHttpError("state_conflict");
      const contact = text(input.contact, 12),
        verifiedOn = date(input.verifiedOn),
        reviewOn = date(input.reviewOn);
      if (!["allowed", "pending"].includes(contact) || reviewOn < verifiedOn)
        throw expectedHttpError("invalid_request");
      statements.push(
        db
          .prepare(
            "UPDATE tm_leads SET source=?,verified=1,verified_on=?,review_on=?,contact=?,next_on=CASE WHEN ?='allowed' THEN next_on ELSE '' END,version=version+1,updated_at=?" +
              predicate,
          )
          .bind(
            text(input.source, 1000),
            verifiedOn,
            reviewOn,
            contact,
            contact,
            now,
            ...keys,
          ),
      );
    } else if (action === "archive") {
      statements.push(
        db
          .prepare(
            "UPDATE tm_leads SET archived=1,version=version+1,updated_at=?" +
              predicate,
          )
          .bind(now, ...keys),
        recordEvent(db,scope,"lead",lead.id,expected+1,"remove",now),
      );
    } else throw expectedHttpError("invalid_request");
    return {
      entity: { id: lead.id, version: expected + 1 },
      statements,
      checks,
      required: [0],
    };
  });
}
