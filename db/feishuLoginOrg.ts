import { feishuPersonIdPatterns, type FeishuConfig, type FeishuIdentity } from "../lib/server/feishuClient";
import { ASSESSMENT_SOURCE } from "../lib/operations/workItemPolicy";
import { tenantRequireChanges, tenantTransactionCheck } from "./tenantTransactions";
import { liveOrgBinding } from "./probation/rosterReferences";
import { feishuAccountChoices, feishuLoginBinding, feishuOrgLoginActors, type FeishuAccountChoice, type FeishuLoginActor, type FeishuLoginBinding } from "./feishuAccess";
export { liveOrgBinding } from "./probation/rosterReferences";

export type OrgIdentity = {
  account_group_id: string;
  person_id: string;
  hr_app: string;
  web_app: string;
  tenant_key: string;
  hr_open_id: string;
  union_id: string;
  tenant_user_id: string;
};
type Reservation = OrgIdentity & { user_id: string; binding_id: string; web_open_id: string };
type WebIdentity = Pick<FeishuIdentity, "openId" | "tenantKey" | "unionId" | "userId">;
export type OrgEvidence = { kind: "oauth" | "legacy" | "org"; user_id: string; binding_id: string; app_id: string; open_id: string; compatible: number; same_scope: number };
export type OrgWebLoginResult =
  | { status: "unmatched" }
  | { status: "matched"; username: string }
  | { status: "choose_account"; accounts: FeishuAccountChoice[] }
  | { status: "duplicate_account" }
  | { status: "account_blocked" }
  | { status: "conflict" };

export function resolveFeishuCandidates(rows: readonly FeishuLoginActor[]): OrgWebLoginResult {
  if (!rows.length) return { status: "unmatched" };
  if (rows.length === 1) return { status: "matched", username: rows[0].username };
  return rows.some(row => row.platform_role === "platform_owner" || row.role === "owner")
    ? { status: "choose_account", accounts: feishuAccountChoices(rows) }
    : { status: "duplicate_account" };
}

const notDeletedUser = (column: string) =>
  `NOT EXISTS(SELECT 1 FROM forge_users du WHERE du.id=${column} AND du.status='deleted')`;

/** Return every possible owner, including disabled and superseded evidence, so ambiguities fail closed.
 * Permanently deleted accounts (status='deleted') are excluded so historical leftovers never lock active users.
 * Passing an expected user also checks their other identity records for contradictory identifiers. */
export function orgIdentityEvidence(p: OrgIdentity, expectedUser = "", webOpen = "") {
  const args = [p.account_group_id, p.person_id, p.hr_app, p.web_app, p.tenant_key,
    p.hr_open_id, webOpen, p.union_id, p.tenant_user_id, expectedUser];
  const oauthMatch = `((f.app_id=p.hr AND f.open_id=p.hr_open) OR
    (p.web_open<>'' AND f.app_id=p.web AND f.open_id=p.web_open) OR
    (f.tenant_key=p.tenant AND f.app_id IN (p.hr,p.web) AND
      ((p.union_key<>'' AND f.verified_union_id=p.union_key) OR (p.tenant_user<>'' AND f.verified_user_id=p.tenant_user))))`;
  return { args, sql: `WITH p(g,person,hr,web,tenant,hr_open,web_open,union_key,tenant_user,uid) AS (VALUES(?,?,?,?,?,?,?,?,?,?))
    SELECT 'oauth' AS kind,f.user_id,f.id AS binding_id,f.app_id,f.open_id,
      (f.account_group_id=p.g AND f.enabled=1 AND f.app_id IN (p.hr,p.web) AND f.tenant_key=p.tenant
        AND ${oauthMatch}
        AND (f.app_id<>p.hr OR f.open_id=p.hr_open)
        AND (p.web_open='' OR f.app_id<>p.web OR f.open_id=p.web_open)
        AND ((f.verified_binding_id='' AND f.verified_union_id='' AND f.verified_user_id='') OR
          (f.verified_binding_id=f.id AND (p.union_key='' OR f.verified_union_id IN ('',p.union_key))
            AND (p.tenant_user='' OR f.verified_user_id IN ('',p.tenant_user))))) AS compatible,
      (f.account_group_id=p.g AND f.tenant_key=p.tenant AND f.app_id IN (p.hr,p.web)) AS same_scope
    FROM feishu_bindings f,p WHERE (${oauthMatch} OR (f.account_group_id=p.g AND f.user_id=p.uid))
      AND ${notDeletedUser("f.user_id")}
    UNION ALL SELECT 'legacy',b.user_id,b.binding_id,b.app_id,b.open_id,
      (b.account_group_id=p.g AND b.tenant_key=p.tenant AND b.open_id=p.hr_open),
      (b.account_group_id=p.g AND b.tenant_key=p.tenant)
    FROM probation_bot_bindings b,p WHERE b.app_id=p.hr AND b.open_id IS NOT NULL AND
      (b.open_id=p.hr_open OR (b.account_group_id=p.g AND b.tenant_key=p.tenant AND b.user_id=p.uid))
      AND ${notDeletedUser("b.user_id")}
    UNION ALL SELECT 'org',a.user_id,a.binding_id,a.hr_app,a.hr_open_id,
      (a.account_group_id=p.g AND a.person_id=p.person AND a.tenant_key=p.tenant AND a.hr_app=p.hr AND a.web_app=p.web
        AND a.hr_open_id=p.hr_open AND a.union_id=p.union_key
        AND (p.web_open='' OR a.web_open_id IN ('',p.web_open))
        AND (p.tenant_user='' OR a.tenant_user_id IN ('',p.tenant_user))
        AND EXISTS(SELECT 1 FROM feishu_bindings f WHERE ${liveOrgBinding})),
      (a.account_group_id=p.g AND a.tenant_key=p.tenant AND a.hr_app=p.hr AND a.web_app=p.web)
    FROM probation_org_accounts a,p WHERE ((a.account_group_id=p.g AND (a.person_id=p.person OR a.user_id=p.uid))
      OR (a.hr_app=p.hr AND a.hr_open_id=p.hr_open)
      OR (a.web_app=p.web AND a.tenant_key=p.tenant AND (a.union_id=p.union_key OR
        (p.web_open<>'' AND a.web_open_id=p.web_open) OR (p.tenant_user<>'' AND a.tenant_user_id=p.tenant_user))))
      AND ${notDeletedUser("a.user_id")}` };
}

// QR login is also supported on older account-only installations, before probation directory intake.
export async function hasOrgReservations(db: D1Database) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='probation_org_accounts'").first();
}

function reservationQuery(config: FeishuConfig, identity: WebIdentity) {
  return { sql: `SELECT a.* FROM probation_org_accounts a WHERE a.tenant_key=? AND ${notDeletedUser("a.user_id")} AND
    ((a.web_app=? AND (a.web_open_id=? OR a.union_id=? OR (a.tenant_user_id<>'' AND a.tenant_user_id=?))) OR EXISTS(
      SELECT 1 FROM feishu_bindings f WHERE f.account_group_id=a.account_group_id AND f.user_id=a.user_id
        AND f.app_id=? AND f.tenant_key=a.tenant_key AND f.open_id=?))`,
    args: [config.tenantKey, config.appId, identity.openId, identity.unionId ?? "", identity.userId ?? "", config.appId, identity.openId] };
}

export async function orgLoginReservations(db: D1Database, config: FeishuConfig, identity: WebIdentity) {
  const lookup = reservationQuery(config, identity);
  const { results } = await db.prepare(lookup.sql).bind(...lookup.args).all<Reservation>();
  if (results.some(a => a.account_group_id !== config.groupId || a.web_app !== config.appId ||
    a.tenant_key !== identity.tenantKey || (identity.unionId && identity.unionId !== a.union_id) ||
    (identity.userId && (!feishuPersonIdPatterns.user_id.test(identity.userId) ||
      (a.tenant_user_id && identity.userId !== a.tenant_user_id))) ||
    (a.web_open_id ? a.web_open_id !== identity.openId : identity.unionId !== a.union_id))) return null;
  return results;
}

/** An unknown web identity with insufficient stable claims must not create another account for a pending nominee. */
export function orgSelfProvisionCheck(db: D1Database, config: FeishuConfig, identity: FeishuIdentity) {
  const lookup = reservationQuery(config, identity);
  return tenantTransactionCheck(db, `NOT EXISTS(${lookup.sql}) AND NOT EXISTS(
    SELECT 1 FROM probation_org_accounts a WHERE a.web_app=? AND a.tenant_key=? AND a.web_open_id=''
      AND ${notDeletedUser("a.user_id")} AND ?='' AND (?='' OR a.tenant_user_id=''))`,
    ...lookup.args, config.appId, config.tenantKey, identity.unionId ?? "", identity.userId ?? "");
}

/** The authenticated profile flow may reconnect this same reserved identity after a user disconnects. */
export async function orgProfileRebinding(
  db: D1Database, config: FeishuConfig, userId: string, bindingId: string, identity: FeishuIdentity,
) {
  if (!await hasOrgReservations(db)) return [];
  const keys = [config.groupId, userId];
  const matching = `a.web_app=? AND a.tenant_key=? AND
    (a.web_open_id=? OR (a.web_open_id='' AND a.union_id=?)) AND
    (?='' OR a.union_id=?) AND (?='' OR a.tenant_user_id IN ('',?))`;
  return [
    tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM probation_org_accounts a WHERE a.account_group_id=?
      AND a.user_id=? AND NOT (${matching}))`, ...keys, config.appId, identity.tenantKey, identity.openId,
      identity.unionId ?? "", identity.unionId ?? "", identity.unionId ?? "", identity.userId ?? "", identity.userId ?? ""),
    db.prepare(`UPDATE feishu_bindings AS f SET verified_binding_id=f.id,verified_union_id=a.union_id,
      verified_user_id=coalesce(nullif(?,''),a.tenant_user_id)
      FROM probation_org_accounts a WHERE f.account_group_id=a.account_group_id AND f.user_id=a.user_id
        AND f.account_group_id=? AND f.user_id=? AND f.id=?`).bind(identity.userId ?? "", ...keys, bindingId),
    db.prepare(`UPDATE probation_org_accounts SET binding_id=?,web_open_id=?,tenant_user_id=coalesce(nullif(?,''),tenant_user_id)
      WHERE account_group_id=? AND user_id=?`).bind(bindingId, identity.openId, identity.userId ?? "", ...keys),
  ];
}

/** Resolve a reserved directory identity with explicit diagnostic reasons for Web QR login. */
export async function claimOrgWebLoginResult(
  db: D1Database,
  config: FeishuConfig,
  identity: FeishuIdentity,
): Promise<OrgWebLoginResult> {
  const rows = await orgLoginReservations(db, config, identity);
  if (!rows) return { status: "conflict" };
  if (!rows.length) return { status: "unmatched" };

  const [a] = rows;
  const contact = { ...a, tenant_user_id: identity.userId || a.tenant_user_id };
  const evidence = orgIdentityEvidence(contact, a.user_id, identity.openId);
  const direct = (await feishuLoginBinding(db, config, identity.openId, identity).all<FeishuLoginBinding>()).results;
  const related = (await db.prepare(evidence.sql).bind(...evidence.args).all<OrgEvidence>()).results;
  if (related.some(row => !row.same_scope) || direct.some(row => row.eligible && !row.compatible))
    return { status: "conflict" };
  const reservations = new Map(rows.map(row => [row.user_id, row.binding_id]));
  const alternatives = direct.filter(row => !reservations.has(row.id));
  if (rows.length > 1 || alternatives.length) {
    const known = new Map(alternatives.map(row => [row.id, row.binding_id]));
    // Only OAuth matches and corroborated directory reservations can enter the chooser.
    // Legacy HR evidence and an unexpected binding on a reserved account still fail closed.
    if (related.some(row => row.kind === "legacy"
      ? !row.compatible || !reservations.has(row.user_id)
      : reservations.get(row.user_id) !== row.binding_id && known.get(row.user_id) !== row.binding_id))
      return { status: "conflict" };
    const reserved = (await feishuOrgLoginActors(db, config, rows).all<FeishuLoginActor>()).results;
    if (related.some(row => row.kind === "oauth" && !row.compatible &&
      reserved.some(actor => actor.id === row.user_id))) return { status: "conflict" };
    const result = resolveFeishuCandidates([...reserved, ...alternatives.filter(row => row.eligible)]);
    // Existing Web and HR bindings already prove this OAuth identity. Promoting the HR binding
    // here would collide with the Web binding's open ID, even if one of the accounts is paused.
    return result.status === "unmatched" ? { status: "account_blocked" } : result;
  }
  // Web QR 放行与 feishuLoginBinding 对齐：支持 platform_owner 与正常租户成员，避免误杀平台所有者。
  const live = `SELECT u.username FROM probation_org_accounts a
    JOIN feishu_bindings f ON ${liveOrgBinding}
    JOIN forge_users u ON u.id=a.user_id
    LEFT JOIN account_group_memberships m
      ON m.account_group_id=a.account_group_id AND m.user_id=u.id AND m.status='active'
    JOIN account_groups g ON g.id=a.account_group_id AND g.status='active'
    WHERE a.account_group_id=? AND a.person_id=? AND a.user_id=? AND a.web_app=? AND a.tenant_key=? AND a.union_id=?
      AND u.status='active'
      AND (u.platform_role='platform_owner' OR (m.user_id IS NOT NULL AND m.role<>'visitor'))
      AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements r WHERE r.user_id=u.id AND r.resolved_at='')
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`;
  const keys = [a.account_group_id, a.person_id, a.user_id, config.appId, config.tenantKey, a.union_id];
  const current = () => db.prepare(live + " AND a.web_open_id=?").bind(...keys, identity.openId);
  const statements = [
    tenantTransactionCheck(
      db,
      `EXISTS(${live} AND a.binding_id=? AND a.web_open_id=?) AND
      NOT EXISTS(SELECT 1 FROM (${evidence.sql}) WHERE user_id<>? OR compatible=0)`,
      ...keys,
      a.binding_id,
      a.web_open_id,
      ...evidence.args,
      a.user_id,
    ),
  ];
  if (!a.web_open_id || (identity.userId && !a.tenant_user_id)) {
    const bindingId = a.web_open_id ? a.binding_id : crypto.randomUUID();
    statements.push(
      db.prepare(`UPDATE feishu_bindings SET id=?,app_id=?,open_id=?,verified_binding_id=?,verified_union_id=?,
        verified_user_id=coalesce(nullif(?,''),verified_user_id),updated_at=? WHERE account_group_id=? AND user_id=? AND id=?`)
        .bind(
          bindingId,
          config.appId,
          identity.openId,
          bindingId,
          a.union_id,
          contact.tenant_user_id,
          new Date().toISOString(),
          a.account_group_id,
          a.user_id,
          a.binding_id,
        ),
      tenantRequireChanges(db),
      db.prepare(`UPDATE probation_org_accounts SET binding_id=?,web_open_id=?,tenant_user_id=?
        WHERE account_group_id=? AND person_id=? AND binding_id=?`)
        .bind(bindingId, identity.openId, contact.tenant_user_id, a.account_group_id, a.person_id, a.binding_id),
      tenantRequireChanges(db),
    );
    if (!a.web_open_id) statements.push(
      db.prepare(`UPDATE feishu_notification_outbox AS q SET binding_id=?
        WHERE q.account_group_id=? AND q.user_id=? AND q.binding_id=? AND q.source_type='task'
          AND EXISTS(SELECT 1 FROM forge_action_items t JOIN forge_users u ON u.id=q.user_id
            WHERE t.account_group_id=q.account_group_id AND t.id=q.source_id AND t.source_type=?
              AND t.source_id=q.user_id AND lower(t.assigned_to)=lower(u.username) AND t.deleted_at='' AND t.project_id='')`)
        .bind(bindingId, a.account_group_id, a.user_id, a.binding_id, ASSESSMENT_SOURCE),
      db.prepare(`UPDATE assessment_directory_invitations SET binding_id=?
        WHERE account_group_id=? AND person_id=? AND user_id=? AND binding_id=?
          AND json_extract(identity_json,'$.unionId')=? AND status='pending' AND delivery='pending'`)
        .bind(bindingId, a.account_group_id, a.person_id, a.user_id, a.binding_id, a.union_id),
    );
  }
  try {
    const result = await db.batch<{ username: string }>([...statements, current()]);
    const username = result.at(-1)?.results[0]?.username;
    return username ? { status: "matched", username } : { status: "conflict" };
  } catch (error) {
    if (error instanceof Error && /malformed JSON|UNIQUE constraint failed|FEISHU_ORG_ALREADY_BOUND/i.test(error.message)) {
      const evidenceRows = (await db.prepare(evidence.sql).bind(...evidence.args).all<OrgEvidence>()).results;
      if (evidenceRows.some((row) => row.user_id !== a.user_id)) {
        return { status: "duplicate_account" };
      }
      const liveRow = await db.prepare(live + " AND a.binding_id=? AND a.web_open_id=?").bind(...keys, a.binding_id, a.web_open_id).first();
      if (!liveRow) {
        return { status: "account_blocked" };
      }
      return { status: "conflict" };
    }
    throw error;
  }
}

/** undefined lets ordinary QR login proceed. null reserves this identity but denies this callback. */
export async function claimOrgWebLogin(
  db: D1Database,
  config: FeishuConfig,
  identity: FeishuIdentity,
): Promise<string | null | undefined> {
  const result = await claimOrgWebLoginResult(db, config, identity);
  if (result.status === "unmatched") return undefined;
  return result.status === "matched" ? result.username : null;
}
