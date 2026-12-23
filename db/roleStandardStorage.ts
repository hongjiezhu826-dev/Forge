import type { QualificationLevel, QualificationStandard, Requirement } from '../app/qualification/types';
import { QUALIFICATION_SHARED_WORKSPACE_KEY } from '../lib/qualificationRoleStandard';
import { runTenantTransaction, tenantTransactionCheck } from './tenantTransactions';
import { markSkillsForStandardUpgrade } from './talentDevelopment/skills';

export type LibraryStandard = QualificationStandard & { revision: number };
export type StandardFilters = { orgPositionId?: string; status?: string; id?: string; ids?: string[] };
type Row = Record<string, string | number | null>;

/** SQL column names and the corresponding qualification workspace field names. */
export const standardFields = {
  id: 'id', org_position_id: 'positionId', center_id: 'centerId', center_name: 'centerName',
  department_id: 'departmentId', department_name: 'departmentName', owner_name: 'ownerName',
  job_family: 'jobFamily', position: 'position', sequence_code: 'sequenceCode', sequence_name: 'sequenceName',
  source_name: 'sourceName', source_note: 'sourceNote', version: 'version', status: 'status',
  attachments_json: 'attachments', updated_at: 'updatedAt',
};
export const levelFields = {
  level: 'level', summary: 'summary', title: 'title', decision_grade: 'decisionGrade', decision_scope: 'decisionScope',
  qualification_code: 'qualificationCode', qualification_name: 'qualificationName', applicable_job_levels_json: 'applicableJobLevels',
};
export const criterionFields = {
  id: 'id', draft_group_id: 'draftGroupId', category: 'category', group_code: 'groupCode', dimension: 'dimension',
  code: 'code', name: 'name', description: 'description', evidence: 'evidence',
};

function extract(alias: string, fields: Record<string, string>) {
  return Object.values(fields).map(key => `json_extract(${alias}.value,'$.${key}')`).join(',');
}

/** A bounded statement count even for standards with hundreds of criteria. */
export function standardWriteStatements(db: D1Database, group: string, standards: QualificationStandard[]) {
  if (!standards.length) return [];
  const source = JSON.stringify(standards);
  const columns = Object.keys(standardFields);
  return [
    ...(standards.some(s => s.status === 'published') ? [markSkillsForStandardUpgrade(db, group, source)] : []),
    db.prepare(`INSERT INTO role_standards(account_group_id,${columns})
      SELECT ?,${extract('s', standardFields)} FROM json_each(?) s WHERE 1
      ON CONFLICT(account_group_id,id) DO UPDATE SET
      ${columns.slice(1).map(col => `${col}=excluded.${col}`).join(',')},revision=role_standards.revision+1`).bind(group, source),
    db.prepare(`DELETE FROM role_standard_levels WHERE account_group_id=? AND standard_id IN
      (SELECT json_extract(value,'$.id') FROM json_each(?))`).bind(group, source),
    db.prepare(`INSERT INTO role_standard_levels(account_group_id,standard_id,ordinal,${Object.keys(levelFields)})
      SELECT ?,json_extract(s.value,'$.id'),l.key,${extract('l', levelFields)}
      FROM json_each(?) s,json_each(s.value,'$.levels') l`).bind(group, source),
    db.prepare(`INSERT INTO role_standard_criteria(account_group_id,standard_id,level_ordinal,ordinal,${Object.keys(criterionFields)})
      SELECT ?,json_extract(s.value,'$.id'),l.key,c.key,${extract('c', criterionFields)}
      FROM json_each(?) s,json_each(s.value,'$.levels') l,json_each(l.value,'$.requirements') c`).bind(group, source),
  ];
}

function fromColumns(row: Row, fields: Record<string, string>) {
  return Object.fromEntries(Object.entries(fields).filter(([column]) => row[column] != null)
    .map(([column, key]) => [key, column.endsWith('_json') ? JSON.parse(String(row[column])) : row[column]]));
}

export async function readStoredStandards(db: D1Database, group: string, filters: StandardFilters = {}): Promise<LibraryStandard[]> {
  const where = ['s.account_group_id=?'];
  const args = [group];
  for (const [column, value] of [['s.org_position_id', filters.orgPositionId], ['s.status', filters.status], ['s.id', filters.id]]) {
    if (value !== undefined) { where.push(column + '=?'); args.push(value); }
  }
  if (filters.ids) {
    where.push('s.id IN (SELECT value FROM json_each(?))');
    args.push(JSON.stringify(filters.ids));
  }
  const predicate = where.join(' AND ');
  const [parents, levels, criteria] = await db.batch<Row>([
    db.prepare('SELECT s.* FROM role_standards s WHERE ' + predicate + ' ORDER BY s.updated_at DESC,s.id DESC').bind(...args),
    db.prepare(`SELECT l.* FROM role_standard_levels l JOIN role_standards s ON s.account_group_id=l.account_group_id AND s.id=l.standard_id
      WHERE ${predicate} ORDER BY l.standard_id,l.ordinal`).bind(...args),
    db.prepare(`SELECT c.* FROM role_standard_criteria c JOIN role_standards s ON s.account_group_id=c.account_group_id AND s.id=c.standard_id
      WHERE ${predicate} ORDER BY c.standard_id,c.level_ordinal,c.ordinal`).bind(...args),
  ]);
  const standards = new Map(parents.results.map(row => [String(row.id), {
    ...fromColumns(row, standardFields), revision: Number(row.revision), levels: [],
  } as unknown as LibraryStandard]));
  for (const row of levels.results) {
    standards.get(String(row.standard_id))!.levels.push({ ...fromColumns(row, levelFields), requirements: [] } as unknown as QualificationLevel);
  }
  for (const row of criteria.results) {
    standards.get(String(row.standard_id))!.levels[Number(row.level_ordinal)].requirements.push(fromColumns(row, criterionFields) as Requirement);
  }
  return [...standards.values()];
}


function fieldValues<T extends object>(value: T, fields: Record<string, string>) {
  return Object.values(fields).map(key => value[key as keyof T] ?? null);
}

function standardContent(standard: QualificationStandard) {
  return JSON.stringify([fieldValues(standard, standardFields), standard.levels.map(level => [
    fieldValues(level, levelFields), level.requirements.map(criterion => fieldValues(criterion, criterionFields)),
  ])]);
}

/** Reconcile published and draft source records. Concurrent changes roll back that tenant's complete batch. */
export async function backfillRoleStandards(db: D1Database) {
  const groups = await db.prepare(`SELECT w.account_group_id FROM qualification_workspaces w JOIN account_groups g ON g.id=w.account_group_id
    WHERE w.username=? AND g.status='active' AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=g.id)
    ORDER BY w.account_group_id`)
    .bind(QUALIFICATION_SHARED_WORKSPACE_KEY).all<{ account_group_id: string }>();
  let inserted = 0, updated = 0;
  for (const { account_group_id: group } of groups.results) {
    const row = await db.prepare(`SELECT payload,version,updated_at FROM qualification_workspaces WHERE account_group_id=? AND username=?`)
      .bind(group, QUALIFICATION_SHARED_WORKSPACE_KEY).first<{ payload: string; version: number; updated_at: string }>();
    if (!row) continue;
    const stored = await readStoredStandards(db, group);
    const existing = new Map(stored.map(s => [s.id, s]));
    const { standards } = JSON.parse(row.payload) as { standards: QualificationStandard[] };
    const changed = standards.map(s => ({ ...s, updatedAt: s.updatedAt ?? row.updated_at, attachments: s.attachments ?? [] })).filter(s => {
      const current = existing.get(s.id);
      return !current || standardContent(current) !== standardContent(s);
    });
    if (!changed.length) continue;
    const expected = changed.map(s => ({ id: s.id, revision: existing.get(s.id)?.revision ?? 0 }));
    const checks = [
      tenantTransactionCheck(db, `EXISTS(SELECT 1 FROM qualification_workspaces WHERE account_group_id=? AND username=? AND version=? AND payload=?)`,
        group, QUALIFICATION_SHARED_WORKSPACE_KEY, row.version, row.payload),
      tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM json_each(?) e LEFT JOIN role_standards s
        ON s.account_group_id=? AND s.id=json_extract(e.value,'$.id')
        WHERE coalesce(s.revision,0)<>json_extract(e.value,'$.revision'))`, JSON.stringify(expected), group),
    ];
    await runTenantTransaction(db, { accountGroupId: group, systemJob: 'role-standards-backfill' }, standardWriteStatements(db, group, changed), { checks });
    inserted += expected.filter(s => s.revision === 0).length;
    updated += expected.filter(s => s.revision > 0).length;
  }
  return { inserted, updated };
}
