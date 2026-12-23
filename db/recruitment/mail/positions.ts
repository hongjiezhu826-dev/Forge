import type { TenantScope } from "../../accountGroupTypes";
import {
  mailAccess,
  mailConnectionId,
  mailConnectionCheck,
  mailInboxCheck,
  commitMailChange,
} from "../mailTenancy";
import { readInboxTalent, prepareRecruitmentInboxProjection } from "../repository/inbox";
import { mailIntentConflict } from "../mailPositionIntent";
import { assessStoredMailPosition, mailCatalogCheck, mailPositionCatalog } from "../mailPositionCatalog";
import { DomainError, expectedHttpError } from "../../../lib/server/httpErrors";
import { getD1, jsonArray } from "./shared";
import type { ConnectionRow, InboxRow } from "./types";

export async function findSuggestedJobs(db: D1Database, haystack: string, scope: TenantScope) {
  await mailAccess(db, scope.actorUsername, scope);
  const group = scope.accountGroupId;
  const result = await db.prepare(`SELECT p.id,p.title,p.summary FROM recruitment_positions p WHERE p.account_group_id=? AND p.deleted_at=''
    AND p.status IN ('active','paused') ORDER BY p.updated_at DESC`).bind(group).all<{ id: string; title: string; summary: string }>();
  const normalized = haystack.toLowerCase().replace(/\s+/g, "");
  return (result.results ?? []).filter((job) => {
    const title = job.title.toLowerCase().replace(/\s+/g, "");
    return title.length >= 2 && normalized.includes(title);
  }).map((job) => job.id);
}

export function pendingAutomaticPosition(row: InboxRow) {
  let links: unknown;
  try { links = JSON.parse(row.linked_job_ids); } catch { return false; }
  return ["needs_review","duplicate","approved","merged"].includes(row.status) && (row.job_decision || "pending") === "pending"
    && Array.isArray(links) && !links.length && row.job_reason !== mailIntentConflict;
}

export const mailPositionBatchSize = 6;

export async function reconcileRecruitmentMailPositions(username: string, requested: string[], context?: TenantScope | null, syncConnection?: ConnectionRow) {
  const ids = [...new Set(requested)];
  if (!ids.length || ids.length > mailPositionBatchSize || ids.some(id => !id || id.length > 200)) throw expectedHttpError("invalid_request");
  const db = getD1();
  if (!db) throw new DomainError({ code:"RECRUITMENT_MAIL_UNAVAILABLE",status:503,publicMessage:"招聘邮箱存储暂不可用。",reasonCode:"mail_storage_missing" });
  const scope = await mailAccess(db, username, context);
  const group = scope.accountGroupId;
  const connection = await mailConnectionId(db, scope);
  if (!connection) return {linked:0,deferred:[]};
  const [catalog, selection] = await Promise.all([
    mailPositionCatalog(db, scope),
    db.prepare("SELECT * FROM recruitment_mail_inbox WHERE account_group_id=? AND connection_id=? AND id IN (SELECT value FROM json_each(?))")
      .bind(group, connection, JSON.stringify(ids)).all<InboxRow>(),
  ]);
  let linked = 0;
  const deferred: { id: string; reason: string }[] = [];
  for (const item of selection.results || []) {
    if (!pendingAutomaticPosition(item)) continue;
    const match = assessStoredMailPosition(catalog, item.subject, item.file_name, item.job_reason, jsonArray(item.suggested_job_ids));
    if (!match.position) continue;
    const jobId = match.position.id;
    try {
      const updatedAt = new Date().toISOString();
      const statements = [db.prepare("UPDATE recruitment_mail_inbox SET linked_job_ids=?,job_decision='auto',job_reason=?,updated_at=? WHERE account_group_id=? AND connection_id=? AND id=? AND job_decision=? AND job_reason=? AND subject=? AND file_name=?")
        .bind(JSON.stringify([jobId]), match.reason, updatedAt, group, connection, item.id, item.job_decision, item.job_reason, item.subject, item.file_name)];
      const checks = [mailInboxCheck(db, scope, item,true), mailCatalogCheck(db, scope, catalog)];
      if (syncConnection) checks.push(mailConnectionCheck(db,scope,syncConnection));
      const required = [0];
      if (item.status === "approved" || item.status === "merged") {
        const target = await readInboxTalent(db,group,item.talent_record_id,item);
        if (!target || target.status === "archived") { deferred.push({ id:item.id, reason:"原人才档案已归档或不可用，请核对档案。" }); continue; }
        const talent={...target,linkedJobIds:[...new Set([...target.linkedJobIds,jobId])]};
        const projection = await prepareRecruitmentInboxProjection(db, {username, role:scope.effectiveRole, accountGroup:scope}, {
          sourceInboxId:item.id, talent, jobId, mode:"link", candidate:{name:talent.title},
        });
        checks.push(...projection.checks);
        const projectionStart = statements.length;
        statements.push(...projection.statements);
        required.push(...projection.requiredChanges.map(i => projectionStart + i));
      }
      await commitMailChange(db, scope, "mail_auto_link_position", item.id, statements, checks, required);
      linked++;
    } catch (error) {
      if (!(error instanceof DomainError) || error.status !== 409) throw error;
      const latest = await db.prepare("SELECT job_decision FROM recruitment_mail_inbox WHERE account_group_id=? AND connection_id=? AND id=?")
        .bind(group, connection, item.id).first<{job_decision:string}>();
      if (!latest || (latest.job_decision || "pending") !== "pending") continue;
      deferred.push({ id:item.id, reason:error.publicMessage || "记录已更新，请核对当前状态。" });
    }
  }
  return { linked, deferred };
}

export async function reviewedPosition(db: D1Database, scope: TenantScope, item: InboxRow, ids: string[], explicit: boolean) {
  const automatic = item.job_decision === "auto" && ids.length === 1 && jsonArray(item.linked_job_ids)[0] === ids[0];
  if (!automatic) return {
    decision: explicit ? (ids.length ? "manual" : "reserve") : item.job_decision || "pending",
    reason: explicit ? "审核时人工选择" : item.job_reason || "", checks: [] as D1PreparedStatement[],
  };
  const catalog = await mailPositionCatalog(db, scope);
  const current = assessStoredMailPosition(catalog, item.subject, item.file_name, item.job_reason, jsonArray(item.suggested_job_ids));
  if (current.position?.id !== ids[0]) throw new DomainError({code:"RECRUITMENT_AUTO_POSITION_CHANGED",status:409,
    publicMessage:"原自动关联岗位已变化，请重新选择岗位或人才储备。",reasonCode:"auto_position_changed"});
  return { decision:"auto", reason:item.job_reason, checks:[mailCatalogCheck(db,scope,catalog)] };
}
