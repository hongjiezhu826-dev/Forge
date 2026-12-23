import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import { normalizeOfferPhone } from "../lib/server/botRosterContacts";
import type { TenantScope } from "./accountGroupTypes";
import { personalPhone } from "./recruitment/intakeIdentity";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";
import { hasRecruitmentWorkbenchAccessWithDb, recruitmentWorkbenchAccessGuard } from "./recruitment/policy";

export type TalentContactSubject = { candidateId?: string; leadId?: string; phone?: string; email?: string };
type PolicyStatus = "allowed" | "cooldown" | "do_not_contact";
type Scope = Pick<TenantScope, "accountGroupId">;

const phoneKey = (phone?: string) => personalPhone(phone) || normalizeOfferPhone(phone?.normalize("NFKC").replace(/[\s.]/gu, "")) || "";
const emailKey = (email?: string) => email?.normalize("NFKC").trim().toLowerCase() || "";
const activePolicy = `(p.policy_status='do_not_contact' OR (p.policy_status='cooldown' AND julianday(p.cooldown_until)>julianday('now')))`;

/** c is a tenant-scoped recruitment_candidates row. Shared by reads and write guards. */
export const candidateContactBlockedSql = `(
  EXISTS(SELECT 1 FROM tm_contact_blocks b WHERE b.account_group_id=c.account_group_id AND b.candidate_id=c.id)
  OR EXISTS(SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=c.account_group_id
    AND p.candidate_id<>'' AND p.candidate_id=c.id AND ${activePolicy})
  OR EXISTS(SELECT 1 FROM tm_leads l JOIN talent_contact_policies p ON p.account_group_id=l.account_group_id
      AND p.lead_id<>'' AND p.lead_id=l.id
    WHERE l.account_group_id=c.account_group_id AND l.candidate_id<>'' AND l.candidate_id=c.id AND ${activePolicy})
  OR EXISTS(SELECT 1 FROM recruitment_candidate_identity_keys k JOIN talent_contact_policies p
      ON p.account_group_id=k.account_group_id AND p.identity_key_type=k.key_type
        AND p.identity_key_value<>'' AND p.identity_key_value=k.key_value
    WHERE k.account_group_id=c.account_group_id AND k.candidate_id=c.id AND k.key_type IN ('phone','email') AND ${activePolicy})
  OR EXISTS(SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=c.account_group_id
    AND p.identity_key_type='email' AND p.identity_key_value<>'' AND p.identity_key_value=lower(trim(c.email)) AND ${activePolicy})
  OR EXISTS(SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=c.account_group_id
    AND p.identity_key_type='phone' AND p.identity_key_value<>'' AND p.identity_key_value=c.phone AND ${activePolicy})
)`;

const contactBlockedSql = `
  EXISTS(SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=?1 AND ${activePolicy} AND (
    (p.candidate_id<>'' AND p.candidate_id=?2) OR (p.lead_id<>'' AND p.lead_id=?3)
    OR (p.identity_key_type='phone' AND p.identity_key_value<>'' AND p.identity_key_value=?4)
    OR (p.identity_key_type='email' AND p.identity_key_value<>'' AND p.identity_key_value=?5)
  ))
  OR EXISTS(SELECT 1 FROM tm_contact_blocks b WHERE b.account_group_id=?1 AND b.candidate_id=?2)
  OR EXISTS(SELECT 1 FROM (
    SELECT ?2 AS id
    UNION SELECT candidate_id FROM tm_leads WHERE account_group_id=?1 AND id=?3 AND candidate_id<>''
    UNION SELECT candidate_id FROM recruitment_candidate_identity_keys WHERE account_group_id=?1 AND key_type='phone' AND key_value=?4 AND ?4<>''
    UNION SELECT candidate_id FROM recruitment_candidate_identity_keys WHERE account_group_id=?1 AND key_type='email' AND key_value=?5 AND ?5<>''
  ) target JOIN recruitment_candidates c ON c.account_group_id=?1 AND c.id=target.id
    WHERE ${candidateContactBlockedSql})`;

function bindings(scope: Scope, subject: TalentContactSubject) {
  return [scope.accountGroupId, subject.candidateId ?? "", subject.leadId ?? "", phoneKey(subject.phone), emailKey(subject.email)];
}

export async function assertTalentContactAllowed(db: D1Database, scope: Scope, subject: TalentContactSubject) {
  if (await db.prepare(`SELECT 1 WHERE ${contactBlockedSql}`).bind(...bindings(scope, subject)).first()) {
    throw new DomainError({ code: "TALENT_CONTACT_BLOCKED", status: 409,
      reasonCode: "talent_contact_blocked", publicMessage: "该人选处于勿联或联系冷却期，无法继续触达。" });
  }
}

export function talentContactAllowedCheck(db: D1Database, scope: Scope, subject: TalentContactSubject) {
  return tenantTransactionCheck(db, `NOT (${contactBlockedSql})`, ...bindings(scope, subject));
}

type PolicyWrite = TalentContactSubject & { id: string; status: PolicyStatus; reason: string; cooldownUntil?: string; source: "talent_map" | "recruitment" };

/** Use inside the caller's authorized tenant write, alongside the lead or candidate mutation. */
export function talentContactPolicyWrites(db: D1Database, scope: TenantScope, policy: PolicyWrite, at: string) {
  const group = scope.accountGroupId, candidateId = policy.candidateId ?? "", leadId = policy.leadId ?? "";
  const keys = [["phone", phoneKey(policy.phone)], ["email", emailKey(policy.email)]].filter(([, value]) => value);
  const identities = keys.length ? keys : [["", ""]];
  const clear = db.prepare(`DELETE FROM talent_contact_policies WHERE account_group_id=?1 AND source_module=?2
    AND (id=?3||':phone' OR id=?3||':email' OR id=?3||':')`).bind(group, policy.source, policy.id);
  const insert = db.prepare(`INSERT INTO talent_contact_policies
    (account_group_id,id,candidate_id,lead_id,identity_key_type,identity_key_value,policy_status,cooldown_until,reason,source_module,updated_by,updated_at)
    SELECT ?1,?2||':'||(k.value->>0),?3,?4,k.value->>0,k.value->>1,?5,?6,?7,?8,?9,?10 FROM json_each(?11) k`)
    .bind(group, policy.id, candidateId, leadId, policy.status, policy.cooldownUntil ?? "", policy.reason,
      policy.source, scope.actorUsername, at, JSON.stringify(identities));
  if (!candidateId) return [clear, insert];
  // Pre-0167 blocks remain independent of a later policy written by either module.
  const preserveLegacy = db.prepare(`INSERT INTO talent_contact_policies
    (account_group_id,id,candidate_id,policy_status,reason,source_module,updated_by,updated_at)
    SELECT b.account_group_id,'legacy-tm-block:'||b.candidate_id,b.candidate_id,'do_not_contact','人才地图勿联记录','talent_map','',b.created_at
    FROM tm_contact_blocks b WHERE b.account_group_id=?1 AND b.candidate_id=?2
      AND NOT EXISTS(SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=b.account_group_id
        AND p.candidate_id=b.candidate_id AND p.policy_status='do_not_contact')`)
    .bind(group, candidateId);
  const mirror = policy.status === "do_not_contact"
    ? db.prepare("INSERT OR IGNORE INTO tm_contact_blocks(account_group_id,candidate_id,created_at) VALUES(?,?,?)").bind(group, candidateId, at)
    : db.prepare(`DELETE FROM tm_contact_blocks WHERE account_group_id=?1 AND candidate_id=?2
        AND NOT EXISTS(SELECT 1 FROM talent_contact_policies p WHERE p.account_group_id=?1 AND p.candidate_id=?2
          AND p.policy_status='do_not_contact')`).bind(group, candidateId);
  return [preserveLegacy, clear, insert, mirror];
}

export async function saveRecruitmentContactPolicy(db: D1Database, scope: TenantScope,
  input: Pick<PolicyWrite, "status" | "reason" | "cooldownUntil" | "phone" | "email"> & { candidateId: string }) {
  if (!await hasRecruitmentWorkbenchAccessWithDb(db, scope)) throw expectedHttpError("access_denied");
  const at = new Date().toISOString();
  const reason = input.reason.trim();
  const expires = input.cooldownUntil ? Date.parse(input.cooldownUntil) : NaN;
  if (!["allowed", "cooldown", "do_not_contact"].includes(input.status) || !reason || reason.length > 2000
    || input.status === "cooldown" && (!Number.isFinite(expires) || expires <= Date.now())) throw expectedHttpError("invalid_request");
  const candidateVisible = "EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=? AND id=? AND deleted_at='')";
  if (!await db.prepare(`SELECT 1 WHERE ${candidateVisible}`).bind(scope.accountGroupId, input.candidateId).first()) {
    throw expectedHttpError("resource_not_found");
  }
  const guard = recruitmentWorkbenchAccessGuard(scope);
  await runTenantTransaction(db, scope, talentContactPolicyWrites(db, scope, { ...input, reason,
    id: `recruitment:${input.candidateId}`, source: "recruitment", cooldownUntil: input.status === "cooldown" ? new Date(expires).toISOString() : "" }, at), {
    checks: [tenantTransactionCheck(db, guard.sql, ...guard.bindings), tenantTransactionCheck(db, candidateVisible, scope.accountGroupId, input.candidateId)],
  });
}
