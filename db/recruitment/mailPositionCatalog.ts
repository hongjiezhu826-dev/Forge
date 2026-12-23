import type { TenantScope } from "../accountGroupTypes";
import { tenantTransactionCheck } from "../tenantTransactions";
import { applicationBodyFromReason, mailIntentConflict, matchMailPosition, normalizePositionTitle, recruitmentMailPositionIntent, type MailPosition } from "./mailPositionIntent";

export type CatalogPosition = MailPosition & {version:number};
const available = "FROM recruitment_positions WHERE account_group_id=?1 AND deleted_at='' AND status IN ('active','paused')";

export async function mailPositionCatalog(db: D1Database, scope: TenantScope) {
  const rows = await db.prepare("SELECT id,title,status,version,business_unit,department,summary,profile_payload " + available)
    .bind(scope.accountGroupId).all<CatalogPosition>();
  return rows.results || [];
}

export function mailCatalogCheck(db: D1Database, scope: TenantScope, catalog: CatalogPosition[]) {
  const current = "SELECT id,title,status,version " + available;
  const prior = "SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?2)";
  return tenantTransactionCheck(db, `NOT EXISTS(${current} EXCEPT ${prior}) AND NOT EXISTS(${prior} EXCEPT ${current})`,
    scope.accountGroupId, JSON.stringify(catalog.map(p => [p.id,p.title,p.status,p.version])));
}

export function assessCatalogPosition(catalog: CatalogPosition[], subject: string, body: string, filename: string) {
  const match = matchMailPosition(catalog, subject, body, filename);
  const intent = recruitmentMailPositionIntent(subject, body, filename);
  // The mail body is not kept in the inbox. Retain its explicit application field when a qualifier or a missing job matters on replay.
  if (intent?.source === "body" && (!match.position || intent.title !== normalizePositionTitle(match.position.title))) {
    return { ...match, reason: "邮件正文投递岗位「" + intent.title + "」。" + match.reason };
  }
  return match;
}

export function assessStoredMailPosition(catalog: CatalogPosition[], subject: string, filename: string, reason: string, suggestedIds: string[]) {
  if (reason === mailIntentConflict) return { position: undefined, reason };
  const match = assessCatalogPosition(catalog, subject, applicationBodyFromReason(reason), filename);
  if (!reason.trim() && match.position && suggestedIds.some(id => id && id !== match.position?.id)) {
    return { position: undefined, reason: "历史邮件留有不同岗位线索，请核对原邮件。" };
  }
  return match;
}

export async function evaluateIncomingPosition(db: D1Database, scope: TenantScope, subject: string, body: string, filename: string) {
  const catalog = await mailPositionCatalog(db, scope);
  return { ...assessCatalogPosition(catalog, subject, body, filename), catalog };
}
