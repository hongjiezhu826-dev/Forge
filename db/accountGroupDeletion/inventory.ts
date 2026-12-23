import { accountGroupError } from "../../app/auth/accountGroupContext";
import { storedObjectBelongsToGroup } from "../fileCompensations";
import { EXAMPLE_GROUP_ID, TENANT_TABLES } from "../tenantTables";
import type { DeletionAccount, DeletionInventory, DeletionObject } from "./types";
import { DELETION_JSON_COLUMNS } from "./jsonColumns";
import { assertDeletionReadBudget, createDeletionReadBudget, readDeletionStorage, type DeletionReadBudget } from "./storageBudget";

export const DELETION_SCOPED_TABLES = [...TENANT_TABLES, "account_group_memberships", "account_group_audit_events"] as const;
export const LEGACY_ROOTS = ["files/", "project-deliverables/", "messages/", "knowledge-intake/", "compensation-intelligence/", "recruitment-os/", "recruitment-mail/", "qualification/"];
const KEY_FIELDS = new Set(["objectKey", "object_key", "sourceObjectKey", "source_object_key", "avatarKey", "avatar_key"]);
const CORE_TRIGGERS = ["deletion_fence_account_groups", "deletion_fence_identity", "deletion_revision_identity",
  "deletion_revision_file_io_insert", "deletion_revision_file_io_update", "deletion_fence_file_io_insert",
  "deletion_fence_membership_identity_insert", "deletion_fence_membership_identity_update",
  "deletion_storage_attempt_identity_immutable", "deletion_storage_attempt_unresolved_delete",
  "deletion_object_reference_lock_immutable", "deletion_reference_forge_users_insert", "deletion_reference_forge_users_update",
  "account_group_deletion_job_identity_immutable", "account_group_deletion_accounts_protect_platform_insert", "account_group_deletion_accounts_protect_platform_update"];
const CONTROL_TABLES = new Set(["account_group_deletion_jobs", "account_group_deletion_previews", "account_group_data_revisions", "account_group_file_io",
  "account_group_deletion_runtime", "account_group_deletion_storage_attempts"]);
/** A single live schema entry, shared by complete preview and bounded execution scans. */
export async function assertDeletionTableClassified(db:D1Database,name:string){
  const classified=new Set<string>(DELETION_SCOPED_TABLES);
  const quoted=`"${name.replaceAll('"','""')}"`;
  const columns=(await db.prepare(`PRAGMA table_info(${quoted})`).all<{name:string}>()).results;
  if(columns.some(c=>c.name==='account_group_id')&&!classified.has(name)
    ||columns.some(c=>c.name==='target_group_id')&&!CONTROL_TABLES.has(name))throw deletionConflict('ENTERPRISE_DELETION_UNKNOWN_TABLE');
  const fks=(await db.prepare(`PRAGMA foreign_key_list(${quoted})`).all<{table:string}>()).results;
  if(!classified.has(name)&&fks.some(f=>classified.has(f.table)||f.table==='account_groups'||f.table==='forge_users'))throw deletionConflict('ENTERPRISE_DELETION_UNKNOWN_DEPENDENCY');
}
export function deletionConflict(code = "ENTERPRISE_DELETION_SCOPE_CHANGED") {
  return accountGroupError(code, 409, "删除范围或状态已变化，请重新预览；如仍受阻，请核查企业数据与附件归属。");
}
export async function deletionHash(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map(v => v.toString(16).padStart(2,"0")).join("");
}
/** Idle multipart sessions are inventory, not active I/O. Only exact, observed
 * create/part settlements qualify; unknown identities and expired uncertainty never do. */
export const DELETION_UNSETTLED_IO_SQL=`SELECT 1 FROM account_group_file_io io WHERE io.target_group_id=? AND (
  io.state IN('active','uncertain') OR (io.state='settled' AND (io.upload_id<>'' OR io.operation LIKE 'multipart_%') AND (
    io.upload_id='' OR io.operation NOT IN('multipart_create','multipart_part') OR NOT EXISTS(
      SELECT 1 FROM account_group_file_io creator WHERE creator.target_group_id=io.target_group_id
      AND creator.actor_user_id=io.actor_user_id AND creator.object_key=io.object_key AND creator.upload_id=io.upload_id
      AND creator.operation='multipart_create' AND creator.state='settled'))))`;
export async function assertDeletionFileOperationsSettled(db:D1Database,groupId:string){
  if(await db.prepare(DELETION_UNSETTLED_IO_SQL).bind(groupId).first())throw deletionConflict('ENTERPRISE_DELETION_IO_PENDING');
}
export async function deletionRevision(db: D1Database, groupId: string) {
  return (await db.prepare("SELECT revision FROM account_group_data_revisions WHERE target_group_id=?").bind(groupId).first<{revision:number}>())?.revision ?? 0;
}
export async function assertDeletionIoDrained(db: D1Database, groupId: string) {
  // Expiry is not settlement. Uncertain leases continue to block after their deadline.
  if (await db.prepare("SELECT 1 FROM account_group_file_io WHERE target_group_id=? AND (state IN('active','uncertain') OR (upload_id<>'' AND state<>'cleaned')) LIMIT 1").bind(groupId).first()) {
    throw deletionConflict("ENTERPRISE_DELETION_IO_PENDING");
  }
}
function references(value: unknown, found: Set<string>, depth = 0, protectedSnapshot = false): void {
  if (depth > 40) throw deletionConflict("ENTERPRISE_DELETION_REFERENCE_DEPTH");
  if (Array.isArray(value)) {
    for (const item of value) references(item, found, depth + 1, protectedSnapshot);
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (KEY_FIELDS.has(key) && typeof item === "string" && item) {
        // Entity revisions deliberately redact storage keys using this exact sentinel.
        if (!(protectedSnapshot && item === "[protected]")) found.add(item);
      } else references(item, found, depth + 1, protectedSnapshot);
    }
  }
}
export function rowReferences(table:string,row:Record<string,unknown>,found:Set<string>) {
  references(row,found);
  const columns=DELETION_JSON_COLUMNS[table];
  if(!columns) throw deletionConflict("ENTERPRISE_DELETION_JSON_SCHEMA_UNKNOWN");
  for(const column of columns) {
    const value=row[column];
    // Several established optional JSON columns use an empty string before a result exists.
    if(value===null || value===undefined || value==="") continue;
    let parsed:unknown;
    try { parsed=JSON.parse(String(value)); } catch { throw deletionConflict("ENTERPRISE_DELETION_INVALID_SNAPSHOT"); }
    references(parsed,found,0,table === "forge_entity_revisions" && column === "snapshot");
  }
}
const quote = (name: string) => `"${name.replaceAll('"','""')}"`;
export const DELETION_SCHEMA_SQL = "SELECT json_group_array(json_array(name,type,sql)) AS snapshot FROM (SELECT name,type,sql FROM sqlite_master ORDER BY name,type)";
// Include other enterprises and unassigned/platform avatars, not only the target's revision.
export const DELETION_REFERENCE_SQL = `SELECT json_array(
  (SELECT json_group_array(json_array(target_group_id,revision)) FROM (SELECT target_group_id,revision FROM account_group_data_revisions ORDER BY target_group_id)),
  (SELECT json_group_array(json_array(id,platform_role,avatar_key)) FROM (SELECT id,platform_role,avatar_key FROM forge_users ORDER BY id))
) AS snapshot`;

export async function assertDeletionSchemaFenced(db:D1Database) {
  const schemaNames=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>()).results.map(row=>row.name));
  const triggerNames=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all<{name:string}>()).results.map(row=>row.name));
  if(CORE_TRIGGERS.some(name=>!triggerNames.has(name))) throw deletionConflict("ENTERPRISE_DELETION_SCHEMA_UNFENCED");
  for(const name of DELETION_SCOPED_TABLES) {
    if(!Object.hasOwn(DELETION_JSON_COLUMNS,name)) throw deletionConflict("ENTERPRISE_DELETION_JSON_SCHEMA_UNKNOWN");
    if(!schemaNames.has(name) || !triggerNames.has(`deletion_fence_${name}_insert`) || !triggerNames.has(`deletion_fence_${name}_update`)
      || !triggerNames.has(`deletion_reference_${name}_insert`) || !triggerNames.has(`deletion_reference_${name}_update`)
      || ["insert","update","delete"].some(action=>!triggerNames.has(`deletion_revision_${name}_${action}`))) throw deletionConflict("ENTERPRISE_DELETION_SCHEMA_UNFENCED");
  }
}

/** Live schema is inspected first. Only explicitly classified names ever reach row queries. */
export async function collectDeletionInventory(db: D1Database, bucket: R2Bucket, groupId: string, budget:DeletionReadBudget=createDeletionReadBudget()): Promise<DeletionInventory> {
  assertDeletionReadBudget(budget);
  const revision = await deletionRevision(db,groupId);
  const referenceSnapshot=(await db.prepare(DELETION_REFERENCE_SQL).first<{snapshot:string}>())!.snapshot;
  await assertDeletionFileOperationsSettled(db,groupId);
  const schemaSnapshot = (await db.prepare(DELETION_SCHEMA_SQL).first<{snapshot:string}>())!.snapshot;
  const schema = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name").all<{name:string}>()).results;
  const classified = new Set<string>(DELETION_SCOPED_TABLES);
  for (const {name} of schema) {
    assertDeletionReadBudget(budget);
    const columns = (await db.prepare(`PRAGMA table_info(${quote(name)})`).all<{name:string}>()).results;
    if (columns.some(c=>c.name === "account_group_id") && !classified.has(name)) throw deletionConflict("ENTERPRISE_DELETION_UNKNOWN_TABLE");
    if (columns.some(c=>c.name === "target_group_id") && !CONTROL_TABLES.has(name)) throw deletionConflict("ENTERPRISE_DELETION_UNKNOWN_TABLE");
    const fks = (await db.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all<{table:string}>()).results;
    if (!classified.has(name) && fks.some(f=>classified.has(f.table) || f.table === "account_groups" || f.table === "forge_users")) throw deletionConflict("ENTERPRISE_DELETION_UNKNOWN_DEPENDENCY");
  }
  await assertDeletionSchemaFenced(db);
  const users = (await db.prepare(`SELECT DISTINCT u.id,u.username,u.avatar_key,u.token_version,u.platform_role FROM forge_users u
    JOIN account_group_memberships m ON m.user_id=u.id WHERE m.account_group_id=? ORDER BY u.id`).bind(groupId)
    .all<{id:string;username:string;avatar_key:string;token_version:number;platform_role:string}>()).results;
  const accounts: DeletionAccount[] = users.filter(u=>u.platform_role === "standard").map(u=>({id:u.id,username:u.username,avatarKey:u.avatar_key,tokenVersion:u.token_version}));
  if(users.some(u=>!["standard","platform_owner"].includes(u.platform_role))) throw deletionConflict("ENTERPRISE_DELETION_UNKNOWN_IDENTITY");
  for(const user of accounts) {
    if(await db.prepare("SELECT 1 FROM account_group_memberships WHERE user_id=? AND account_group_id<>? LIMIT 1").bind(user.id,groupId).first()) throw deletionConflict("ENTERPRISE_DELETION_SHARED_IDENTITY");
  }
  // The accepted ordinary-account snapshot survives row/identity removal. It proves
  // exact avatar namespaces at final verification without treating erased users as live accounts.
  const acceptedAccounts=(await db.prepare(`SELECT a.user_id FROM account_group_deletion_accounts a
    JOIN account_group_deletion_jobs j ON j.id=a.job_id JOIN account_groups g ON g.id=j.target_group_id
    WHERE j.target_group_id=? AND j.status<>'completed' AND g.status='suspended' AND g.code=j.group_code`)
    .bind(groupId).all<{user_id:string}>()).results;
  for(const account of acceptedAccounts) {
    if(await db.prepare(`SELECT 1 WHERE EXISTS(SELECT 1 FROM forge_users WHERE id=? AND platform_role<>'standard')
      OR EXISTS(SELECT 1 FROM account_group_memberships WHERE user_id=? AND account_group_id<>?)`)
      .bind(account.user_id,account.user_id,groupId).first()) throw deletionConflict("ENTERPRISE_DELETION_SHARED_IDENTITY");
  }
  const avatarAccountIds=new Set([...accounts.map(account=>account.id),...acceptedAccounts.map(account=>account.user_id)]);
  const protectedKeys = new Set((await db.prepare("SELECT avatar_key FROM forge_users WHERE platform_role='platform_owner' AND avatar_key<>''").all<{avatar_key:string}>()).results.map(u=>u.avatar_key));
  const otherKeys = new Set((await db.prepare(`SELECT avatar_key FROM forge_users WHERE avatar_key<>'' AND id NOT IN
    (SELECT user_id FROM account_group_memberships WHERE account_group_id=?)`).bind(groupId).all<{avatar_key:string}>()).results.map(u=>u.avatar_key));
  const sources = new Map<string, Set<string>>();
  const tables: DeletionInventory["tables"] = [];
  const fingerprints: string[] = [];
  const add = (key:string, source:string) => { const values=sources.get(key) ?? new Set<string>(); values.add(source); sources.set(key,values); };
  for(const name of DELETION_SCOPED_TABLES) {
    assertDeletionReadBudget(budget);
    const rows = (await db.prepare(`SELECT * FROM ${name} WHERE account_group_id=?`).bind(groupId).all<Record<string,unknown>>()).results;
    tables.push({name,count:rows.length});
    fingerprints.push(...rows.map(row=>JSON.stringify([name,row])).sort());
    for(const row of rows) { const keys=new Set<string>(); rowReferences(name,row,keys); for(const key of keys) add(key,`row:${name}`); }
    // Cross-enterprise reference detection includes JSON snapshots and unassigned rows.
    const others=(await db.prepare(`SELECT * FROM ${name} WHERE account_group_id<>? OR account_group_id IS NULL`).bind(groupId).all<Record<string,unknown>>()).results;
    for(const row of others) rowReferences(name,row,otherKeys);
  }
  for(const user of accounts) if(user.avatarKey) {
    if(!user.avatarKey.startsWith(`profiles/${user.id}/`)) throw deletionConflict("ENTERPRISE_DELETION_AVATAR_PROVENANCE");
    add(user.avatarKey,`avatar:${user.id}`);
  }
  const prefix=`account-groups/${groupId}/`;
  const list = async (root:string, legacy:boolean) => {
    let cursor: string | undefined;
    do {
      const result=await readDeletionStorage(budget,()=>bucket.list({prefix:root,cursor,include:["customMetadata"]}));
      for(const obj of result.objects) {
        if(legacy && !sources.has(obj.key) && obj.customMetadata?.accountGroupId!==groupId) throw deletionConflict("ENTERPRISE_DELETION_LEGACY_UNPROVEN");
        if(obj.customMetadata?.accountGroupId && obj.customMetadata.accountGroupId!==groupId) throw deletionConflict("ENTERPRISE_DELETION_OBJECT_CONFLICT");
        add(obj.key,legacy?"legacy:metadata":"namespace");
      }
      cursor=result.truncated?result.cursor:undefined;
    } while(cursor);
  };
  await list(prefix,false);
  if(groupId===EXAMPLE_GROUP_ID) for(const root of LEGACY_ROOTS) await list(root,true);
  // Exact immutable account IDs prove ownership of old/unregistered avatar objects, never username prefixes.
  for(const id of avatarAccountIds) await list(`profiles/${id}/`,false);
  const settledIo=(await db.prepare("SELECT object_key FROM account_group_file_io WHERE target_group_id=? AND state IN('settled','cleaned')")
    .bind(groupId).all<{object_key:string}>()).results;
  for(const io of settledIo) add(io.object_key,"settled-io");
  const objects: DeletionObject[]=[];
  for(const [key,evidence] of [...sources.entries()].sort(([a],[b])=>a.localeCompare(b))) {
    if(protectedKeys.has(key) || otherKeys.has(key)) throw deletionConflict("ENTERPRISE_DELETION_OBJECT_CONFLICT");
    const avatar=[...avatarAccountIds].some(id=>key.startsWith(`profiles/${id}/`));
    if(!avatar && !storedObjectBelongsToGroup(groupId,key)) throw deletionConflict("ENTERPRISE_DELETION_OBJECT_PROVENANCE");
    const head=await readDeletionStorage(budget,()=>bucket.head(key));
    if(head?.customMetadata?.accountGroupId && head.customMetadata.accountGroupId!==groupId) throw deletionConflict("ENTERPRISE_DELETION_OBJECT_CONFLICT");
    objects.push({key,bytes:head?.size ?? 0,source:[...evidence].sort().join(","),uploadId:"",etag:head?.etag ?? "missing"});
  }
  const multipart=(await db.prepare(`SELECT DISTINCT object_key,upload_id FROM account_group_file_io
    WHERE target_group_id=? AND operation='multipart_create' AND state='settled' AND upload_id<>'' ORDER BY object_key,upload_id`)
    .bind(groupId).all<{object_key:string;upload_id:string}>()).results;
  for(const upload of multipart){
    // The same key has already passed namespace, other-enterprise and platform checks.
    if(!sources.has(upload.object_key))throw deletionConflict('ENTERPRISE_DELETION_OBJECT_PROVENANCE');
    objects.push({key:upload.object_key,uploadId:upload.upload_id,bytes:0,source:'idle-multipart',etag:'incomplete-upload'});
  }
  const counts={accounts:accounts.length,protectedAccounts:users.length-accounts.length,records:tables.reduce((n,t)=>n+t.count,0),objects:objects.length,bytes:objects.reduce((n,o)=>n+o.bytes,0)};
  await assertDeletionFileOperationsSettled(db,groupId);
  if(await deletionRevision(db,groupId)!==revision) throw deletionConflict();
  const digest=await deletionHash(JSON.stringify({schemaSnapshot,revision,counts,objects,accounts,tables,fingerprints}));
  if((await db.prepare(DELETION_REFERENCE_SQL).first<{snapshot:string}>())?.snapshot!==referenceSnapshot
    ||(await db.prepare(DELETION_SCHEMA_SQL).first<{snapshot:string}>())?.snapshot!==schemaSnapshot)throw deletionConflict();
  assertDeletionReadBudget(budget);
  return {counts,digest,revision,schemaSnapshot,referenceSnapshot,objects,accounts,tables};
}
