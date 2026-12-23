import { safeBusinessReturnPath } from "../app/login/returnTo";
import { feishuPersonIdPatterns, type FeishuConfig, type FeishuIdentity } from "../lib/server/feishuClient";
import { prepareCredential } from "./accountLifecycle";
import { directoryGeneration } from "./core/feishuDirectorySql";
import { toPinyin } from "../lib/server/pinyin";
import { feishuLoginBinding, type FeishuLoginBinding } from "./feishuAccess";
import { verifiedFeishuIdentityWrite } from "./feishuIdentityKeys";
import { claimOrgWebLoginResult, hasOrgReservations, orgSelfProvisionCheck, resolveFeishuCandidates, type OrgWebLoginResult } from "./feishuLoginOrg";
import { assessmentApps, assessmentPeople, sameDirectoryRecipient } from "./talentMap/assessmentDirectory";

export type FeishuLoginResolution = OrgWebLoginResult;
async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");}
function usableIdentity(config:FeishuConfig,identity:FeishuIdentity){
 return identity.tenantKey===config.tenantKey && feishuPersonIdPatterns.open_id.test(identity.openId) &&
   (!identity.unionId || feishuPersonIdPatterns.union_id.test(identity.unionId)) &&
   (!identity.userId || feishuPersonIdPatterns.user_id.test(identity.userId));
}
/** One-time browser-bound state, mirroring the OAuth binding flow without a known user. */
export async function startFeishuLogin(db:D1Database,clock=new Date(),returnTo="/"){
 const state=crypto.randomUUID(),nonce=crypto.randomUUID()+crypto.randomUUID();
 const target=safeBusinessReturnPath(returnTo);
 // The database hash covers the nonce and destination. Leave room for the cookie attributes.
 const cookie=target!=="/" && target.length<=2400 ? nonce+"."+btoa(target) : nonce;
 const now=clock.toISOString();
 await db.batch([
  db.prepare("DELETE FROM feishu_login_states WHERE expires_at<?").bind(now),
  db.prepare("INSERT INTO feishu_login_states(id,cookie_hash,consumed,expires_at) VALUES (?,?,0,?)").bind(await hash(state),await hash(cookie),new Date(clock.getTime()+600000).toISOString()),
 ]);
 return {state,cookie};
}
export async function consumeFeishuLoginState(db:D1Database,state:string,cookie:string,clock=new Date()){
 if(!state||!cookie)return false;
 const row=await db.prepare("UPDATE feishu_login_states SET consumed=1 WHERE id=? AND cookie_hash=? AND consumed=0 AND expires_at>? RETURNING id").bind(await hash(state),await hash(cookie),clock.toISOString()).first();
 return !!row;
}
/** Read a destination only after consuming its browser-bound state. Legacy cookies open the homepage. */
export async function consumeFeishuLoginReturnPath(db:D1Database,state:string,cookie:string){
 if(!await consumeFeishuLoginState(db,state,cookie))return null;
 const suffix=cookie.split(".")[1];
 if(!suffix)return "/";
 try{return safeBusinessReturnPath(atob(suffix));}catch{return "/";}
}
/** Resolve Feishu QR login with an explicit diagnostic reason instead of swallowing conflicts as unbound. */
export async function resolveFeishuLoginAccount(
  db: D1Database,
  config: FeishuConfig,
  identity: FeishuIdentity,
): Promise<FeishuLoginResolution> {
  if (!usableIdentity(config, identity)) return { status: "conflict" };
  const hasReservations = await hasOrgReservations(db);
  if (hasReservations) {
    const nominee = await claimOrgWebLoginResult(db, config, identity);
    if (nominee.status !== "unmatched") return nominee;
  }
  const available = feishuLoginBinding(db, config, identity.openId, identity);
  const { results } = await available.all<FeishuLoginBinding>();
  const active = results.filter(row => row.eligible);
  if (active.some(row => !row.compatible)) return { status: "conflict" };
  const resolution = resolveFeishuCandidates(active);
  if (resolution.status === "unmatched" && results.length) return { status: "account_blocked" };
  // Only an exact OAuth open ID is eligible for claim enrichment.
  if (resolution.status !== "matched" || active[0].open_id !== identity.openId) return resolution;
  const [row] = active;
  const [write] = verifiedFeishuIdentityWrite(db, config, row.id, row.binding_id, identity, "login", hasReservations);
  if (!write) return resolution;
  const [, verified] = await db.batch<FeishuLoginBinding>([write, available]);
  const current = verified.results.filter(candidate => candidate.eligible);
  return current.some(candidate => candidate.compatible === 0) ||
    !current.some(candidate => candidate.id === row.id && candidate.binding_id === row.binding_id)
    ? { status: "conflict" }
    : resolveFeishuCandidates(current);
}

/** The directory may already have reserved this person's account while HR assigned a case. */
export async function findFeishuLoginAccount(db: D1Database, config: FeishuConfig, identity: FeishuIdentity) {
  const result = await resolveFeishuLoginAccount(db, config, identity);
  return result.status === "matched" ? result.username : null;
}
/**
 * Provisioned accounts never carry a shared, guessable password. Colleagues onboarded through
 * Feishu sign in by scan only, so the stored credential is an unguessable throwaway: this closes
 * the "guess a pinyin username, then try a well-known default" hole in the login flow.
 */
function provisionalSecret(){
 return Array.from(crypto.getRandomValues(new Uint8Array(32)),(byte)=>byte.toString(16).padStart(2,"0")).join("");
}

// Claim before inserting the binding, while the contact must still be unbound.
// A later disconnect cannot free the same invitation for a second signup.
function directoryInviteClaim(db:D1Database,config:FeishuConfig,identity:FeishuIdentity,userId:string,bindingId:string,now:string){
 if(!identity.unionId)return null;
 const apps=assessmentApps(config.groupId);
 if(!apps[1]||apps[2]!==config.appId||apps[3]!==config.tenantKey)return null;
 const user=identity.userId??"";
 return db.prepare(`UPDATE assessment_directory_invitations AS i SET user_id=?,binding_id=?,updated_at=?
   WHERE i.account_group_id=? AND i.status='pending' AND i.user_id IS NULL AND i.binding_id IS NULL
   AND json_extract(i.identity_json,'$.unionId')=?
   AND EXISTS(SELECT 1 FROM (${assessmentPeople}) p WHERE ${sameDirectoryRecipient}
     AND p.channel='directory' AND p.subject IS NULL
     AND (?='' OR (json_extract(p.identity_json,'$.tenantUserId') IN ('',?)
       AND NOT EXISTS(SELECT 1 FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration}
         WHERE p.account_group_id=i.account_group_id AND p.id<>i.person_id AND p.tenant_user_id=?)
       AND NOT EXISTS(SELECT 1 FROM feishu_bindings f WHERE (f.account_group_id=i.account_group_id OR f.app_id IN (?,?))
         AND f.tenant_key=? AND f.verified_user_id=?))))`)
   .bind(userId,bindingId,now,config.groupId,identity.unionId,...apps,user,user,user,apps[1],config.appId,config.tenantKey,user);
}
/**
 * Company-scoped self-service onboarding: a tenant-verified Feishu identity without a binding
 * gets an active collaborator account. Existing usernames require an authenticated binding;
 * a matching display name never proves ownership of an existing account.
 */
export async function provisionFeishuAccount(db:D1Database,config:FeishuConfig,identity:FeishuIdentity,clock=new Date()){
 if(!usableIdentity(config,identity))return null;
 const name=identity.name.trim().slice(0,30)||"飞书用户";
 const pinyin=toPinyin(name);
 let username=(pinyin??"").toLowerCase().replace(/[^a-z0-9_.-]/g,"").slice(0,32);
 if(!/^[a-z0-9_.-]{3,32}$/.test(username))username="user"+identity.openId.replace(/[^a-zA-Z0-9]/g,"").slice(-8).toLowerCase();
 const now=clock.toISOString();
 const userId=crypto.randomUUID(),bindingId=crypto.randomUUID();
 const invitation=directoryInviteClaim(db,config,identity,userId,bindingId,now);
 if(await db.prepare("SELECT 1 FROM feishu_bindings WHERE app_id=? AND open_id=?").bind(config.appId,identity.openId).first())return null;
 const credential=await prepareCredential(provisionalSecret());
 const orgGuard=await hasOrgReservations(db)?[orgSelfProvisionCheck(db,config,identity)]:[];
 try{
  await db.batch([
   ...orgGuard,
   // The INSERT reads changes() from the immediately preceding invitation claim.
   // Resolve a concurrent username collision here, after both callbacks may have started.
   ...(invitation?[invitation]:[]),
   db.prepare(`INSERT INTO forge_users(id,username,role,display_name,avatar_key,password_iterations,password_salt,password_hash,token_version,status,created_at,updated_at)
    SELECT ?,iif(taken,?,?),?,?,?,?,?,?,1,'active',?,?
    FROM (SELECT EXISTS(SELECT 1 FROM forge_users WHERE lower(username)=lower(?)) taken)
    WHERE (NOT taken OR (?=1 AND changes()=1)) AND EXISTS(SELECT 1 FROM account_groups WHERE id=? AND status='active')`)
    .bind(userId,"user"+userId.replaceAll("-","").slice(0,24),username,"member",name,"",credential.iterations,
      credential.salt,credential.hash,now,now,username,Number(!!invitation),config.groupId),
   db.prepare(`INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
    SELECT ?,?,?,?,'active','feishu-provision',?,? WHERE EXISTS(SELECT 1 FROM forge_users WHERE id=? AND status='active')`).bind(crypto.randomUUID(),config.groupId,userId,"member",now,now,userId),
   db.prepare(`INSERT INTO feishu_bindings(account_group_id,user_id,id,app_id,tenant_key,open_id,display_name,enabled,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM forge_users WHERE id=? AND status='active')`).bind(config.groupId,userId,bindingId,config.appId,identity.tenantKey,identity.openId,name,now,now,userId),
   ...verifiedFeishuIdentityWrite(db,config,userId,bindingId,identity),
  ]);
 }catch(error){
  // Transaction checks abort with malformed JSON. A concurrent reservation or
  // login can also claim the binding or username before this batch commits.
  if(error instanceof Error && /malformed JSON|FEISHU_ORG_ALREADY_BOUND|UNIQUE constraint failed: (?:forge_users\.username|index 'forge_users_username_ci_unique'|feishu_bindings\.app_id)/i.test(error.message))return null;
  throw error;
 }
 const created=await db.prepare("SELECT username FROM forge_users WHERE id=? AND status='active'").bind(userId).first<{username:string}>();
 return created?.username??null;
}
