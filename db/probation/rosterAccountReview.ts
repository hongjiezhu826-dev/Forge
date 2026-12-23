import type { RosterAccountReview } from "../../lib/probation/rosterTypes";
import type { TenantScope } from "../accountGroupTypes";
import { liveOrgBinding, orgIdentityEvidence } from "../feishuLoginOrg";
import { hrRole } from "./access";
import { selfRosterBindings, selfRosterReferencesSql, sourceRows } from "./rosterReferences";
export { selfRosterBindings, selfRosterReferencesFor, selfRosterReferencesSql } from "./rosterReferences";

type Apps = {webApp:string;hrApp:string;tenant:string};
export type ReviewSource = {
  web_app:string;hr_app:string;tenant_key:string;web_open_id:string;hr_open_id:string;union_id:string;
};
type Operators = {manager:{id:string}};
type Account = {
  user_id:string;enabled:number;appId:string;bindingId:string;username:string;name:string;
  platform:string;memberRole:string|null;usable:number;personId:string|null;directoryUser:string|null;
};

// The second route is the verified directory account reserved before its first web sign-in.
export const rosterAccountSql=`SELECT f.user_id,f.enabled,f.id bindingId,f.app_id appId
 FROM (SELECT ? AS group_id, ? AS tenant, ? AS web_app, ? AS web_open,
              ? AS hr_app, ? AS hr_open, ? AS union_id, ? AS tenant_user) r
 JOIN feishu_bindings f ON f.account_group_id=r.group_id AND f.tenant_key=r.tenant
 WHERE (
   (f.app_id=r.web_app AND f.open_id=r.web_open AND (f.verified_binding_id<>f.id OR f.verified_union_id IN ('',r.union_id)))
   OR (f.app_id=r.hr_app AND f.open_id=r.hr_open AND EXISTS(
     SELECT 1 FROM probation_org_accounts a WHERE ${liveOrgBinding}
       AND a.hr_app=r.hr_app AND a.web_app=r.web_app AND a.web_open_id='' AND a.union_id=r.union_id
       AND (r.tenant_user='' OR a.tenant_user_id IN ('',r.tenant_user)))))`;

export function rosterAccountBindings(group:string,row:ReviewSource,directoryUser:string) {
  return [group,row.tenant_key,row.web_app,row.web_open_id,row.hr_app,row.hr_open_id,row.union_id,directoryUser];
}

export function occupiedRoles(ids:ReadonlySet<string>,operators?:Operators):RosterAccountReview["roles"] {
  return operators && ids.has(operators.manager.id) ? ["manager"] : [];
}

async function canConnectBusinessAccount(db:D1Database,group:string,employeeId:string,row:ReviewSource,web:Account,business:Account,directoryUser:string) {
  const person=business.personId;
  if (!web.usable || !business.usable || business.platform!=="standard" || business.memberRole!=="member" ||
      !person || !/^[a-f0-9]{64}$/u.test(person) || business.user_id!=="po-"+person ||
      business.username!=="po-"+person.slice(0,28)) return false;

  const proof=orgIdentityEvidence({account_group_id:group,person_id:person,hr_app:row.hr_app,web_app:row.web_app,
    tenant_key:row.tenant_key,hr_open_id:row.hr_open_id,union_id:row.union_id,tenant_user_id:directoryUser || business.directoryUser || ""},
    business.user_id,row.web_open_id);
  // Check the state that would remain if the web owner personally released precisely this binding.
  const available=await db.prepare(`SELECT 1 WHERE NOT EXISTS(
    SELECT 1 FROM (${proof.sql}) k WHERE (k.user_id<>? OR k.compatible=0) AND NOT(
      k.kind='oauth' AND k.user_id=? AND k.binding_id=? AND k.app_id=? AND k.open_id=? AND k.compatible=1))
    AND NOT EXISTS(SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=?
      AND ((b.employee_id<>? AND b.user_id IN (?,?)) OR (b.employee_id=? AND b.user_id<>?)))`)
    .bind(...proof.args,business.user_id,web.user_id,web.bindingId,row.web_app,row.web_open_id,
      group,employeeId,web.user_id,business.user_id,employeeId,business.user_id).first();
  return Boolean(available);
}

export async function describeRosterAccounts(db:D1Database,scope:TenantScope,row:ReviewSource,employeeId:string,
  directoryUser:string,operators?:Operators):Promise<RosterAccountReview|undefined> {
  const group=scope.accountGroupId;
  const records=await db.prepare(`SELECT x.*,u.username,coalesce(nullif(u.display_name,''),u.username) name,u.platform_role platform,m.role memberRole,
    (x.enabled=1 AND u.status='active' AND (m.status='active' AND m.role<>'visitor' OR u.platform_role='platform_owner')
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements z WHERE z.user_id=u.id AND z.resolved_at='')) usable,
    a.person_id personId,a.tenant_user_id directoryUser
    FROM (${rosterAccountSql}) x JOIN forge_users u ON u.id=x.user_id
    LEFT JOIN account_group_memberships m ON m.account_group_id=? AND m.user_id=x.user_id
    LEFT JOIN probation_org_accounts a ON a.account_group_id=? AND a.user_id=x.user_id AND a.binding_id=x.bindingId`)
    .bind(...rosterAccountBindings(group,row,directoryUser),group,group).all<Account>();
  const ids=new Set(records.results.map(a=>a.user_id));
  const roles=occupiedRoles(ids,operators);
  if (ids.size<2) return roles.length ? {kind:"role-conflict",roles} : undefined;
  const web=records.results.find(account=>account.appId===row.web_app);
  const business=records.results.find(account=>account.appId===row.hr_app);
  if (!web || !business || ids.size!==2) return {kind:"split-accounts",roles};
  return {kind:"split-accounts",roles,
    webAccount:{name:web.name,username:web.username,isPlatform:web.platform==="platform_owner",isOwn:web.user_id===scope.actorUserId},
    businessAccount:{name:business.name},canUseBusinessAccount:await canConnectBusinessAccount(db,group,employeeId,row,web,business,directoryUser)};
}

export async function accountReviewForCase(db:D1Database,scope:TenantScope,record:Operators & {employeeId:string;employeeUserId:string},
  apps:Apps|null):Promise<RosterAccountReview|undefined> {
  if (!hrRole(scope)) return;
  const [occupied,source]=await Promise.all([
    db.prepare("SELECT ref FROM ("+selfRosterReferencesSql+") WHERE ref=?")
      .bind(...selfRosterBindings(scope.accountGroupId,record.employeeId),record.manager.id).all<{ref:string}>(),
    apps ? db.prepare(sourceRows+` SELECT src.* FROM src CROSS JOIN input JOIN employee_records e ON e.account_group_id=input.g AND e.id=input.e
      WHERE src.web_app=? AND src.hr_app=? AND src.tenant_key=? AND e.employee_no=src.employee_no
      AND (e.name=src.name OR EXISTS(SELECT 1 FROM json_each(src.aliases_json) n WHERE n.value=e.name))`)
      .bind(...selfRosterBindings(scope.accountGroupId,record.employeeId),apps.webApp,apps.hrApp,apps.tenant).first<ReviewSource>() : undefined,
  ]);
  const existingRoles=occupiedRoles(new Set(occupied.results.map(row=>row.ref)),record);
  const review=source ? await describeRosterAccounts(db,scope,source,record.employeeId,"",record) : undefined;
  if (review) return {...review,roles:[...new Set([...existingRoles,...review.roles])]};
  return existingRoles.length ? {kind:"role-conflict",roles:existingRoles} : undefined;
}
