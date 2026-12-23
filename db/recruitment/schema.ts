/** Runtime requests verify migrations; they never recreate global indexes or backfill tenantless rows. */
export async function ensureRecruitmentSchema(database: D1Database) {
  await database.prepare("SELECT account_group_id FROM recruitment_requisitions LIMIT 0").all();
  return database;
}
