import { expectedHttpError } from '../lib/server/httpErrors';
import type { TenantScope } from './accountGroupTypes';
import { checkLibraryTransition, libraryCommand, requireRoleLibraryAccess } from './roleLibrary';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export type RoleJd = {
  id: string; orgPositionId: string | null; recruitmentPositionId: string | null; title: string; content: string;
  version: number; revision: number; status: 'draft' | 'published' | 'retired'; updatedAt: string;
};
type Filters = { orgPositionId?: string; recruitmentPositionId?: string; id?: string; status?: string };
const columns = 'id,org_position_id AS orgPositionId,recruitment_position_id AS recruitmentPositionId,title,content,version,revision,status,updated_at AS updatedAt';

export async function listRoleJds(db: D1Database, scope: TenantScope, filters: Filters = {}) {
  await requireRoleLibraryAccess(db, scope);
  const where = ['account_group_id=?'];
  const args = [scope.accountGroupId];
  for (const [col, value] of [['org_position_id', filters.orgPositionId], ['recruitment_position_id', filters.recruitmentPositionId], ['id', filters.id], ['status', filters.status]]) {
    if (value !== undefined) { where.push(col + '=?'); args.push(value); }
  }
  return (await db.prepare(`SELECT ${columns} FROM role_jd_versions WHERE ${where.join(' AND ')} ORDER BY updated_at DESC,id`).bind(...args).all<RoleJd>()).results;
}

export async function getRoleJd(db: D1Database, scope: TenantScope, id: string) {
  const [row] = await listRoleJds(db, scope, { id });
  if (!row) throw expectedHttpError('resource_not_found');
  return row;
}

export async function upsertRoleJd(db: D1Database, scope: TenantScope, input: Record<string, unknown>) {
  await requireRoleLibraryAccess(db, scope);
  const { action, id, revision } = libraryCommand(input);
  const current = id ? (await listRoleJds(db, scope, { id }))[0] : undefined;
  if (revision !== (current?.revision ?? 0)) throw expectedHttpError('state_conflict');
  checkLibraryTransition(action, current?.status);
  const newVersion = action === 'createVersion';
  const jdId = newVersion || !id ? 'JD-' + crypto.randomUUID() : id;
  const next: RoleJd = {
    orgPositionId: null, recruitmentPositionId: null, ...current,
    id: jdId, title: current?.title ?? '', content: current?.content ?? '',
    status: action === 'publish' ? 'published' : action === 'archive' ? 'retired' : 'draft',
    version: current?.version ?? 1, revision: newVersion ? 1 : revision + 1, updatedAt: new Date().toISOString(),
  };
  if (action === 'save') {
    for (const field of ['orgPositionId', 'recruitmentPositionId'] as const) {
      if (Object.hasOwn(input, field)) {
        const value = input[field];
        if (value !== null && typeof value !== 'string') throw expectedHttpError('invalid_request');
        next[field] = value?.trim() || null;
      }
    }
    for (const field of ['title', 'content'] as const) {
      if (Object.hasOwn(input, field)) {
        if (typeof input[field] !== 'string') throw expectedHttpError('invalid_request');
        next[field] = input[field].trim();
      }
    }
  }
  if (!next.title || !next.content || (!next.orgPositionId && !next.recruitmentPositionId)) throw expectedHttpError('invalid_request');
  const group = scope.accountGroupId;
  const checks = [tenantTransactionCheck(db, 'coalesce((SELECT revision FROM role_jd_versions WHERE account_group_id=? AND id=?),0)=?', group, id ?? jdId, revision)];
  if (next.orgPositionId) checks.push(tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM forge_organization_options WHERE account_group_id=? AND id=? AND kind='position' AND status='active')", group, next.orgPositionId));
  if (next.recruitmentPositionId) checks.push(tenantTransactionCheck(db, 'EXISTS(SELECT 1 FROM recruitment_positions WHERE account_group_id=? AND id=?)', group, next.recruitmentPositionId));
  const statements: D1PreparedStatement[] = [];
  if (newVersion) {
    const versions = 'SELECT coalesce(max(version),0) AS maximum FROM role_jd_versions WHERE account_group_id=? AND org_position_id IS ? AND recruitment_position_id IS ?';
    const args = [group, next.orgPositionId, next.recruitmentPositionId];
    const maximum = await db.prepare(versions).bind(...args).first<number>('maximum');
    next.version = Number(maximum) + 1;
    checks.push(tenantTransactionCheck(db, '(' + versions + ')=?', ...args, maximum));
    statements.push(db.prepare('UPDATE role_jd_versions SET revision=revision+1 WHERE account_group_id=? AND id=?').bind(group, id));
  }
  statements.push(db.prepare(`INSERT INTO role_jd_versions(account_group_id,id,org_position_id,recruitment_position_id,title,content,version,revision,status,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_group_id,id) DO UPDATE SET
    org_position_id=excluded.org_position_id,recruitment_position_id=excluded.recruitment_position_id,
    title=excluded.title,content=excluded.content,revision=excluded.revision,status=excluded.status,updated_at=excluded.updated_at`)
    .bind(group, jdId, next.orgPositionId, next.recruitmentPositionId, next.title, next.content, next.version, next.revision, next.status, next.updatedAt));
  await runTenantTransaction(db, scope, statements, { checks });
  return next;
}

