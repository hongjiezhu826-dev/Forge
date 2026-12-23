import type { TenantScope } from "../accountGroupTypes";
import { expectedHttpError } from "../../lib/server/httpErrors";
import { tenantMutationGuard } from "../tenantScope";
import { mapRoleGuard, requireMapRole } from "./access";
import { publicSourceUrl } from "../../lib/talent/sourcingResearch";
import { command, date, text, version, type Data } from "./commands";
import { changeContactVisibility, removed } from "./sourcingRecordEvents";
import { linkMarketCompany, syncMarketContact } from "./sharedMarketPool";

export type CompanyContact = {
  id: string; name: string; title: string; phone: string; wechat: string; email: string; sourceUrl?: string; checkedOn?: string; version: number;
};

function fields(input: Data) {
  const raw=text(input.contactSourceUrl,2048,false), source=publicSourceUrl(raw);
  if(raw && !source) throw expectedHttpError("invalid_request");
  const checkedOn=source ? date(input.contactSourceDate,false) : "";
  return [text(input.contactName, 160, false), text(input.contactTitle, 160, false),
    text(input.contactPhone, 100, false), text(input.contactWechat, 160, false), text(input.contactEmail, 254, false), source, checkedOn];
}

export function insertCompanyContact(db: D1Database, group: string, companyId: string, input: Data, now: string) {
  const values = fields(input);
  if (values.every(value => !value)) return null;
  if (!values[0] && !values.slice(2,5).some(Boolean)) throw expectedHttpError("invalid_request");
  const id = crypto.randomUUID();
  const statement = db.prepare(`INSERT INTO tm_company_contacts
    (account_group_id,id,company_id,name,title,phone,wechat,email,source_url,source_checked_on,version,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)`)
    .bind(group, id, companyId, ...values, now);
  return { id, statement };
}

async function companyAccess(db: D1Database, scope: TenantScope, roleId: string, companyId: string, write: boolean) {
  const permission = write ? "externalManage" : "external";
  await requireMapRole(db, scope, roleId, permission);
  const role = mapRoleGuard(scope, roleId, permission);
  const tenant = tenantMutationGuard(scope);
  const access = { sql: `(${tenant.sql}) AND (${role.sql}) AND EXISTS(SELECT 1 FROM tm_companies c WHERE c.account_group_id=? AND c.role_id=? AND c.id=? AND NOT ${removed("company","c")})`,
    bindings: [...tenant.bindings, ...role.bindings, scope.accountGroupId, roleId, companyId] };
  if (!await db.prepare("SELECT 1 WHERE " + access.sql).bind(...access.bindings).first()) throw expectedHttpError("resource_not_found");
  return access;
}

export async function companyContacts(db: D1Database, scope: TenantScope, roleId: string, companyId: string) {
  const access = await companyAccess(db, scope, roleId, companyId, false);
  const manage = mapRoleGuard(scope, roleId, "externalManage");
  const [records, rights, archived] = await db.batch([
    db.prepare(`SELECT k.id,coalesce(s.name,k.name) AS name,coalesce(s.title,k.title) AS title,
        coalesce(json_extract(s.contact_info,'$.phone'),k.phone) AS phone,
        coalesce(json_extract(s.contact_info,'$.wechat'),k.wechat) AS wechat,
        coalesce(json_extract(s.contact_info,'$.email'),k.email) AS email,k.source_url AS sourceUrl,k.source_checked_on AS checkedOn,k.version
      FROM tm_company_contacts k LEFT JOIN shared_external_contacts s
        ON s.account_group_id=k.account_group_id AND s.id=k.id AND s.contact_kind='company_contact' AND s.status='active'
      WHERE k.account_group_id=? AND k.company_id=? AND NOT ${removed("company_contact","k")} AND ${access.sql} ORDER BY name COLLATE NOCASE,k.id`)
      .bind(scope.accountGroupId, companyId, ...access.bindings),
    db.prepare(`SELECT 1 AS allowed WHERE (${access.sql}) AND (${manage.sql})`).bind(...access.bindings, ...manage.bindings),
    db.prepare(`SELECT id,name,title,version FROM tm_company_contacts k WHERE account_group_id=? AND company_id=?
      AND ${removed("company_contact","k")} AND (${access.sql}) AND (${manage.sql}) ORDER BY name COLLATE NOCASE,id`)
      .bind(scope.accountGroupId, companyId, ...access.bindings, ...manage.bindings),
  ]);
  return { contacts: records.results as CompanyContact[],
    ...(archived.results.length && rights.results.length
      ? {removedContacts: archived.results as Pick<CompanyContact,"id"|"name"|"title"|"version">[]} : {}),
    canEdit: rights.results.length > 0 };
}

export async function saveCompanyContact(db: D1Database, scope: TenantScope, input: Data) {
  const companyId = text(input.companyId);
  const access = await companyAccess(db, scope, text(input.roleId), companyId, true);
  return command(db, scope, "company.contact", input, access, async () => {
    const id = text(input.id, 160, false);
    const now = new Date().toISOString();
    const group = scope.accountGroupId;
    const company = await db.prepare("SELECT id,name FROM tm_companies WHERE account_group_id=? AND id=?")
      .bind(group, companyId).first<{ id: string; name: string }>();
    if (!company) throw expectedHttpError("resource_not_found");
    const link = linkMarketCompany(db, group, company, scope.actorUsername, now);
    const sync = (contactId: string) => syncMarketContact(db, group, contactId, "company_contact", scope.actorUsername);
    if (input.action==="remove" || input.action==="restore") {
      const change = changeContactVisibility(db,scope,"company_contact",companyId,input,now);
      change.statements.push(...link, sync(change.entity.id));
      return change;
    }
    if (!id) {
      const insert = insertCompanyContact(db, scope.accountGroupId, companyId, input, now);
      if (!insert) throw expectedHttpError("invalid_request");
      return { entity: {id: insert.id, version: 1}, statements: [insert.statement, ...link, sync(insert.id)], required: [0] };
    }
    const values = fields(input);
    if (!values[0] && !values.slice(2,5).some(Boolean)) throw expectedHttpError("invalid_request");
    const previous = version(input.version);
    const statement = db.prepare(`UPDATE tm_company_contacts SET name=?, title=?, phone=?, wechat=?, email=?, source_url=?, source_checked_on=?, version=version+1, updated_at=?
      WHERE account_group_id=? AND company_id=? AND id=? AND version=? AND NOT ${removed("company_contact","tm_company_contacts")}`)
      .bind(...values, now, scope.accountGroupId, companyId, id, previous);
    return { entity: {id, version: previous + 1}, statements: [statement, ...link, sync(id)], required: [0] };
  });
}
