import type { TenantScope } from "../accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "../tenantTransactions";
import {
  credential, identityRecords, normalizeIdentityText, personalEmail, personalPhone,
  type IntakeIdentity, type IntakeIdentityCandidate,
} from "./intakeIdentity";

type Contact = Pick<IntakeIdentityCandidate, "id" | "name" | "email" | "phone" | "profile_payload">;
type IdentityKey = [kind: "normalized_name" | "phone" | "email" | "id_card_hash", value: string];

async function hashCredential(value: string) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(result)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function contactKeys(candidate: Contact) {
  const phones = new Set<string>();
  const emails = new Set<string>();
  const ids = new Set<string>();
  for (const value of [candidate, ...identityRecords(candidate.profile_payload)]) {
    const phone = personalPhone(typeof value.phone === "string" ? value.phone : undefined);
    const email = personalEmail(typeof value.email === "string" ? value.email : undefined);
    const idNumber = "idNumber" in value && typeof value.idNumber === "string" ? credential(value.idNumber) : "";
    if (phone) phones.add(phone);
    if (email) emails.add(email);
    if (idNumber) ids.add(idNumber);
  }
  const keys: IdentityKey[] = [["normalized_name", normalizeIdentityText(candidate.name)]];
  for (const phone of phones) keys.push(["phone", phone]);
  for (const email of emails) keys.push(["email", email]);
  for (const idNumber of await Promise.all([...ids].map(hashCredential))) keys.push(["id_card_hash", idNumber]);
  return JSON.stringify(keys);
}

const insertContactKeys = `INSERT INTO recruitment_candidate_identity_keys(account_group_id,candidate_id,key_type,key_value,created_at)
  SELECT ?1,?2,j.value->>0,j.value->>1,?4 FROM json_each(?3) j`;
const ignoreDuplicate = "ON CONFLICT(account_group_id,candidate_id,key_type,key_value) DO NOTHING";
const indexResumes = `INSERT INTO recruitment_candidate_identity_keys(account_group_id,candidate_id,key_type,key_value,created_at)
  SELECT c.account_group_id,c.id,'resume_sha256',lower(d.sha256),min(d.created_at)
  FROM recruitment_documents d JOIN recruitment_candidates c ON c.account_group_id=d.account_group_id AND c.id=d.entity_id
  WHERE c.account_group_id=?1 AND c.id=?2 AND c.identity_indexed=0
    AND d.entity_type='candidate' AND d.document_type='resume' AND d.deleted_at='' AND d.sha256<>''`;
const groupResumeKeys = `GROUP BY c.account_group_id,c.id,lower(d.sha256) ${ignoreDuplicate}`;

/** Join these statements to the candidate's write transaction. Resume keys follow document writes. */
export async function refreshCandidateIdentityKeys(db: D1Database, group: string, candidate: Contact, at: string) {
  const keys = await contactKeys(candidate);
  return [
    db.prepare(`DELETE FROM recruitment_candidate_identity_keys
      WHERE account_group_id=?1 AND candidate_id=?2 AND key_type<>'resume_sha256'
        AND NOT EXISTS(SELECT 1 FROM json_each(?3) j WHERE j.value->>0=key_type AND j.value->>1=key_value)`)
      .bind(group, candidate.id, keys),
    db.prepare(`${insertContactKeys} WHERE EXISTS(SELECT 1 FROM recruitment_candidates WHERE account_group_id=?1 AND id=?2) ${ignoreDuplicate}`)
      .bind(group, candidate.id, keys, at),
    db.prepare(`${indexResumes} ${groupResumeKeys}`).bind(group, candidate.id),
    db.prepare("UPDATE recruitment_candidates SET identity_indexed=1 WHERE account_group_id=? AND id=? AND identity_indexed=0")
      .bind(group, candidate.id),
  ];
}

/** Index pre-Phase 1 candidates once. The pending index also covers rows restored after migration. */
export async function backfillCandidateIdentityKeys(db: D1Database, scope: TenantScope, at: string) {
  const group = scope.accountGroupId;
  for (;;) {
    const pending = await db.prepare(`SELECT id,name,email,phone,profile_payload,version FROM recruitment_candidates
      WHERE account_group_id=? AND identity_indexed=0 AND deleted_at='' AND status<>'deleted' ORDER BY id LIMIT 25`)
      .bind(group).all<Contact & { version: number }>();
    if (!pending.results.length) return;
    const statements = await Promise.all(pending.results.map(async row => [
      db.prepare(`${insertContactKeys} WHERE EXISTS(SELECT 1 FROM recruitment_candidates
        WHERE account_group_id=?1 AND id=?2 AND version=?5 AND identity_indexed=0 AND deleted_at='' AND status<>'deleted') ${ignoreDuplicate}`)
        .bind(group, row.id, await contactKeys(row), at, row.version),
      db.prepare(`${indexResumes} AND c.version=?3 AND c.deleted_at='' AND c.status<>'deleted' ${groupResumeKeys}`)
        .bind(group, row.id, row.version),
      db.prepare(`UPDATE recruitment_candidates SET identity_indexed=1
        WHERE account_group_id=? AND id=? AND version=? AND identity_indexed=0 AND deleted_at='' AND status<>'deleted'`)
        .bind(group, row.id, row.version),
    ]));
    await runTenantTransaction(db, scope, statements.flat());
  }
}

const matchedRows = `SELECT c.id,c.name,c.phone,c.email,c.profile_payload,c.version,c.status,
  coalesce((SELECT k.key_value FROM recruitment_candidate_identity_keys k WHERE k.account_group_id=c.account_group_id
    AND k.candidate_id=c.id AND k.key_type='resume_sha256' AND k.key_value=?3),'') AS resumeSha256
  FROM (SELECT DISTINCT k.candidate_id FROM json_each(?2) wanted
    JOIN recruitment_candidate_identity_keys k ON k.account_group_id=?1
      AND k.key_type=wanted.value->>0 AND k.key_value=wanted.value->>1) matched
  JOIN recruitment_candidates c ON c.account_group_id=?1 AND c.id=matched.candidate_id
  WHERE c.deleted_at='' AND c.status<>'deleted' AND c.id<>?4 ORDER BY c.id`;
const matchedVersions = `SELECT json_group_array(json_array(id,version,status,resumeSha256)) AS versions FROM (${matchedRows})`;

export async function readIntakeIdentityMatches(db: D1Database, group: string, input: IntakeIdentity, excludeId = "") {
  const idNumber = credential(input.idNumber);
  const keys: IdentityKey[] = [
    ["normalized_name", normalizeIdentityText(input.name)],
    ["email", personalEmail(input.email)],
    ["phone", personalPhone(input.phone)],
    ["id_card_hash", idNumber ? await hashCredential(idNumber) : ""],
  ];
  const bindings = [group, JSON.stringify(keys.filter(([, value]) => value)), input.resumeSha256?.toLowerCase() ?? "", excludeId];
  const { results: candidates } = await db.prepare(matchedRows).bind(...bindings).all<IntakeIdentityCandidate>();
  const snapshot = JSON.stringify(candidates.map(row => [row.id,row.version,row.status,row.resumeSha256]));
  return {
    candidates,
    check: tenantTransactionCheck(db, `(${matchedVersions})=?5`, ...bindings, snapshot),
    async changed() {
      return await db.prepare(matchedVersions).bind(...bindings).first("versions") !== snapshot;
    },
  };
}
