import type { TenantScope } from "../accountGroupTypes";
import { currentMapRoles, rolePermission } from "./access";
import { activeLeadCompany } from "./sourcingRecordEvents";

export type TalentMapFollowup = {
  id: string;
  leadId: string;
  roleTitle: string;
  outcome: string;
  note: string;
  actor: string;
  createdAt: string;
  nextOn: string;
};

/** Candidate visibility is decided by recruitment. The notes still require access to their source role. */
export async function readCandidateTalentMapFollowups(db: D1Database, scope: TenantScope, candidateIds: readonly string[]) {
  const result = new Map<string, TalentMapFollowup[]>();
  if (!candidateIds.length) return result;
  const access = rolePermission(scope, "external");
  const { results } = await db.prepare(`SELECT l.candidate_id AS candidateId,f.id,l.id AS leadId,r.title AS roleTitle,
        f.outcome,f.note,f.actor_username AS actor,f.created_at AS createdAt,f.next_on AS nextOn
    FROM json_each(?2) wanted JOIN tm_leads l ON l.account_group_id=?1 AND l.candidate_id<>'' AND l.candidate_id=wanted.value
    JOIN tm_followups f ON f.account_group_id=l.account_group_id AND f.lead_id=l.id
    JOIN ${currentMapRoles} r ON r.account_group_id=l.account_group_id AND r.id=l.role_id
    WHERE l.archived=0 AND l.candidate_trashed=0 AND ${activeLeadCompany} AND (${access.sql})
      AND NOT EXISTS(SELECT 1 FROM tm_sourcing_record_events e WHERE e.account_group_id=f.account_group_id
        AND e.entity_type='followup' AND e.entity_id=f.id AND e.action='withdraw')
    ORDER BY f.created_at DESC,f.rowid DESC`).bind(scope.accountGroupId, JSON.stringify(candidateIds), ...access.bindings)
    .all<TalentMapFollowup & { candidateId: string }>();
  for (const { candidateId, ...followup } of results) {
    const existing = result.get(candidateId);
    if (existing) existing.push(followup);
    else result.set(candidateId, [followup]);
  }
  return result;
}
