import { TENANT_TABLES, EXAMPLE_GROUP_ID } from "./tenantTables";

export type BackfillVerification = Readonly<{
  accountGroupId: string;
  valid: boolean;
  tables: { table: string; rows: number; missing: number; invalid: number }[];
}>;

// Read-only verification. A later missing group must never be adopted implicitly.
export async function verifyExampleTenantBackfill(database: D1Database): Promise<BackfillVerification> {
  const tables: BackfillVerification["tables"] = [];
  for (const table of TENANT_TABLES) {
    const counts = await database.prepare(`SELECT count(*) AS rows,
      coalesce(sum(CASE WHEN t.account_group_id IS NULL OR t.account_group_id='' THEN 1 ELSE 0 END),0) AS missing,
      coalesce(sum(CASE WHEN t.account_group_id IS NOT NULL AND t.account_group_id<>''
        AND NOT EXISTS(SELECT 1 FROM account_groups g WHERE g.id=t.account_group_id) THEN 1 ELSE 0 END),0) AS invalid
      FROM "${table}" t`).first<{ rows: number; missing: number; invalid: number }>();
    if (!counts) throw new Error(`Account group verification failed for ${table}`);
    tables.push({ table, ...counts });
  }
  return { accountGroupId: EXAMPLE_GROUP_ID, valid: tables.every(({ missing, invalid }) => !missing && !invalid), tables };
}
