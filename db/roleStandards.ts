import { requireRoleLibraryAccess, libraryCommand, checkLibraryTransition } from './roleLibrary';
import type { QualificationStandard } from '../app/qualification/types';
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from '../lib/qualificationRoleStandard';
import { expectedHttpError } from '../lib/server/httpErrors';
import type { TenantScope } from './accountGroupTypes';
import { activeOrgPosition, ensureOrgPosition, qualificationOrgFields } from './orgPositionBridge';
import { sharedQualificationWorkspace } from './qualification';
import { qualificationMaterialReferenceChecks, qualificationReferenceKeys } from './qualificationFiles';
import { readStoredStandards, standardFields, standardWriteStatements, type LibraryStandard, type StandardFilters } from './roleStandardStorage';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';

export { backfillRoleStandards } from './roleStandardStorage';
export type { LibraryStandard } from './roleStandardStorage';

export async function listRoleStandards(db: D1Database, scope: TenantScope, filters: StandardFilters = {}) {
  await requireRoleLibraryAccess(db, scope);
  return readStoredStandards(db, scope.accountGroupId, filters);
}

export async function getRoleStandard(db: D1Database, scope: TenantScope, id: string) {
  const [standard] = await listRoleStandards(db, scope, { id });
  if (!standard) throw expectedHttpError('resource_not_found');
  return standard;
}

function validateStandard(s: QualificationStandard) {
  const text = (v: unknown) => typeof v === 'string' && Boolean(v.trim());
  if (!text(s.position) || typeof s.jobFamily !== 'string' || !text(s.version) || !Array.isArray(s.attachments) || !Array.isArray(s.levels)
    || s.levels.some(l => !l || !text(l.level) || typeof l.summary !== 'string' || !Array.isArray(l.requirements)
      || (l.applicableJobLevels !== undefined && (!Array.isArray(l.applicableJobLevels) || !l.applicableJobLevels.every(text)))
      || l.requirements.some(c => !c || typeof c.description !== 'string' || typeof c.dimension !== 'string' || !text(c.id)))
    || s.attachments.some(a => !a || !text(a.name) || !text(a.id))
    || (s.status === 'published' && !s.levels.length)) throw expectedHttpError('invalid_request');
}

export async function upsertRoleStandard(db: D1Database, scope: TenantScope, input: Record<string, unknown>) {
  await requireRoleLibraryAccess(db, scope);
  const { action, id, revision } = libraryCommand(input);
  const current = id ? (await readStoredStandards(db, scope.accountGroupId, { id }))[0] : undefined;
  if (revision !== (current?.revision ?? 0)) throw expectedHttpError('state_conflict');
  checkLibraryTransition(action, current?.status);
  const group = scope.accountGroupId;
  const newVersion = action === 'createVersion';
  const standardId = newVersion || !id ? 'STD-' + crypto.randomUUID() : id;
  if (action === 'save' && Object.entries(standardFields).some(([column, key]) =>
    column !== 'attachments_json' && Object.hasOwn(input, key) && typeof input[key] !== 'string')) throw expectedHttpError('invalid_request');
  const values = Object.fromEntries(Object.values(standardFields).filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]]));
  if (action === 'save' && Object.hasOwn(input, 'levels')) values.levels = input.levels;
  const label = String(current?.version ?? 'V1.0');
  const standard: QualificationStandard = {
    jobFamily: '', attachments: [], levels: [], ...current, ...(action === 'save' ? values : {}),
    id: standardId, version: current?.version ?? String(values.version ?? 'V1.0'),
    status: action === 'publish' ? 'published' : action === 'archive' ? 'retired' : 'draft',
    updatedAt: new Date().toISOString(),
  } as QualificationStandard;
  // Revisions govern a single relational row and do not belong to the historical workspace format.
  delete (standard as Partial<LibraryStandard>).revision;
  const explicitOrg = Object.hasOwn(input, 'orgPositionId') && action === 'save';
  if (explicitOrg) {
    if (input.orgPositionId !== null && typeof input.orgPositionId !== 'string') throw expectedHttpError('invalid_request');
    standard.positionId = String(input.orgPositionId ?? '').trim() || undefined;
  }
  const org = standard.positionId ? await activeOrgPosition(db, group, standard.positionId) : null;
  if (explicitOrg && standard.positionId && !org) throw expectedHttpError('resource_not_found');
  if (org) standard.position = org.title;
  validateStandard(standard);
  if (action !== 'archive') {
    Object.assign(standard, qualificationOrgFields(await ensureOrgPosition(db, scope, {
      ...standard, orgPositionId: standard.positionId, title: standard.position, fallbackFamily: standard.jobFamily,
    }, standard.updatedAt)));
  }
  const checks = [tenantTransactionCheck(db, 'coalesce((SELECT revision FROM role_standards WHERE account_group_id=? AND id=?),0)=?', group, id ?? standardId, revision)];
  if (newVersion) {
    const match = /^V(\d+)\.(\d+)$/i.exec(label);
    const prefix = match ? 'V' + match[1] + '.' : label + '.';
    const versions = await db.prepare(`SELECT version FROM role_standards WHERE account_group_id=? AND org_position_id IS ? AND position=?`)
      .bind(group, standard.positionId ?? null, standard.position).all<{ version: string }>();
    const numbers = versions.results.filter(v => v.version.startsWith(prefix)).map(v => Number(v.version.slice(prefix.length))).filter(Number.isSafeInteger);
    standard.version = prefix + (Math.max(0, ...numbers) + 1);
    checks.push(tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=? AND org_position_id IS ? AND position=? AND version=?)`,
      group, standard.positionId ?? null, standard.position, standard.version));
  }
  if (action !== 'archive' && standard.positionId) {
    checks.push(tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM forge_organization_options WHERE account_group_id=? AND id=? AND kind='position' AND status='active' AND center_id=? AND department_id=?)`,
      group, standard.positionId, standard.centerId, standard.departmentId));
  }
  await sharedQualificationWorkspace(db, scope);
  if (!current && id) checks.push(tenantTransactionCheck(db, `NOT EXISTS(
    SELECT 1 FROM qualification_workspaces w,json_each(w.payload,'$.standards') s
    WHERE w.account_group_id=? AND w.username=? AND json_extract(s.value,'$.id')=?)`, group, QUALIFICATION_SHARED_WORKSPACE_KEY, id));
  const statements: D1PreparedStatement[] = standardWriteStatements(db, group, [standard]);
  if (newVersion) statements.unshift(db.prepare('UPDATE role_standards SET revision=revision+1 WHERE account_group_id=? AND id=?').bind(group, id));
  statements.push(db.prepare(`UPDATE qualification_workspaces SET payload=json_set(payload,'$.version',version+1,'$.standards',json((
      SELECT json_group_array(json(value)) FROM (SELECT ? AS value UNION ALL SELECT value FROM json_each(payload,'$.standards') WHERE json_extract(value,'$.id')<>?)
    ))),version=version+1,updated_at=? WHERE account_group_id=? AND username=?`)
    .bind(JSON.stringify(standard), standard.id, standard.updatedAt, group, QUALIFICATION_SHARED_WORKSPACE_KEY));
  await runTenantTransaction(db, scope, statements, { checks: [...checks, ...qualificationMaterialReferenceChecks(db, scope, qualificationReferenceKeys(standard))] });
  return { ...standard, revision: newVersion ? 1 : revision + 1 };
}
