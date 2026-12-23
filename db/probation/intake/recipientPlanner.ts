import type { ProbationCase } from "../../../lib/probation/types";
import { expectedHttpError } from "../../../lib/server/httpErrors";
import { toPinyin } from "../../../lib/server/pinyin";
import type { TenantScope } from "../../accountGroupTypes";
import { prepareCredential } from "../../accountLifecycle";
import { tenantTransactionCheck } from "../../tenantTransactions";
import { prepareTenantUserSummaryInvalidation } from "../../userSummaryInvalidation";
import { recipientSourceArgs, samePersonAliases, snapshotGoalRecipient, trustedRecipient } from "../goalDelivery";
import { describeRosterAccounts, occupiedRoles, rosterAccountBindings, rosterAccountSql } from "../rosterAccountReview";
import { rosterDirectory } from "../rosterDirectory";
import { departmentCheck, sourceCheck } from "./orgBridge";
import { audit, conflict, employeeFields, hasIdentity, names } from "./shared";
import type { AccountPlan, Employee, GoalRecipientPlan, Source } from "./types";

const accountInGoodStanding = `SELECT u.id FROM forge_users u JOIN account_group_memberships m ON m.user_id=u.id
 WHERE m.account_group_id=? AND m.status='active' AND m.role<>'visitor' AND u.platform_role='standard' AND u.status='active'
 AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements x WHERE x.user_id=u.id AND x.resolved_at='')`;
const identityConflict = `EXISTS(SELECT 1 FROM feishu_bindings f WHERE ((f.app_id=? AND f.open_id=?) OR
 (f.account_group_id=? AND f.tenant_key=? AND f.app_id IN (?,?) AND ((f.app_id=? AND f.open_id=?) OR (f.verified_binding_id=f.id AND f.verified_union_id=?))))
 AND (f.user_id<>? OR f.account_group_id<>? OR f.enabled=0))
 OR EXISTS(SELECT 1 FROM feishu_bindings f WHERE f.account_group_id=? AND f.tenant_key=? AND f.app_id IN (?,?) AND (
   (f.user_id=? AND (f.enabled=0 OR (f.app_id=? AND f.open_id<>?) OR (f.app_id=? AND f.open_id<>?) OR
      (f.verified_binding_id=f.id AND (f.verified_union_id NOT IN ('',?) OR (?<>'' AND f.verified_user_id NOT IN ('',?))))))
   OR (f.user_id<>? AND ?<>'' AND f.verified_binding_id=f.id AND f.verified_user_id=?)))
 OR EXISTS(SELECT 1 FROM probation_bot_bindings b WHERE b.account_group_id=? AND b.app_id=? AND b.tenant_key=?
 AND b.open_id IS NOT NULL AND ((b.open_id=? AND b.user_id<>?) OR (b.user_id=? AND b.open_id<>?)))
 OR EXISTS(SELECT 1 FROM employee_account_bindings b WHERE b.account_group_id=? AND
 ((b.user_id=? AND b.employee_id<>?) OR (b.employee_id=? AND b.user_id<>?)))`;
function conflictArgs(
  g: string,
  r: Source,
  uid: string,
  eid: string,
  tenantUser: string,
) {
  return [
    r.web_app,
    r.web_open_id,
    g,
    r.tenant_key,
    r.web_app,
    r.hr_app,
    r.hr_app,
    r.hr_open_id,
    r.union_id,
    uid,
    g,
    g,
    r.tenant_key,
    r.web_app,
    r.hr_app,
    uid,
    r.web_app,
    r.web_open_id,
    r.hr_app,
    r.hr_open_id,
    r.union_id,
    tenantUser,
    tenantUser,
    uid,
    tenantUser,
    tenantUser,
    g,
    r.hr_app,
    r.tenant_key,
    r.hr_open_id,
    uid,
    uid,
    r.hr_open_id,
    g,
    uid,
    eid,
    eid,
    uid,
  ];
}

export async function planAccount(
  db: D1Database,
  scope: TenantScope,
  r: Source,
  e: Employee,
  tenantUser: string,
  record?: ProbationCase,
  sourceArgs?: string[],
): Promise<AccountPlan> {
  const g = scope.accountGroupId, now = new Date().toISOString();
  const address = rosterAccountBindings(g,r,tenantUser);
  const owners = await db.prepare(rosterAccountSql).bind(...address).all<{user_id:string;enabled:number}>();
  const ids=new Set(owners.results.map(row=>row.user_id));
  if (ids.size>1) {
    const review=await describeRosterAccounts(db,scope,r,e.id,tenantUser,record);
    if (review) return {kind:"review",review};
    throw expectedHttpError("state_conflict");
  }
  const roles=occupiedRoles(ids,record);
  if (roles.length) return {kind:"review",review:{kind:"role-conflict",roles}};
  const bound = owners.results[0];
  const current = await db
    .prepare(
      "SELECT user_id,version FROM employee_account_bindings WHERE account_group_id=? AND employee_id=?",
    )
    .bind(g, e.id)
    .first<{ user_id: string; version: number }>();
  const uid = bound?.user_id ?? (sourceArgs ? current?.user_id : undefined) ?? crypto.randomUUID();
  if (record && [record.manager.id,record.hr.id].includes(uid)) return {kind:"review",review:{kind:"role-conflict",roles:uid===record.manager.id?["manager"]:[]}};
  const args = conflictArgs(g, r, uid, e.id, tenantUser);
  if (
    await db
      .prepare("SELECT 1 WHERE " + identityConflict)
      .bind(...args)
      .first()
  )
    return {kind:"unverified"};
  const checks = [
    sourceCheck(db, scope, r),
    tenantTransactionCheck(db, "NOT (" + identityConflict + ")", ...args),
  ];
  const statements: D1PreparedStatement[] = [];
  if (sourceArgs) {
    checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM (${trustedRecipient}) current WHERE current.source_id=? AND current.observed_at=?
      AND current.union_id=? AND current.web_open_id=? AND current.hr_open_id=?)`,
      ...sourceArgs,r.source_id,r.observed_at,r.union_id,r.web_open_id,r.hr_open_id));
    statements.push(db.prepare(`INSERT INTO probation_roster_links(account_group_id,source_id,employee_id,created_by,created_at)
      SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM probation_roster_links WHERE account_group_id=? AND source_id=? AND employee_id=?)`)
      .bind(g,r.source_id,e.id,scope.actorUsername,now,g,r.source_id,e.id));
  } else {
    checks.push(departmentCheck(db, scope, r, e.department_id, e.center_id), tenantTransactionCheck(
      db,
      `EXISTS(SELECT 1 FROM employee_records e JOIN probation_roster_links l ON l.account_group_id=e.account_group_id AND l.employee_id=e.id
      WHERE e.account_group_id=? AND e.id=? AND e.version=? AND e.employee_no=? AND e.status='active' AND e.deleted_at='' AND e.employment_status='probation' AND l.source_id=?)`,
      g,
      e.id,
      e.version,
      r.employee_no,
      r.source_id,
    ));
  }
  if (record) {
    checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM probation_cases c WHERE c.account_group_id=? AND c.id=? AND c.employee_id=?
      AND c.stage<>'archived' AND c.deleted_at IS NULL AND c.employee_user_id=? AND c.manager_id<>?)`,
      g,record.id,e.id,record.employeeUserId,uid));
  }
  if (bound) {
    if (
      !bound.enabled ||
      !(await db
        .prepare(accountInGoodStanding + " AND u.id=?")
        .bind(g, uid)
        .first())
    )
      return {kind:"unverified"};
    checks.push(
      tenantTransactionCheck(
        db,
        `EXISTS(${accountInGoodStanding} AND u.id=?) AND EXISTS(${rosterAccountSql} AND f.user_id=? AND f.enabled=1)`,
        g,
        uid,
        ...address,
        uid,
      ),
    );
    statements.push(
      db
        .prepare(
          `UPDATE feishu_bindings SET verified_binding_id=id,verified_union_id=?,
      verified_user_id=coalesce(nullif(?,''),CASE WHEN verified_binding_id=id THEN verified_user_id ELSE '' END)
      WHERE account_group_id=? AND app_id=? AND tenant_key=? AND open_id=? AND user_id=? AND enabled=1
        AND (verified_binding_id<>id OR verified_union_id='' OR (?<>'' AND verified_user_id=''))`,
        )
        .bind(
          r.union_id,
          tenantUser,
          g,
          r.web_app,
          r.tenant_key,
          r.web_open_id,
          uid,
          tenantUser,
        ),
    );
  } else {
    if (!sourceArgs) {
    const labels = names(r);
    const possibleNames = [
      ...new Set(
        [...labels, ...labels.map((n) => toPinyin(n) ?? "")]
          .filter(Boolean)
          .map((n) => n.toLowerCase()),
      ),
    ];
    const marks = possibleNames.map(() => "?").join(",");
    const collision = `SELECT 1 FROM forge_users u WHERE (lower(u.username) IN (${marks}) OR lower(u.display_name) IN (${marks}))
        AND (EXISTS(SELECT 1 FROM account_group_memberships m WHERE m.user_id=u.id AND m.account_group_id=?) OR u.platform_role='platform_owner')`;
    const collisionArgs = [...possibleNames, ...possibleNames, g];
    if (
      await db
        .prepare(collision)
        .bind(...collisionArgs)
        .first()
    )
      return {kind:"unverified"};
    checks.push(
      tenantTransactionCheck(db, `NOT EXISTS(${collision})`, ...collisionArgs),
    );
    }
    if (current) {
      const good = await db.prepare(accountInGoodStanding+" AND u.id=?").bind(g,uid).first();
      const existing = await db.prepare("SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND user_id=?").bind(g,uid).first();
      if (!good || existing) return {kind:"unverified"};
      checks.push(tenantTransactionCheck(db,`EXISTS(${accountInGoodStanding} AND u.id=?) AND NOT EXISTS(
        SELECT 1 FROM feishu_bindings WHERE account_group_id=? AND user_id=?)`,g,uid,g,uid));
    } else {
    const credential = await prepareCredential(
      crypto.randomUUID() + crypto.randomUUID(),
    );
    const username = "pb-" + uid.replaceAll("-", "").slice(0, 24);
    statements.push(
      db
        .prepare(
          `INSERT INTO forge_users(id,username,role,display_name,password_iterations,password_salt,password_hash,status,created_at,updated_at)
      VALUES(?,?,'member',?,?,?,?,'active',?,?)`,
        )
        .bind(
          uid,
          username,
          e.name,
          credential.iterations,
          credential.salt,
          credential.hash,
          now,
          now,
        ),
      db
        .prepare(
          `INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at) VALUES(?,?,?,'member','active',?,?,?)`,
        )
        .bind(crypto.randomUUID(), g, uid, scope.actorUsername, now, now),
    );
    }
    const binding = crypto.randomUUID();
    statements.push(
      db
        .prepare(
          `INSERT INTO feishu_bindings(account_group_id,user_id,id,app_id,tenant_key,open_id,display_name,enabled,created_at,updated_at,verified_binding_id,verified_union_id,verified_user_id)
        VALUES(?,?,?,?,?,?,?,1,?,?,?,?,?)`,
        )
        .bind(
          g,
          uid,
          binding,
          r.web_app,
          r.tenant_key,
          r.web_open_id,
          e.name,
          now,
          now,
          binding,
          r.union_id,
          tenantUser,
        ),
    );
  }
  if (current) {
    checks.push(
      tenantTransactionCheck(
        db,
        "EXISTS(SELECT 1 FROM employee_account_bindings WHERE account_group_id=? AND employee_id=? AND user_id=? AND version=?)",
        g,
        e.id,
        uid,
        current.version,
      ),
    );
  } else {
    statements.push(
      db
        .prepare(
          "INSERT INTO employee_account_bindings(account_group_id,employee_id,user_id,version,updated_by,updated_at) VALUES(?,?,?,1,?,?)",
        )
        .bind(g, e.id, uid, scope.actorUsername, now),
      prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true}),
      audit(
        db,
        scope,
        e.id,
        "probation_roster_identity",
        "已用企业花名册和两端飞书身份核对本人公司账号",
        now,
      ),
    );
  }
  return {kind:"ready",userId:uid,binding:current?.version ?? 1,checks,statements};
}

/** 仅在指定主管明确发出目标版本时调用。身份相关写入均并入该试用档案的事务。 */
export async function planGoalRecipient(db:D1Database,scope:TenantScope,record:ProbationCase):Promise<GoalRecipientPlan|undefined> {
  const apps = rosterDirectory(scope).apps;
  if (!apps && record.employeeUserId) return;
  if (!apps) conflict("当前企业的飞书收件通道尚未就绪，目标可先保存为草稿。");
  const args = recipientSourceArgs(scope.accountGroupId,record.employeeId,apps);
  const [row,employee] = await db.batch([
    db.prepare(trustedRecipient).bind(...args),
    db.prepare("SELECT "+employeeFields+" FROM employee_records WHERE account_group_id=? AND id=?").bind(scope.accountGroupId,record.employeeId),
  ]);
  const source=row.results[0] as Source|undefined;
  const master=employee.results[0] as Employee|undefined;
  if (record.employeeUserId && !source) return;
  if (!source || !master || !hasIdentity(source)) conflict("花名册尚未提供唯一、有效的飞书收件身份。请核对员工工号和飞书同步记录，目标可先保存为草稿。");
  const aliases=[...args,record.manager.id,record.employeeId];
  if (await db.prepare(samePersonAliases).bind(...aliases).first()) {
    const group=scope.accountGroupId;
    const stored=await db.prepare("SELECT user_id,version FROM employee_account_bindings WHERE account_group_id=? AND employee_id=?")
      .bind(group,record.employeeId).first<{user_id:string;version:number}>();
    if (stored && (!stored.user_id.startsWith("pbs-") || stored.user_id!==record.employeeUserId))
      conflict("员工主档已有不同的身份归属，需要核对本人后再发送。");
    const uid=stored?.user_id ?? "pbs-"+crypto.randomUUID();
    if ([record.hr.id,record.manager.id].includes(uid) || (record.employeeUserId && record.employeeUserId!==uid))
      conflict("员工与本案经办职责相冲突，请核对负责主管。");
    const now=new Date().toISOString();
    const checks=[tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM (${samePersonAliases}) verified WHERE verified.source_id=? AND verified.observed_at=?
      AND verified.union_id=? AND verified.web_open_id=? AND verified.hr_open_id=?)`,...aliases,source.source_id,source.observed_at,source.union_id,source.web_open_id,source.hr_open_id)];
    const statements:D1PreparedStatement[]=[];
    if (!stored) {
      const credential=await prepareCredential(crypto.randomUUID()+crypto.randomUUID());
      checks.push(tenantTransactionCheck(db,"NOT EXISTS(SELECT 1 FROM employee_account_bindings WHERE account_group_id=? AND employee_id=?)",group,record.employeeId));
      statements.push(
        db.prepare(`INSERT INTO forge_users(id,username,role,display_name,password_iterations,password_salt,password_hash,status,created_at,updated_at)
          VALUES(?,?,'member',?,?,?,?,'active',?,?)`).bind(uid,uid,master.name,credential.iterations,credential.salt,credential.hash,now,now),
        db.prepare(`INSERT INTO account_group_memberships(id,account_group_id,user_id,role,status,assigned_by,created_at,updated_at)
          VALUES(?,?,?,'member','active',?,?,?)`).bind(crypto.randomUUID(),group,uid,scope.actorUsername,now,now),
        db.prepare("INSERT INTO employee_account_bindings(account_group_id,employee_id,user_id,version,updated_by,updated_at) VALUES(?,?,?,1,?,?)")
          .bind(group,master.id,uid,scope.actorUsername,now),
        prepareTenantUserSummaryInvalidation(db,scope,{allSubjects:true}),
        audit(db,scope,master.id,"probation_roster_signer","按已核验的飞书花名册设置员工签署身份，保留原登录账号。",now),
      );
    } else {
      checks.push(tenantTransactionCheck(db,`EXISTS(SELECT 1 FROM employee_account_bindings b JOIN forge_users u ON u.id=b.user_id
        JOIN account_group_memberships m ON m.account_group_id=b.account_group_id AND m.user_id=u.id WHERE b.account_group_id=? AND b.employee_id=? AND b.user_id=?
        AND b.version=? AND u.status='active' AND u.platform_role='standard' AND m.role='member' AND m.status='active')`,group,master.id,uid,stored.version));
    }
    return {kind:"ready",userId:uid,binding:stored?.version??1,checks,statements,snapshot:snapshotGoalRecipient(source)};
  }
  const plan=await planAccount(db,scope,source,master,"",record,args);
  if (plan.kind!=="ready" || (record.employeeUserId && record.employeeUserId!==plan.userId))
    conflict("该员工的飞书收件身份与已有人员、账号或本案职责存在冲突，请 HR 核对后再发送。目标可先保存为草稿。");
  return {...plan,snapshot:snapshotGoalRecipient(source)};
}
