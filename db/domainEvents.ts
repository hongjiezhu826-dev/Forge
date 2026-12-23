import { env } from "cloudflare:workers";
import { refreshSearchProjectionForGroupWithDb } from "./performanceFoundation";
import { refreshUserSummaryProjectionFromEventWithDb } from "./userSummaries";
import { tenantRequireChanges, tenantTransactionCheck } from "./tenantTransactions";

type EventCandidate = { account_group_id: string; id: string; event_id: string; available_at: string; attempts: number };

/** Derived consumers never execute business actions or manufacture an Owner session. */
export async function publishPendingDomainEvents(limit = 200) {
  const db = (env as { DB?: D1Database }).DB;
  if (!db) return 0;
  const due = new Date().toISOString();
  const rows = await db.prepare(`WITH eligible AS (
    SELECT outbox.account_group_id,outbox.id,outbox.event_id,outbox.available_at,outbox.attempts,outbox.created_at,
      ROW_NUMBER() OVER(PARTITION BY outbox.account_group_id ORDER BY outbox.created_at,outbox.id) AS ordinal
    FROM forge_event_outbox outbox JOIN account_groups groups ON groups.id=outbox.account_group_id AND groups.status='active'
    JOIN forge_activity_events source ON source.account_group_id=outbox.account_group_id AND source.id=outbox.event_id
      AND source.project_id=outbox.project_id AND source.entity_type=outbox.entity_type AND source.entity_id=outbox.entity_id
    WHERE outbox.status IN('pending','retry','published','processing') AND outbox.available_at<=?
  ) SELECT * FROM eligible ORDER BY ordinal,created_at,account_group_id,id LIMIT ?`)
    .bind(due, Number.isSafeInteger(limit) ? Math.max(1, Math.min(500, limit)) : 200).all<EventCandidate>();
  let processed = 0;
  for (const row of rows.results ?? []) {
    const leaseUntil = new Date(Date.now() + 60000).toISOString();
    const attempts = row.attempts + 1;
    const claimed = await db.prepare(`UPDATE forge_event_outbox SET status='processing',attempts=attempts+1,available_at=?
      WHERE account_group_id=? AND id=? AND attempts=? AND available_at=? AND status IN('pending','retry','published','processing')
        AND EXISTS(SELECT 1 FROM account_groups groups WHERE groups.id=forge_event_outbox.account_group_id AND groups.status='active')
        AND EXISTS(SELECT 1 FROM forge_activity_events source WHERE source.account_group_id=forge_event_outbox.account_group_id
          AND source.id=forge_event_outbox.event_id AND source.project_id=forge_event_outbox.project_id
          AND source.entity_type=forge_event_outbox.entity_type AND source.entity_id=forge_event_outbox.entity_id)
      RETURNING entity_type AS type,entity_id AS id`)
      .bind(leaseUntil, row.account_group_id, row.id, row.attempts, row.available_at).all<{ type: string; id: string }>();
    if (claimed.results.length !== 1) continue;
    const guard = `EXISTS(SELECT 1 FROM forge_event_outbox claim JOIN account_groups groups
      ON groups.id=claim.account_group_id AND groups.status='active'
      JOIN forge_activity_events source ON source.account_group_id=claim.account_group_id AND source.id=claim.event_id
        AND source.project_id=claim.project_id AND source.entity_type=claim.entity_type AND source.entity_id=claim.entity_id
      WHERE claim.account_group_id=? AND claim.id=? AND claim.event_id=? AND claim.status='processing' AND claim.available_at=? AND claim.attempts=?)`;
    const bindings = [row.account_group_id, row.id, row.event_id, leaseUntil, attempts];
    const now = new Date().toISOString();
    try {
      await db.batch([tenantTransactionCheck(db, guard, ...bindings), ...["search-projection", "user-summary"].flatMap((consumer) => [
        db.prepare(`INSERT INTO forge_event_deliveries(account_group_id,event_id,consumer,status,attempts,available_at,last_error,processed_at,updated_at)
          VALUES (?,?,?,'processing',1,?,'','',?) ON CONFLICT(account_group_id,event_id,consumer) DO UPDATE SET
          status='processing',attempts=forge_event_deliveries.attempts+1,available_at=excluded.available_at,updated_at=excluded.updated_at
          WHERE forge_event_deliveries.account_group_id=excluded.account_group_id`)
          .bind(row.account_group_id, row.event_id, consumer, leaseUntil, now), tenantRequireChanges(db),
      ])]);
      await refreshSearchProjectionForGroupWithDb(db, row.account_group_id, claimed.results[0]);
      await refreshUserSummaryProjectionFromEventWithDb(db, row.event_id, row.account_group_id);
      await db.batch([tenantTransactionCheck(db, guard, ...bindings),
        db.prepare(`UPDATE forge_event_deliveries SET status='processed',processed_at=?,updated_at=?,last_error=''
          WHERE account_group_id=? AND event_id=? AND consumer IN('search-projection','user-summary') AND status='processing' AND available_at=?`)
          .bind(now, now, row.account_group_id, row.event_id, leaseUntil), tenantRequireChanges(db, 2),
        db.prepare(`UPDATE forge_event_outbox SET status='processed',processed_at=? WHERE account_group_id=? AND id=?
          AND status='processing' AND available_at=? AND attempts=?`).bind(now, row.account_group_id, row.id, leaseUntil, attempts), tenantRequireChanges(db),
      ]);
      processed += 1;
    } catch {
      const status = attempts >= 5 ? "dead_letter" : "retry";
      const availableAt = new Date(Date.now() + Math.min(3600000, 2 ** Math.min(attempts, 8) * 15000)).toISOString();
      // If enterprise state or the claim changed, leave the task untouched for its current owner.
      await db.batch([
        db.prepare(`UPDATE forge_event_deliveries SET status=?,available_at=?,last_error='event_projection_failed',updated_at=?
          WHERE account_group_id=? AND event_id=? AND status='processing' AND available_at=? AND ${guard}`)
          .bind(status, availableAt, now, row.account_group_id, row.event_id, leaseUntil, ...bindings),
        db.prepare(`UPDATE forge_event_outbox SET status=?,available_at=? WHERE account_group_id=? AND id=? AND ${guard}`)
          .bind(status, availableAt, row.account_group_id, row.id, ...bindings),
      ]);
    }
  }
  return processed;
}
