import { QUALIFICATION_SHARED_WORKSPACE_KEY } from "../lib/qualificationRoleStandard";
import type { QualificationStandard } from "../app/qualification/types";
import type { TenantScope } from "./accountGroupTypes";
import { ensureOrgPosition, qualificationOrgFields } from "./orgPositionBridge";
import { sharedQualificationWorkspace } from "./qualification/workspace";
import { readStoredStandards, standardWriteStatements, type LibraryStandard } from "./roleStandardStorage";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";

export async function findPublishedStandardForMap(db: D1Database, group: string, id: string): Promise<LibraryStandard | undefined> {
  const [stored] = await readStoredStandards(db, group, { id });
  if (stored) return stored.status === "published" ? stored : undefined;
  const rows = await db.prepare(`SELECT s.value FROM qualification_workspaces w,json_each(w.payload,'$.standards') s
    WHERE w.account_group_id=? AND w.username=? AND json_extract(s.value,'$.id')=? AND json_extract(s.value,'$.status')='published'`)
    .bind(group, QUALIFICATION_SHARED_WORKSPACE_KEY, id).all<{ value: string }>();
  if (rows.results.length !== 1) return undefined;
  return { ...JSON.parse(rows.results[0].value) as QualificationStandard, revision: 0 };
}

export async function bindPublishedStandardOrganization(db: D1Database, scope: TenantScope, standard: LibraryStandard) {
  const now = new Date().toISOString();
  const org = await ensureOrgPosition(db, scope, {
    ...standard, orgPositionId: standard.positionId, title: standard.position, fallbackFamily: standard.jobFamily,
  }, now);
  const fields = qualificationOrgFields(org);
  if (standard.revision && Object.entries(fields).every(([key, value]) => standard[key as keyof typeof fields] === value)) return fields;
  const group = scope.accountGroupId;
  const { revision, ...source } = standard;
  const aligned = { ...source, ...fields, attachments: source.attachments ?? [], updatedAt: source.updatedAt || now };
  await sharedQualificationWorkspace(db, scope);
  const writeStandard = revision
    ? [db.prepare(`UPDATE role_standards SET org_position_id=?,center_id=?,center_name=?,department_id=?,department_name=?,revision=revision+1
      WHERE account_group_id=? AND id=? AND revision=? AND status='published'`)
      .bind(fields.positionId, fields.centerId, fields.centerName, fields.departmentId, fields.departmentName, group, standard.id, revision)]
    : standardWriteStatements(db, group, [aligned]);
  const check = revision
    ? tenantTransactionCheck(db, "EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=? AND id=? AND revision=? AND status='published')", group, standard.id, revision)
    : tenantTransactionCheck(db, `NOT EXISTS(SELECT 1 FROM role_standards WHERE account_group_id=?1 AND id=?2)
      AND EXISTS(SELECT 1 FROM qualification_workspaces w,json_each(w.payload,'$.standards') s
        WHERE w.account_group_id=?1 AND w.username=?3 AND json(s.value)=json(?4))`,
      group, standard.id, QUALIFICATION_SHARED_WORKSPACE_KEY, JSON.stringify(source));
  await runTenantTransaction(db, scope, [
    ...writeStandard,
    db.prepare(`UPDATE qualification_workspaces SET version=version+1,updated_at=?,payload=json_set(payload,'$.version',version+1,
      '$.standards',json((SELECT json_group_array(json(value)) FROM (
        SELECT CASE WHEN json_extract(s.value,'$.id')=?2 THEN json_patch(s.value,?3) ELSE s.value END value
        FROM json_each(payload,'$.standards') s
        UNION ALL SELECT ?4 WHERE NOT EXISTS(SELECT 1 FROM json_each(payload,'$.standards') s WHERE json_extract(s.value,'$.id')=?2)
      )))) WHERE account_group_id=?5 AND username=?6`)
      .bind(now, standard.id, JSON.stringify(fields), JSON.stringify(aligned), group, QUALIFICATION_SHARED_WORKSPACE_KEY),
  ], { requiredChanges: revision ? [0, writeStandard.length] : [writeStandard.length], checks: [check] });
  return fields;
}
