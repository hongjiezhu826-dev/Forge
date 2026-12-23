import { revalidateTenantScope } from '../../app/auth/accountGroupContext';
import { feishuConfig } from '../../lib/server/feishuClient';
import { fetchFeishuDirectory, type FeishuDirectoryConfig, type FeishuDirectorySnapshot } from '../../lib/server/feishuDirectoryClient';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { hashMobilePhone, normalizeEnterpriseEmail } from '../../lib/server/botRosterContacts';
import type { TenantScope } from '../accountGroupTypes';
import { activeCaseManagers, activePeople } from '../probation/access';
import { probationBotSendConfig, type RosterApps } from '../probation/rosterDirectory';
import { liveOrgBinding } from '../probation/rosterReferences';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';
import { getIntegrationMapping } from './integrationMappings';
import { directoryGeneration } from './feishuDirectorySql';

const day = 86400;

function freshness(lastObservedAt: number | null) {
  const age = lastObservedAt === null ? null : Math.floor(Date.now() / 1000) - lastObservedAt;
  return { lastObservedAt, stale: age === null || age > 2 * day || age < -60,
    status: age === null ? 'missing' : age > 2 * day || age < -60 ? 'stale' : age > day ? 'warning' : 'fresh' } as const;
}

type PersonRow = {
  id: string; name: string; hrOpenId: string; unionId: string; tenantUserId: string; leaderId: string; departmentIdsJson: string;
  staffStatus: 'employed' | 'unknown' | 'blocked' | 'review'; phoneHash: string; enterpriseEmail: string; accountConflict: number;
};
type DepartmentRow = { id: string; parentId: string; name: string; leaderId: string };
type Binding = { userId: string; appId: string; openId: string; unionId: string; tenantUserId: string; active: number };

/** Only the watermark's complete generation is visible, including a successful empty scope. */
export async function readFeishuDirectorySnapshot(db: D1Database, groupId: string, apps?: RosterApps, accounts = activePeople) {
  const state = `SELECT s.* FROM probation_org_state s JOIN account_groups g ON g.id=s.account_group_id AND g.status='active'
    WHERE s.account_group_id=? AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)
    ${apps ? 'AND s.hr_app=? AND s.web_app=? AND s.tenant_key=?' : ''}`;
  const args = apps ? [groupId, apps.hrApp, apps.webApp, apps.tenant] : [groupId];
  const [watermark, departments, people, bindings] = await db.batch([
    db.prepare(state).bind(...args),
    db.prepare(`WITH s AS (${state}) SELECT d.id,d.parent_id AS parentId,d.name,d.leader_id AS leaderId
      FROM probation_org_departments d JOIN s ON s.account_group_id=d.account_group_id AND s.observed_at=d.observed_at AND s.observed_at<=unixepoch()+60
      ORDER BY d.sort_order,d.name,d.id`).bind(...args),
    db.prepare(`WITH s AS (${state}) SELECT p.id,p.name,p.hr_open_id AS hrOpenId,p.union_id AS unionId,p.tenant_user_id AS tenantUserId,
      p.leader_id AS leaderId,p.department_ids_json AS departmentIdsJson,p.staff_status AS staffStatus,
      p.phone_hash AS phoneHash,p.enterprise_email AS enterpriseEmail,
      EXISTS(SELECT 1 FROM probation_org_accounts a WHERE a.account_group_id=p.account_group_id AND a.person_id=p.id
        AND (a.hr_app<>p.hr_app OR a.web_app<>p.web_app OR a.tenant_key<>p.tenant_key OR a.hr_open_id<>p.hr_open_id
          OR a.union_id<>p.union_id OR NOT EXISTS(SELECT 1 FROM feishu_bindings f WHERE ${liveOrgBinding}))) AS accountConflict
      FROM probation_org_people p JOIN s ON ${directoryGeneration} AND s.observed_at<=unixepoch()+60 ORDER BY p.name,p.id`).bind(...args),
    db.prepare(`WITH s AS (${state}), users AS (${accounts})
      SELECT f.user_id AS userId,f.app_id AS appId,f.open_id AS openId,
        CASE WHEN f.verified_binding_id=f.id THEN f.verified_union_id ELSE '' END AS unionId,
        CASE WHEN f.verified_binding_id=f.id THEN f.verified_user_id ELSE '' END AS tenantUserId,
        (f.enabled=1 AND u.id IS NOT NULL) AS active FROM feishu_bindings f JOIN s ON s.account_group_id=f.account_group_id
        AND f.app_id IN(s.hr_app,s.web_app) AND f.tenant_key=s.tenant_key
        LEFT JOIN users u ON u.account_group_id=f.account_group_id AND u.id=f.user_id
      UNION ALL SELECT l.user_id,l.app_id,l.open_id,'','',u.id IS NOT NULL FROM probation_bot_bindings l
        JOIN s ON s.account_group_id=l.account_group_id AND l.app_id=s.hr_app AND l.tenant_key=s.tenant_key
        LEFT JOIN users u ON u.account_group_id=l.account_group_id AND u.id=l.user_id
        WHERE l.open_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM feishu_bindings f WHERE f.account_group_id=l.account_group_id AND f.user_id=l.user_id)`)
      .bind(...args),
  ]);
  const stamp = watermark.results[0] as { observed_at: number; hr_app: string } | undefined;
  const byIdentity = new Map<string, Binding[]>();
  for (const b of bindings.results as Binding[]) {
    for (const key of [b.appId === stamp?.hr_app && b.openId, b.unionId, b.tenantUserId && 'user:' + b.tenantUserId]) {
      if (key) byIdentity.set(key, [...(byIdentity.get(key) ?? []), b]);
    }
  }
  return {
    ...freshness(stamp?.observed_at ?? null),
    departments: departments.results as DepartmentRow[],
    people: (people.results as PersonRow[]).map(({ departmentIdsJson, accountConflict, ...p }) => {
      const matches = new Set([p.hrOpenId, p.unionId, 'user:' + p.tenantUserId].flatMap(key => byIdentity.get(key) ?? []));
      const [b] = matches;
      const valid = !accountConflict && matches.size < 2 && (b
        ? b.active && (b.appId !== stamp?.hr_app || b.openId === p.hrOpenId)
          && (!b.unionId || !p.unionId || b.unionId === p.unionId)
          && (!b.tenantUserId || !p.tenantUserId || b.tenantUserId === p.tenantUserId)
        : Boolean(p.unionId));
      return { ...p, departmentIds: JSON.parse(departmentIdsJson) as string[], eligible: Boolean(valid),
        localUserId: valid && b ? b.userId : null };
    }),
  };
}

export async function feishuHiringManagerId(db: D1Database, groupId: string, email: string, phone: string) {
  const normalizedEmail = normalizeEnterpriseEmail(email);
  const phoneHash = await hashMobilePhone(phone);
  if (!normalizedEmail && !phoneHash) return "";
  const snapshot = await readFeishuDirectorySnapshot(db, groupId);
  if (snapshot.stale) return "";
  const employees = snapshot.people.filter(person =>
    (normalizedEmail && person.enterpriseEmail === normalizedEmail) || (phoneHash && person.phoneHash === phoneHash));
  if (employees.length !== 1 || employees[0].staffStatus === "blocked") return "";
  const leader = snapshot.people.find(person => person.id === employees[0].leaderId && person.id !== employees[0].id
    && person.eligible && person.staffStatus !== "blocked" && person.staffStatus !== "review");
  return leader?.localUserId ?? "";
}

export async function listActiveDirectoryPeople(db: D1Database, scope: TenantScope, opts: { apps?: RosterApps; departmentId?: string } = {}) {
  await revalidateTenantScope(db, scope);
  const snapshot = await readFeishuDirectorySnapshot(db, scope.accountGroupId, opts.apps, activeCaseManagers);
  await revalidateTenantScope(db, scope);
  return { ...snapshot, people: snapshot.people.filter(p => p.eligible && p.staffStatus !== 'blocked' && p.staffStatus !== 'review'
    && (!opts.departmentId || p.departmentIds.includes(opts.departmentId))) };
}

const alertSource = 'feishu-directory-sync';
function alertStatements(db: D1Database, groupId: string) {
  const at = new Date().toISOString();
  const cutoff = Math.floor(Date.now() / 1000) - day;
  const recipients = `SELECT p.id,p.username,s.observed_at FROM (${activePeople}) p
    LEFT JOIN probation_org_state s ON s.account_group_id=p.account_group_id
    LEFT JOIN tenant_integration_mappings m ON m.account_group_id=p.account_group_id AND m.integration_key='feishu_directory_sync'
    WHERE p.account_group_id=? AND coalesce(s.observed_at,unixepoch(m.updated_at))<? AND p.role IN ('owner','site_admin','hrvp')`;
  return [
    db.prepare(`UPDATE forge_action_items SET status='completed',updated_at=?,version=version+1
      WHERE account_group_id=? AND source_type=? AND status<>'completed' AND NOT EXISTS(
        SELECT 1 FROM (${recipients}) r WHERE r.id=forge_action_items.source_id)`).bind(at,groupId,alertSource,groupId,cutoff),
    db.prepare(`INSERT INTO forge_action_items(account_group_id,id,source_type,source_id,created_by,assigned_to,item_type,
      title,detail,priority,metadata,created_at,updated_at)
      SELECT ?,?||':'||?||':'||id,?,id,'system',username,'task','检查飞书通讯录同步',
      '通讯录超过 24 小时未更新，请检查飞书连接及同步记录。','high',json_object('lastObservedAt',observed_at),?,?
      FROM (${recipients}) WHERE 1 ON CONFLICT(account_group_id,id) DO UPDATE SET assigned_to=excluded.assigned_to,
      status='pending',deleted_at='',snoozed_until='',metadata=excluded.metadata,updated_at=excluded.updated_at,version=version+1
      WHERE forge_action_items.status<>'pending' OR forge_action_items.deleted_at<>'' OR forge_action_items.metadata<>excluded.metadata
      OR forge_action_items.assigned_to<>excluded.assigned_to`)
      .bind(groupId,alertSource,groupId,alertSource,at,at,groupId,cutoff),
  ];
}
export async function getDirectoryFreshness(db: D1Database, groupId: string) {
  const stamp = await db.prepare(`SELECT s.observed_at FROM account_groups g
    LEFT JOIN probation_org_state s ON s.account_group_id=g.id WHERE g.id=? AND g.status='active'
    AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`)
    .bind(groupId).first<{ observed_at: number | null }>();
  if (!stamp) throw expectedHttpError('access_denied');
  return freshness(stamp.observed_at);
}
function reconcileAlerts(db: D1Database, groupId: string) {
  return runTenantTransaction(db, { accountGroupId:groupId, systemJob:'feishu-directory-sync' },alertStatements(db,groupId));
}
export async function refreshFeishuDirectoryAlerts(db: D1Database) {
  const groups = await db.prepare(`SELECT g.id FROM account_groups g WHERE g.status='active' AND g.id IN (
    SELECT account_group_id FROM probation_org_state UNION SELECT account_group_id FROM tenant_integration_mappings
    WHERE integration_key='feishu_directory_sync') AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)`)
    .all<{ id: string }>();
  for (const { id } of groups.results) await reconcileAlerts(db,id);
}

export async function upsertFeishuDirectorySnapshot(db: D1Database, groupId: string, snapshot: FeishuDirectorySnapshot) {
  const { observedAt, hrApp, webApp, tenantKey } = snapshot;
  if (!Number.isSafeInteger(observedAt) || observedAt < 1 || observedAt > Math.floor(Date.now()/1000)+60) throw expectedHttpError('invalid_request');
  const previous = await db.prepare('SELECT observed_at FROM probation_org_state WHERE account_group_id=?').bind(groupId).first<number>('observed_at');
  if (previous !== null && previous >= observedAt) return false;
  const people = JSON.stringify(snapshot.people);
  await runTenantTransaction(db, { accountGroupId: groupId, systemJob: 'feishu-directory-sync' }, [
    db.prepare(`DELETE FROM probation_org_people AS p WHERE account_group_id=? AND (id,hr_open_id,union_id,tenant_user_id) NOT IN
      (SELECT value->>'$.id',value->>'$.hrOpenId',value->>'$.unionId',value->>'$.tenantUserId' FROM json_each(?))`).bind(groupId,people),
    db.prepare('DELETE FROM probation_org_departments WHERE account_group_id=?').bind(groupId),
    db.prepare(`INSERT INTO probation_org_departments(account_group_id,id,parent_id,name,leader_id,sort_order,observed_at)
      SELECT ?,value->>'$.id',value->>'$.parentId',value->>'$.name',value->>'$.leaderId',value->>'$.sortOrder',? FROM json_each(?)`)
      .bind(groupId, observedAt, JSON.stringify(snapshot.departments)),
    db.prepare(`INSERT INTO probation_org_people(account_group_id,hr_app,web_app,tenant_key,observed_at,id,name,leader_id,hr_open_id,
      union_id,tenant_user_id,department_ids_json,status_visible,phone_hash,enterprise_email)
      SELECT ?,?,?,?,?,value->>'$.id',value->>'$.name',value->>'$.leaderId',value->>'$.hrOpenId',value->>'$.unionId',value->>'$.tenantUserId',
        value->'$.departmentIds',value->>'$.statusVisible',value->>'$.phoneHash',value->>'$.enterpriseEmail' FROM json_each(?) WHERE 1
      ON CONFLICT(account_group_id,id) DO UPDATE SET observed_at=excluded.observed_at,name=excluded.name,leader_id=excluded.leader_id,
        department_ids_json=excluded.department_ids_json,status_visible=excluded.status_visible,phone_hash=excluded.phone_hash,
        enterprise_email=excluded.enterprise_email,archive_source_id='',
        staff_status=CASE WHEN staff_status IN ('blocked','review') THEN staff_status ELSE 'unknown' END,
        staff_evidence=CASE WHEN staff_status IN ('blocked','review') THEN staff_evidence ELSE '' END`)
      .bind(groupId,hrApp,webApp,tenantKey,observedAt,people),
    // Contacts alone do not attest to HR roster status; the external verified publisher sets staff_observed_at.
    db.prepare(`INSERT INTO probation_org_state(account_group_id,hr_app,web_app,tenant_key,observed_at,staff_observed_at)
      VALUES(?,?,?,?,?,0) ON CONFLICT(account_group_id) DO UPDATE SET observed_at=excluded.observed_at,staff_observed_at=0`)
      .bind(groupId,hrApp,webApp,tenantKey,observedAt),
  ], { checks: [tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM probation_org_state WHERE account_group_id=?
    AND (observed_at>=? OR hr_app<>? OR web_app<>? OR tenant_key<>?))`,groupId,observedAt,hrApp,webApp,tenantKey)] });
  return true;
}

export function directorySyncConfig(): FeishuDirectoryConfig | null {
  const hr = probationBotSendConfig(), web = feishuConfig();
  if (!hr || !web || hr.groupId !== web.groupId || hr.tenantKey !== web.tenantKey) return null;
  return { ...hr, webApp: web.appId };
}
export async function syncFeishuOrganizationDirectory(db: D1Database, config: FeishuDirectoryConfig | null) {
  if (!config) return false;
  const { mapping } = await getIntegrationMapping(db, config.groupId, 'feishu_directory_sync');
  if ((mapping.hrApp && mapping.hrApp !== config.appId) || (mapping.webApp && mapping.webApp !== config.webApp)
    || (mapping.tenantKey && mapping.tenantKey !== config.tenantKey)) throw expectedHttpError('state_conflict');
  const health = await getDirectoryFreshness(db, config.groupId);
  if (health.status === 'fresh' && await db.prepare(`SELECT 1 FROM probation_org_state WHERE account_group_id=?
    AND observed_at=? AND staff_observed_at=observed_at`).bind(config.groupId,health.lastObservedAt).first()) return false;
  if (health.status !== 'fresh') await reconcileAlerts(db,config.groupId);
  const published = await upsertFeishuDirectorySnapshot(db, config.groupId, await fetchFeishuDirectory(config));
  await reconcileAlerts(db,config.groupId);
  return published;
}
