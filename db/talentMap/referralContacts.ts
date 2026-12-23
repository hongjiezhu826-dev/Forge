import { revalidateTenantScope } from "../../app/auth/accountGroupContext";
import { managesTalentDevelopment } from "../talentDevelopmentAccess";
import { expectedHttpError } from "../../lib/server/httpErrors";
import type { TenantScope } from "../accountGroupTypes";
import { currentMapRoles, directoryFrom, rolePermission, type Predicate } from "./access";
import { command, text, version, type Data } from "./commands";
import { changeContactVisibility, removed } from "./sourcingRecordEvents";
import { syncMarketContact } from "./sharedMarketPool";

export type ReferralContact = {
  id: string;
  name: string;
  affiliation: string;
  phone: string;
  wechat: string;
  email: string;
  version: number;
};

function positionAccess(scope: TenantScope, positionId: string, manage: boolean): Predicate {
  const bindings = [scope.accountGroupId, positionId];
  if (managesTalentDevelopment(scope.effectiveRole)) {
    return { sql: `(EXISTS (SELECT 1 ${directoryFrom} WHERE p.account_group_id=? AND p.id=? AND p.kind='position' AND p.status='active')
      OR EXISTS(SELECT 1 FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.org_position_id=?))`, bindings:[...bindings,...bindings] };
  }
  const grant = rolePermission(scope, manage ? "externalManage" : "external");
  return {
    sql: `EXISTS (SELECT 1 FROM ${currentMapRoles} r WHERE r.account_group_id=? AND r.org_position_id=? AND (${grant.sql}))`,
    bindings: [...bindings, ...grant.bindings],
  };
}
async function requirePosition(db: D1Database, scope: TenantScope, positionId: string, manage = false) {
  await revalidateTenantScope(db, scope);
  const access = positionAccess(scope, positionId, manage);
  if (!await db.prepare(`SELECT 1 WHERE ${access.sql}`).bind(...access.bindings).first())
    throw expectedHttpError("resource_not_found");
  return access;
}
export async function listReferralContacts(db: D1Database, scope: TenantScope, positionId: string, showRemoved=false) {
  const access = await requirePosition(db, scope, positionId, showRemoved);
  const rows = await db.prepare(`SELECT k.id,coalesce(s.name,k.name) AS name,coalesce(s.relationship_note,k.affiliation) AS affiliation,
      coalesce(json_extract(s.contact_info,'$.phone'),k.phone) AS phone,coalesce(json_extract(s.contact_info,'$.wechat'),k.wechat) AS wechat,
      coalesce(json_extract(s.contact_info,'$.email'),k.email) AS email,k.version
    FROM tm_referral_contacts k LEFT JOIN shared_external_contacts s
      ON s.account_group_id=k.account_group_id AND s.id=k.id AND s.contact_kind='referral'
    WHERE k.account_group_id=? AND k.org_position_id=? AND ${removed("referral_contact","k")}=? AND ${access.sql} ORDER BY name COLLATE NOCASE,k.id`)
    .bind(scope.accountGroupId, positionId, showRemoved?1:0, ...access.bindings).all<ReferralContact>();
  return rows.results;
}
export async function saveReferralContact(db: D1Database, scope: TenantScope, input: Data) {
  const positionId = text(input.positionId);
  const access = await requirePosition(db, scope, positionId, true);
  return command(db, scope, "referral.contact", input, access, async () => {
    const priorId = text(input.id, 160, false);
    const now = new Date().toISOString();
    const sync = (id: string) => syncMarketContact(db, scope.accountGroupId, id, "referral", scope.actorUsername);
    if (input.action==="remove" || input.action==="restore") {
      const change = changeContactVisibility(db,scope,"referral_contact",positionId,input,now);
      change.statements.push(sync(change.entity.id));
      return change;
    }
    const id = priorId || crypto.randomUUID();
    const previous = priorId ? version(input.version) : 0;
    const fields = [text(input.name), text(input.affiliation, 250, false), text(input.phone, 100, false),
      text(input.wechat, 160, false), text(input.email, 254, false), now];
    const statement = priorId
      ? db.prepare(`UPDATE tm_referral_contacts SET name=?,affiliation=?,phone=?,wechat=?,email=?,updated_at=?,version=version+1
          WHERE account_group_id=? AND org_position_id=? AND id=? AND version=? AND NOT ${removed("referral_contact","tm_referral_contacts")}`)
          .bind(...fields, scope.accountGroupId, positionId, id, previous)
      : db.prepare(`INSERT INTO tm_referral_contacts(name,affiliation,phone,wechat,email,updated_at,account_group_id,org_position_id,id)
          VALUES(?,?,?,?,?,?,?,?,?)`).bind(...fields, scope.accountGroupId, positionId, id);
    return { entity: { id, version: previous + 1 }, statements: [statement, sync(id)], required: [0] };
  });
}
