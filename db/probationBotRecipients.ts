import {
  feishuDirectoryIdentity,
  feishuPersonIdPatterns,
  type FeishuConfig,
  type FeishuPersonId,
  type FeishuStableIdentity,
} from "../lib/server/feishuClient";
import { liveOrgBinding } from "./feishuLoginOrg";

export type BotApp = Omit<FeishuConfig, "appSecret"> & { appSecret?: string };
export type IdentityApps = {
  bot: BotApp;
  web: FeishuConfig | null;
  sender: FeishuConfig | null;
  otherAppId: string;
};
type Predicate = { sql: string; args: string[] };
type Source = {
  kind: "oauth" | "legacy" | "org";
  user_id: string;
  binding_id: string;
  app_id: string;
  open_id: string;
  union_id: string;
  tenant_user_id: string;
};
type Evidence = FeishuStableIdentity & { openIds: Map<string, string> };

/** The opaque open ID belongs only to the app named on each row. */
export function probationIdentitySources({
  bot,
  web,
  otherAppId,
}: IdentityApps): Predicate {
  return {
    sql: `WITH app(g,tenant,sender,web,other) AS (VALUES(?,?,?,?,?))
      SELECT 'oauth' AS kind,f.user_id,f.id AS binding_id,f.app_id,f.open_id,
        CASE WHEN f.verified_binding_id=f.id THEN f.verified_user_id ELSE '' END AS tenant_user_id,
        CASE WHEN f.verified_binding_id=f.id THEN f.verified_union_id ELSE '' END AS union_id
      FROM feishu_bindings f,app WHERE f.account_group_id=app.g AND f.tenant_key=app.tenant AND f.enabled=1 AND f.app_id IN (app.sender,app.other)
      AND NOT EXISTS(SELECT 1 FROM probation_org_accounts a WHERE a.account_group_id=f.account_group_id AND a.user_id=f.user_id)
      UNION ALL SELECT 'legacy',l.user_id,l.binding_id,l.app_id,l.open_id,'','' FROM probation_bot_bindings l,app
      WHERE l.account_group_id=app.g AND l.tenant_key=app.tenant AND l.app_id=app.sender AND l.open_id IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM probation_org_accounts a WHERE a.account_group_id=l.account_group_id AND a.user_id=l.user_id)
      AND NOT EXISTS(SELECT 1 FROM feishu_bindings f WHERE f.account_group_id=l.account_group_id AND f.user_id=l.user_id
       AND f.tenant_key=l.tenant_key AND f.app_id IN (app.sender,app.other)
       AND (f.enabled=0 OR (f.app_id=l.app_id AND f.open_id<>l.open_id)
         OR (f.app_id<>l.app_id AND f.verified_binding_id=f.id AND (f.verified_union_id<>'' OR f.verified_user_id<>''))))
      UNION ALL SELECT 'org',a.user_id,a.binding_id,
        CASE WHEN a.hr_app=app.sender THEN a.hr_app ELSE f.app_id END,
        CASE WHEN a.hr_app=app.sender THEN a.hr_open_id ELSE f.open_id END,f.verified_user_id,a.union_id
      FROM probation_org_accounts a JOIN feishu_bindings f ON ${liveOrgBinding} CROSS JOIN app
      WHERE a.account_group_id=app.g AND a.tenant_key=app.tenant
        AND (a.web_app=app.sender OR (a.hr_app=app.sender AND (app.web='' OR a.web_app=app.web)))`,
    args: [bot.groupId, bot.tenantKey, bot.appId, web?.appId ?? "", otherAppId],
  };
}

function stableAddress({
  unionId,
  userId,
}: FeishuStableIdentity): FeishuPersonId | null {
  if (unionId && feishuPersonIdPatterns.union_id.test(unionId))
    return { type: "union_id", id: unionId };
  if (userId && feishuPersonIdPatterns.user_id.test(userId))
    return { type: "user_id", id: userId };
  return null;
}
function extend(
  evidence: Evidence,
  appId: string,
  profile: FeishuStableIdentity & { openId: string },
): Evidence | null {
  const recorded = evidence.openIds.get(appId);
  if (
    (recorded && recorded !== profile.openId) ||
    (evidence.userId && profile.userId && evidence.userId !== profile.userId) ||
    (evidence.unionId &&
      profile.unionId &&
      evidence.unionId !== profile.unionId)
  )
    return null;
  return {
    openIds: new Map(evidence.openIds).set(appId, profile.openId),
    userId: profile.userId || evidence.userId,
    unionId: profile.unionId || evidence.unionId,
  };
}
function compare(evidence: Evidence, conflict = false): Predicate {
  const sql: string[] = [],
    args: string[] = [];
  for (const [app, id] of evidence.openIds) {
    sql.push(
      conflict
        ? "(s.app_id=? AND s.open_id<>?)"
        : "(s.app_id=? AND s.open_id=?)",
    );
    args.push(app, id);
  }
  for (const [field, id] of [
    ["s.tenant_user_id", evidence.userId],
    ["s.union_id", evidence.unionId],
  ] as const) {
    if (!id) continue;
    sql.push(conflict ? `(${field}<>'' AND ${field}<>?)` : `${field}=?`);
    args.push(id);
  }
  return { sql: sql.join(" OR ") || "0", args };
}
function proofFor(
  apps: IdentityApps,
  row: Source,
  evidence: Evidence,
): Predicate {
  const sources = probationIdentitySources(apps),
    same = compare(evidence),
    different = compare(evidence, true);
  return {
    sql: `WITH sources AS (${sources.sql}) SELECT 1 FROM sources chosen
      WHERE chosen.kind=? AND chosen.user_id=? AND chosen.binding_id=? AND chosen.app_id=?
      AND chosen.open_id=? AND chosen.tenant_user_id=? AND chosen.union_id=?
      AND NOT EXISTS(SELECT 1 FROM sources s WHERE (s.user_id<>? AND (${same.sql})) OR (s.user_id=? AND (${different.sql})))
      AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?)`,
    args: [
      ...sources.args,
      row.kind,
      row.user_id,
      row.binding_id,
      row.app_id,
      row.open_id,
      row.tenant_user_id,
      row.union_id,
      row.user_id,
      ...same.args,
      row.user_id,
      ...different.args,
      apps.bot.groupId,
    ],
  };
}
async function checked(
  db: D1Database,
  apps: IdentityApps,
  row: Source,
  evidence: Evidence,
  destination: FeishuPersonId,
) {
  const proof = proofFor(apps, row, evidence);
  if (
    !(await db
      .prepare(proof.sql)
      .bind(...proof.args)
      .first())
  )
    return null;
  const bindingId =
    row.kind === "legacy"
      ? row.binding_id
      : JSON.stringify([
          row.kind,
          row.binding_id,
          destination.type,
          destination.id,
        ]);
  return { userId: row.user_id, destination, bindingId, proof };
}

export async function recipientForUser(
  db: D1Database,
  apps: IdentityApps,
  userId: string,
  signal?: AbortSignal,
) {
  const sources = probationIdentitySources(apps);
  const { results } = await db
    .prepare(
      `SELECT * FROM (${sources.sql}) WHERE user_id=? ORDER BY kind DESC`,
    )
    .bind(...sources.args, userId)
    .all<Source>();
  if (!results.length) return null;
  const row = results[0];
  if (!feishuPersonIdPatterns.open_id.test(row.open_id)) return null;
  let evidence: Evidence = {
    openIds: new Map([[row.app_id, row.open_id]]),
    unionId: row.union_id,
    userId: row.tenant_user_id,
  };
  if (row.app_id === apps.bot.appId)
    return checked(db, apps, row, evidence, {
      type: "open_id",
      id: row.open_id,
    });

  const stable = stableAddress(evidence);
  if (stable) {
    const target = apps.sender
      ? await feishuDirectoryIdentity(apps.sender, stable, signal)
      : undefined;
    if (target === null) return null;
    if (target) {
      const full = extend(evidence, apps.bot.appId, target);
      if (!full) return null;
      return checked(db, apps, row, full, { type: "open_id", id: target.openId });
    }
    return checked(db, apps, row, evidence, stable);
  }
  if (!apps.web || !apps.sender || row.app_id !== apps.web.appId) return null;
  // Only the issuing app can look up an open ID from an older OAuth binding.
  const source = await feishuDirectoryIdentity(
    apps.web, { type: "open_id", id: row.open_id }, signal,
  );
  if (source) {
    const full = extend(evidence, apps.web.appId, source);
    if (!full) return null;
    evidence = full;
  }
  const key = stableAddress(evidence);
  if (key) {
    const target = await feishuDirectoryIdentity(apps.sender, key, signal);
    const full = target && extend(evidence, apps.sender.appId, target);
    return full && target
      ? checked(db, apps, row, full, { type: "open_id", id: target.openId })
      : null;
  }
  // A previously confirmed private-chat pair is independently scoped to this bot.
  const legacy = results.find(
    (r) =>
      r.kind === "legacy" && feishuPersonIdPatterns.open_id.test(r.open_id),
  );
  const full =
    legacy && extend(evidence, apps.bot.appId, { openId: legacy.open_id });
  return legacy && full
    ? checked(db, apps, legacy, full, { type: "open_id", id: legacy.open_id })
    : null;
}

export async function userForSender(
  db: D1Database,
  apps: IdentityApps,
  openId: string,
  sender: FeishuStableIdentity,
) {
  if (!feishuPersonIdPatterns.open_id.test(openId)) return null;
  const source = probationIdentitySources(apps);
  const rowsFor = async (evidence: Evidence) => {
    const matches = compare(evidence);
    const { results } = await db
      .prepare(
        `SELECT * FROM (${source.sql}) s WHERE ${matches.sql} ORDER BY kind DESC LIMIT 3`,
      )
      .bind(...source.args, ...matches.args)
      .all<Source>();
    return results;
  };
  let evidence: Evidence = {
    openIds: new Map([[apps.bot.appId, openId]]),
    ...sender,
  };
  let rows = await rowsFor(evidence);
  // A sender with only an open ID can corroborate a different app's binding through the sender's own directory.
  const crossApp = apps.web && apps.web.appId !== apps.bot.appId;
  if (apps.sender && !rows.some(r => r.app_id === apps.bot.appId)) {
    if (!rows.length && !await db.prepare(`SELECT 1 FROM (${source.sql}) s WHERE s.app_id<>? LIMIT 1`)
      .bind(...source.args, apps.bot.appId).first()) return null;
    const person = await feishuDirectoryIdentity(apps.sender, {
      type: "open_id",
      id: openId,
    });
    if (person === null) return null;
    if (person) {
      const verified = extend(evidence, apps.bot.appId, person);
      if (!verified) return null;
      evidence = verified;
      rows = await rowsFor(evidence);
    }
  }
  if (!rows.length && apps.web && crossApp) {
    const key = stableAddress(evidence);
    const web = key && (await feishuDirectoryIdentity(apps.web, key));
    const withWeb = web && extend(evidence, apps.web.appId, web);
    if (!withWeb) return null;
    evidence = withWeb;
    rows = await rowsFor(evidence);
  }
  if (!rows.length || rows.some((r) => r.user_id !== rows[0].user_id))
    return null;
  return checked(db, apps, rows[0], evidence, { type: "open_id", id: openId });
}
