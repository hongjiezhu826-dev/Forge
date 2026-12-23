import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { Person } from "../lib/probation/types";
import { feishuPersonIdPatterns } from "../lib/server/feishuClient";
import { DomainError } from "../lib/server/httpErrors";
import { prepareCredential } from "./accountLifecycle";
import { directoryGeneration, freshDirectoryGeneration } from "./core/feishuDirectorySql";
import type { TenantScope } from "./accountGroupTypes";
import { liveOrgBinding, orgIdentityEvidence, type OrgEvidence, type OrgIdentity } from "./feishuLoginOrg";
import { activeCaseManagers } from "./probation/access";
import { requireHr } from "./probation/people";
import { rosterDirectory, type RosterApps } from "./probation/rosterDirectory";
import { tenantTransactionCheck } from "./tenantTransactions";

type Contact = OrgIdentity & { name: string; observed_at: number };
const snapshot = `SELECT p.account_group_id,p.id AS person_id,p.name,p.hr_app,p.web_app,p.tenant_key,
  p.hr_open_id,p.union_id,p.tenant_user_id,p.observed_at
  FROM probation_org_people p JOIN probation_org_state s ON ${directoryGeneration}
  WHERE p.account_group_id=? AND p.id=? AND p.hr_app=? AND p.web_app=? AND p.tenant_key=?
    AND ${freshDirectoryGeneration} AND p.staff_status IN ('employed','unknown')`;
const member = `SELECT id,name FROM (${activeCaseManagers}) WHERE account_group_id=? AND id=?`;
const mapped = `SELECT 1 FROM probation_org_accounts a JOIN feishu_bindings f ON ${liveOrgBinding}
  WHERE a.account_group_id=? AND a.person_id=? AND a.user_id=?`;
const unmapped = "NOT EXISTS(SELECT 1 FROM probation_org_accounts WHERE account_group_id=? AND person_id=?)";

function review(message = "这位同事的飞书身份与现有账号记录不一致，请 HR 核对后重试。"): never {
  throw new DomainError({ code: "PROBATION_ORG_REVIEW", status: 409, publicMessage: message, reasonCode: "probation_org_review" });
}

type RosterProof = {source_id:string; employee_no:string; web_open_id:string; observed_at:number};

async function rosterWitness(db:D1Database, p:Contact) {
  // One half of the identity is enough to notice contradictory data. Both halves are required to use it.
  const related = `FROM probation_roster_candidates r WHERE r.account_group_id=? AND
    (r.hr_open_id=? OR (?<>'' AND r.union_id=?))`;
  const keys = [p.account_group_id,p.hr_open_id,p.union_id,p.union_id];
  const foreignClaim = `SELECT 1 FROM probation_roster_candidates WHERE account_group_id<>? AND hr_app=? AND
    web_app=? AND tenant_key=? AND hr_open_id=? AND union_id=? AND union_id<>''`;
  const foreignKeys = [p.account_group_id,p.hr_app,p.web_app,p.tenant_key,p.hr_open_id,p.union_id];
  if (await db.prepare(foreignClaim).bind(...foreignKeys).first()) review();
  const {results} = await db.prepare(`SELECT r.source_id,r.employee_no,r.web_open_id,r.observed_at ${related} LIMIT 2`)
    .bind(...keys).all<RosterProof>();
  if (!results.length) return {row:null,check:tenantTransactionCheck(db,`NOT EXISTS(SELECT 1 ${related}) AND NOT EXISTS(${foreignClaim})`,...keys,...foreignKeys)};
  const [row]=results;
  if (results.length!==1 || !p.union_id || !row.employee_no.trim() || !feishuPersonIdPatterns.open_id.test(row.web_open_id)) review();
  const current = `WITH matches AS (SELECT r.* ${related})
    SELECT 1 FROM matches r WHERE (SELECT count(*) FROM matches)=1 AND r.source_id=? AND r.employee_no=? AND
      r.web_open_id=? AND r.observed_at=? AND r.conflict=0 AND r.web_app=? AND r.hr_app=? AND r.tenant_key=?
      AND r.hr_open_id=? AND r.union_id=? AND r.observed_at BETWEEN (unixepoch()-36*3600)*1000 AND (unixepoch()+60)*1000
      AND NOT EXISTS(SELECT 1 FROM probation_roster_candidates other WHERE other.web_app=r.web_app AND
        other.web_open_id=r.web_open_id AND (other.account_group_id<>r.account_group_id OR other.source_id<>r.source_id))
      AND NOT EXISTS(${foreignClaim})`;
  const args=[...keys,row.source_id,row.employee_no,row.web_open_id,row.observed_at,p.web_app,p.hr_app,p.tenant_key,p.hr_open_id,p.union_id,...foreignKeys];
  if (!await db.prepare(current).bind(...args).first()) review();
  return {row,check:tenantTransactionCheck(db,`EXISTS(${current})`,...args)};
}

async function rosterOwnerCheck(db:D1Database, group:string, row:RosterProof, uid:string) {
  // A source link or an exact employee number can corroborate an existing owner. A display name cannot.
  const compatible = `WITH owner(g,source,no,uid) AS (VALUES(?,?,?,?)), targets(id) AS (
    SELECT l.employee_id FROM probation_roster_links l,owner o WHERE l.account_group_id=o.g AND l.source_id=o.source
    UNION SELECT e.id FROM employee_records e,owner o WHERE e.account_group_id=o.g AND e.employee_no=o.no
  ) SELECT 1 FROM owner o WHERE (SELECT count(*) FROM targets)<=1
    AND NOT EXISTS(SELECT 1 FROM employee_records e JOIN targets t ON t.id=e.id WHERE e.account_group_id=o.g AND
      (e.employee_no<>o.no OR e.deleted_at<>'' OR e.status<>'active' OR e.employment_status NOT IN ('active','probation')))
    AND NOT EXISTS(SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=o.g AND
      ((b.user_id=o.uid AND NOT EXISTS(SELECT 1 FROM targets WHERE id=b.employee_id))
       OR (b.user_id<>o.uid AND EXISTS(SELECT 1 FROM targets WHERE id=b.employee_id))))`;
  const args=[group,row.source_id,row.employee_no,uid];
  if (!await db.prepare(compatible).bind(...args).first()) review();
  return tenantTransactionCheck(db,`EXISTS(${compatible})`,...args);
}

async function prepareContact(db: D1Database, scope: Pick<TenantScope,"accountGroupId"|"actorUserId"|"actorUsername">, apps: RosterApps, ref: string) {
  const group = scope.accountGroupId, id = ref.slice("feishu:".length);
  const sourceKeys = [group, id, apps.hrApp, apps.webApp, apps.tenant];
  const p = await db.prepare(snapshot).bind(...sourceKeys).first<Contact>();
  if (!p || !p.name.trim() || !feishuPersonIdPatterns.open_id.test(p.hr_open_id) ||
      (p.union_id && !feishuPersonIdPatterns.union_id.test(p.union_id)) ||
      (p.tenant_user_id && !feishuPersonIdPatterns.user_id.test(p.tenant_user_id)))
    review("飞书通讯录已更新或人员身份不完整，请刷新后重新选择。");
  const roster = await rosterWitness(db,p);
  const webOpen = roster.row?.web_open_id ?? "";
  const find = async (uid = "") => {
    const evidence = orgIdentityEvidence(p, uid, webOpen);
    return (await db.prepare(evidence.sql).bind(...evidence.args).all<OrgEvidence>()).results;
  };
  const matches = await find();
  const owners = new Set(matches.map(row => row.user_id));
  if (owners.size > 1) {
    // A retired local alias must not force creation of another directory account.
    // Reuse an existing verified account without moving any reservation or binding.
    if (matches.some(row => !row.same_scope || row.kind === "legacy")) review();
    const evidence = orgIdentityEvidence(p, "", webOpen);
    const eligible = `WITH evidence AS (${evidence.sql})
      SELECT DISTINCT u.id,u.platform_role
      FROM evidence e JOIN forge_users u ON u.id=e.user_id
      JOIN feishu_bindings f ON f.account_group_id=? AND f.user_id=u.id AND f.enabled=1
      LEFT JOIN account_group_memberships m ON m.account_group_id=f.account_group_id AND m.user_id=u.id
      WHERE u.status='active' AND (u.platform_role='platform_owner' OR m.status='active')
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')`;
    const keys = [...evidence.args, group];
    const current = (await db.prepare(eligible).bind(...keys).all<{ id: string; platform_role: string }>()).results;
    const platformOwners = current.filter(row => row.platform_role === "platform_owner");
    const preferred = platformOwners.length ? platformOwners : current;
    if (preferred.length !== 1) review();
    const { id: uid } = preferred[0];
    const found = await find(uid);
    const proof = found.find(row => row.user_id === uid && row.kind === "oauth" && row.compatible);
    if (!proof || found.some(row => !row.same_scope || row.kind === "legacy" || (row.user_id === uid && !row.compatible))) review();
    const person = await db.prepare(member).bind(group, uid).first<Person>();
    // Established probation rules still determine who may be assigned to a case.
    if (!person) review();
    const verified = `SELECT 1 FROM feishu_bindings f WHERE f.account_group_id=? AND f.user_id=? AND f.id=?
      AND f.enabled=1 AND ((f.verified_binding_id=f.id AND
        ((?<>'' AND f.verified_union_id=?) OR (?<>'' AND f.verified_user_id=?)))
        OR (?<>'' AND f.app_id=? AND f.open_id=?))`;
    const proofKeys = [group, uid, proof.binding_id, p.union_id, p.union_id, p.tenant_user_id, p.tenant_user_id,
      webOpen, apps.webApp, webOpen];
    if (!await db.prepare(verified).bind(...proofKeys).first()) review();
    const recheck = orgIdentityEvidence(p, uid, webOpen);
    const statements = [
      roster.check,
      tenantTransactionCheck(db, `EXISTS(${snapshot} AND p.observed_at=? AND p.name=? AND
        p.hr_open_id=? AND p.union_id=? AND p.tenant_user_id=?)`,
        ...sourceKeys, p.observed_at, p.name, p.hr_open_id, p.union_id, p.tenant_user_id),
      tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM (${eligible}) WHERE id<>?)
        AND EXISTS(${member}) AND EXISTS(${verified})
        AND NOT EXISTS(SELECT 1 FROM (${recheck.sql}) WHERE same_scope=0 OR kind='legacy' OR (user_id=? AND compatible=0))`,
        ...keys, uid, group, uid, ...proofKeys, ...recheck.args, uid),
    ];
    if (roster.row) statements.push(await rosterOwnerCheck(db, group, roster.row, uid));
    return { person, statements };
  }
  if (matches.some(row => !row.compatible)) review();
  // This identifier is stable when two HR users submit different cases for the same new nominee at once.
  const uid = matches[0]?.user_id ?? "po-" + id;
  const found = matches.length ? await find(uid) : [];
  if (found.some(row => !row.compatible || row.user_id !== uid)) review();
  const oauth = found.find(row => row.kind === "oauth");
  const evidence = orgIdentityEvidence(p, uid, webOpen);
  const statements = [
    roster.check,
    tenantTransactionCheck(db, `EXISTS(${snapshot} AND p.observed_at=? AND p.name=? AND
      p.hr_open_id=? AND p.union_id=? AND p.tenant_user_id=?)`,
      ...sourceKeys, p.observed_at, p.name, p.hr_open_id, p.union_id, p.tenant_user_id),
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM (${evidence.sql}) WHERE user_id<>? OR compatible=0)`,
      ...evidence.args, uid),
  ];
  if (roster.row) statements.push(await rosterOwnerCheck(db,group,roster.row,uid));
  let person: Person = { id: uid, name: p.name };
  if (matches.length) {
    const local = await db.prepare(member).bind(group, uid).first<Person>();
    if (!local || !found.length) review();
    person = local;
    const proof = found.find(row => row.kind === "org") ?? oauth ?? found[0];
    statements.push(tenantTransactionCheck(db, `EXISTS(${member}) AND EXISTS(
      SELECT 1 FROM (${evidence.sql}) WHERE kind=? AND binding_id=? AND user_id=? AND compatible=1)`,
      group, uid, ...evidence.args, proof.kind, proof.binding_id, uid));
    if (proof.kind === "org" || (!p.union_id && oauth?.app_id === apps.webApp)) return { person, statements };
  }
  if (!p.union_id) review("飞书尚未提供可核对的跨应用身份，请刷新通讯录后重试。");
  const now = new Date().toISOString();
  if (!matches.length) {
    const username = "po-" + id.slice(0, 28);
    const credential = await prepareCredential(crypto.randomUUID() + crypto.randomUUID());
    statements.push(
      tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM forge_users WHERE id=? OR username=?) OR EXISTS(${mapped})`,
        uid, username, group, id, uid),
      db.prepare(`INSERT INTO forge_users(id,username,role,display_name,password_iterations,password_salt,password_hash,status,created_at,updated_at)
        SELECT ?,?,'member',?,?,?,?,'active',?,? WHERE ${unmapped}`)
        .bind(uid, username, p.name, credential.iterations, credential.salt, credential.hash, now, now, group, id),
      db.prepare(`INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
        SELECT ?,?,?,'member','active',?,?,? WHERE ${unmapped}`)
        .bind(crypto.randomUUID(), group, uid, scope.actorUsername, now, now, group, id),
    );
  }
  if (!oauth) {
    const binding = crypto.randomUUID();
    statements.push(db.prepare(`INSERT INTO feishu_bindings(account_group_id,user_id,id,app_id,tenant_key,open_id,display_name,
      enabled,created_at,updated_at,verified_binding_id,verified_union_id,verified_user_id)
      SELECT ?,?,?,?,?,?,?,1,?,?,?,?,? WHERE ${unmapped}`)
      .bind(group, uid, binding, p.hr_app, p.tenant_key, p.hr_open_id, p.name,
        now, now, binding, p.union_id, p.tenant_user_id, group, id));
  } else {
    // The HR app/open pair, or an already verified cross-app identifier, corroborates this existing owner.
    statements.push(db.prepare(`UPDATE feishu_bindings SET verified_binding_id=id,verified_union_id=?,
      verified_user_id=coalesce(nullif(?,''),verified_user_id)
      WHERE account_group_id=? AND user_id=? AND id=? AND enabled=1 AND ${unmapped}`)
      .bind(p.union_id, p.tenant_user_id, group, uid, oauth.binding_id, group, id));
  }
  statements.push(
    db.prepare(`INSERT INTO probation_org_accounts(account_group_id,person_id,user_id,binding_id,hr_app,web_app,tenant_key,
      hr_open_id,web_open_id,union_id,tenant_user_id,assigned_by,created_at)
      SELECT ?,?,?,f.id,?,?,?,?,CASE WHEN f.app_id=? THEN f.open_id ELSE '' END,?,f.verified_user_id,?,?
      FROM feishu_bindings f WHERE f.account_group_id=? AND f.user_id=? AND f.enabled=1 AND f.verified_binding_id=f.id
        AND f.verified_union_id=? AND ${unmapped}`)
      .bind(group, id, uid, p.hr_app, p.web_app, p.tenant_key, p.hr_open_id, p.web_app, p.union_id, scope.actorUserId,
        now, group, uid, p.union_id, group, id),
    tenantTransactionCheck(db, `EXISTS(${member}) AND EXISTS(${mapped})`, group, uid, group, id, uid),
  );
  return { person, statements };
}

/** Only the verified line-manager reconciliation may reserve a contact without a human HR appointment. */
export function prepareSyncedLineManager(db:D1Database, group:string, apps:RosterApps, personId:string) {
  return prepareContact(db,{accountGroupId:group,actorUserId:"service:probation-directory-sync",actorUsername:"service:probation-directory-sync"},apps,"feishu:"+personId);
}

/** Emit identity writes for the caller's case transaction. Browsing and merely preparing this list never create accounts. */
export async function prepareProbationOrgParticipants(db: D1Database, scope: TenantScope, refs: readonly string[]) {
  const selected = [...new Set(refs.filter(ref => ref.startsWith("feishu:")))];
  const people = new Map<string, Person>(), statements: D1PreparedStatement[] = [];
  if (!selected.length) return { people, statements };
  requireHr(scope);
  await revalidateTenantScope(db, scope);
  if (selected.length > 2 || selected.some(ref => !/^feishu:[a-f0-9]{64}$/.test(ref))) review("请选择通讯录中的经办人员。");
  const { apps } = rosterDirectory(scope);
  if (!apps || apps.hrApp === apps.webApp) review("当前企业的飞书通讯录尚未就绪，请稍后重试。");
  for (const ref of selected) {
    const plan = await prepareContact(db, scope, apps, ref);
    people.set(ref, plan.person);
    statements.push(...plan.statements);
  }
  return { people, statements };
}
