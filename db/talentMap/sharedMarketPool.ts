import { companyKey } from "../../lib/recruitment/candidateWorkHistory";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { removed } from "./sourcingRecordEvents";

/** The role's existing company ID also identifies the association in the shared pool. */
export function linkMarketCompany(db: D1Database, group: string, company: { id: string; name: string }, actor: string, now: string) {
  const key = companyKey(company.name);
  if (!key) throw expectedHttpError("invalid_request");
  return [
    db.prepare(`INSERT INTO shared_target_companies(account_group_id,id,normalized_company_key,name,updated_by,updated_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(account_group_id,normalized_company_key) DO NOTHING`)
      .bind(group, company.id, key, company.name, actor, now),
    db.prepare(`INSERT INTO role_target_companies(account_group_id,id,role_id,org_position_id,company_id,target_title,reason,created_by,created_at)
      SELECT c.account_group_id,c.id,c.role_id,r.org_position_id,shared.id,c.target_title,c.reason,?,?
      FROM tm_companies c JOIN tm_roles r ON r.account_group_id=c.account_group_id AND r.id=c.role_id
      JOIN shared_target_companies shared ON shared.account_group_id=c.account_group_id AND shared.normalized_company_key=?
      WHERE c.account_group_id=? AND c.id=?
      ON CONFLICT(account_group_id,id) DO NOTHING`).bind(actor, now, key, group, company.id),
  ];
}

/** Caller has already checked access to the role or organization position. */
export async function readMarketBenchmarks(db: D1Database, group: string, roleId: string, orgPositionId: string) {
  const association = roleId ? "l.role_id=?2" : "l.org_position_id=?2";
  const legacy = roleId ? "c.role_id=?2" : "r.org_position_id=?2";
  const { results } = await db.prepare(`SELECT DISTINCT name,reason FROM (
    SELECT s.name,l.reason FROM role_target_companies l
      JOIN shared_target_companies s ON s.account_group_id=l.account_group_id AND s.id=l.company_id
      WHERE l.account_group_id=?1 AND ${association} AND s.status='active' AND NOT ${removed("company", "l")}
    UNION ALL
    SELECT c.name,c.reason FROM tm_companies c JOIN tm_roles r ON r.account_group_id=c.account_group_id AND r.id=c.role_id
      WHERE c.account_group_id=?1 AND ${legacy} AND NOT ${removed("company", "c")}
        AND NOT EXISTS(SELECT 1 FROM role_target_companies l WHERE l.account_group_id=c.account_group_id AND l.id=c.id)
  ) ORDER BY name,reason`).bind(group, roleId || orgPositionId).all<{ name: string; reason: string }>();
  return results;
}

export function syncMarketContact(db: D1Database, group: string, id: string, kind: "company_contact" | "referral", actor: string) {
  const from = kind === "company_contact"
    ? `SELECT k.account_group_id,k.id,l.company_id,l.org_position_id,'company_contact',k.name,k.title,
        json_object('phone',k.phone,'wechat',k.wechat,'email',k.email),k.source_url,?,
        CASE WHEN ${removed("company_contact", "k")} THEN 'archived' ELSE 'active' END,k.updated_at
      FROM tm_company_contacts k JOIN role_target_companies l ON l.account_group_id=k.account_group_id AND l.id=k.company_id`
    : `SELECT k.account_group_id,k.id,'',k.org_position_id,'referral',k.name,'',
        json_object('phone',k.phone,'wechat',k.wechat,'email',k.email),k.affiliation,?,
        CASE WHEN ${removed("referral_contact", "k")} THEN 'archived' ELSE 'active' END,k.updated_at
      FROM tm_referral_contacts k`;
  return db.prepare(`INSERT INTO shared_external_contacts
      (account_group_id,id,company_id,org_position_id,contact_kind,name,title,contact_info,relationship_note,owner_username,status,updated_at)
    ${from} WHERE k.account_group_id=? AND k.id=?
    ON CONFLICT(account_group_id,id) DO UPDATE SET name=excluded.name,title=excluded.title,
      contact_info=excluded.contact_info,relationship_note=excluded.relationship_note,owner_username=excluded.owner_username,
      status=excluded.status,updated_at=excluded.updated_at`)
    .bind(actor, group, id);
}
