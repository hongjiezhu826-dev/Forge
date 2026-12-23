import type { FeishuConfig, FeishuStableIdentity } from "../lib/server/feishuClient";
import { activeUserRole, ROLE_DISPLAY_LABELS, type UserRole } from "../app/auth/roles";
import { matchingFeishuLoginClaims } from "./feishuIdentityKeys";
import { liveOrgBinding } from "./probation/rosterReferences";

export type FeishuAccountChoice = {
 userId: string; username: string; displayName: string; role: string; roleLabel: string; platformRole: string;
};
export type FeishuLoginActor = {
 id: string; username: string; display_name: string; platform_role: string;
 open_id: string; binding_id: string; role: UserRole | null;
};
const actorColumns = "u.id,u.username,u.display_name,u.platform_role,b.open_id,b.id AS binding_id,m.role";
const loginActorJoins = `JOIN forge_users u ON u.id=b.user_id JOIN account_groups g ON g.id=b.account_group_id
 LEFT JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=u.id AND m.status='active'`;
const feishuLoginEligibility = `b.enabled=1 AND u.status='active' AND g.status='active'
 AND (u.platform_role='platform_owner' OR m.user_id IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
 AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=b.account_group_id)`;

export function feishuAccountChoices(rows: readonly FeishuLoginActor[]): FeishuAccountChoice[] {
 const rank = (row: FeishuLoginActor) => row.platform_role === "platform_owner" ? 0 : row.role === "owner" ? 1 : 2;
 return [...rows].sort((a, b) => rank(a) - rank(b) || a.username.localeCompare(b.username)).map(row => {
  const platformOwner = row.platform_role === "platform_owner";
  const role = platformOwner ? "owner" : activeUserRole(row.role ?? "member");
  return { userId: row.id, username: row.username, displayName: row.display_name || row.username,
   role, roleLabel: platformOwner ? "平台所有者" : ROLE_DISPLAY_LABELS[role], platformRole: row.platform_role };
 });
}

function feishuStableBindingMatch(identity?: FeishuStableIdentity) {
 const union = identity?.unionId ?? "", user = identity?.userId ?? "";
 if (!union && !user) return { sql: "0", args: [] };
 return { sql: `b.verified_binding_id=b.id AND
  ((?<>'' AND b.verified_union_id=?) OR (?<>'' AND b.verified_user_id=?))`, args: [union, union, user, user] };
}

type FeishuActor = Omit<FeishuLoginActor, "display_name" | "role"> & { role: string };
function actorQuery(db:D1Database,group:string,config:FeishuConfig|null|undefined,includeVisitors:boolean){
 return db.prepare(`SELECT u.id,u.username,u.platform_role,b.open_id,b.id AS binding_id,m.role
 FROM feishu_bindings b ${loginActorJoins}
 WHERE b.account_group_id=? AND ${feishuLoginEligibility}
 ${includeVisitors ? "" : "AND (u.platform_role='platform_owner' OR m.role<>'visitor')"}
 AND (?='' OR (b.app_id=? AND b.tenant_key=?))`)
 .bind(group,config?.appId??'',config?.appId??'',config?.tenantKey??'');
}
export async function feishuActors(db:D1Database,group:string,config?:FeishuConfig|null){
 return (await actorQuery(db,group,config,false).all<FeishuActor>()).results;
}
/** Sign-in must resolve a bound read-only visitor; messaging, projects and notifications keep excluding visitors. */
export async function feishuLoginActors(db:D1Database,group:string,config?:FeishuConfig|null){
 return (await actorQuery(db,group,config,true).all<FeishuActor>()).results;
}
export type FeishuLoginBinding = FeishuLoginActor & { eligible: number; compatible: number };
export function feishuLoginBinding(db:D1Database,config:FeishuConfig,openId:string,identity?:FeishuStableIdentity){
 const claims = matchingFeishuLoginClaims(identity, "b.");
 const stable = feishuStableBindingMatch(identity);
 return db.prepare(`SELECT ${actorColumns}, (${feishuLoginEligibility}) AS eligible, ${claims.sql} AS compatible
 FROM feishu_bindings b ${loginActorJoins}
 WHERE b.account_group_id=? AND b.app_id=? AND b.tenant_key=? AND u.status<>'deleted'
 AND (b.open_id=? OR (${stable.sql}))`)
 .bind(...claims.args,config.groupId,config.appId,config.tenantKey,openId,...stable.args);
}
export function feishuOrgLoginActors(
 db: D1Database, config: FeishuConfig, reservations: readonly { user_id: string; binding_id: string }[],
) {
 // A detached reservation cannot authenticate, and probation-only visitor identities stay excluded.
 return db.prepare(`SELECT ${actorColumns} FROM feishu_bindings b ${loginActorJoins}
 WHERE b.account_group_id=? AND b.tenant_key=? AND ${feishuLoginEligibility}
 AND (u.platform_role='platform_owner' OR m.role<>'visitor')
 AND EXISTS(SELECT 1 FROM json_each(?) proof WHERE json_extract(proof.value,'$.user_id')=b.user_id
   AND json_extract(proof.value,'$.binding_id')=b.id)
 AND EXISTS(SELECT 1 FROM probation_org_accounts a JOIN feishu_bindings f ON f.id=b.id AND ${liveOrgBinding}
   WHERE a.account_group_id=b.account_group_id AND a.user_id=b.user_id AND a.web_app=?)`)
 .bind(config.groupId,config.tenantKey,JSON.stringify(reservations.map(({user_id,binding_id}) => ({user_id,binding_id}))),config.appId);
}

export async function feishuProjectMembers(db:D1Database,group:string,project:string,config?:FeishuConfig|null){
 const actors=await feishuActors(db,group,config);
 const p=await db.prepare("SELECT username FROM project_hubs WHERE account_group_id=? AND id=? AND deleted_at='' AND lifecycle='active'").bind(group,project).first<{username:string}>();
 if(!p)return [];
 const members=(await db.prepare("SELECT username FROM project_members WHERE account_group_id=? AND project_id=? AND status='active'").bind(group,project).all<{username:string}>()).results;
 const names=new Set(members.map(m=>m.username.toLowerCase()));names.add(p.username.toLowerCase());
 return actors.filter(a=>a.platform_role==='platform_owner'||a.role==='owner'||names.has(a.username.toLowerCase()));
}
