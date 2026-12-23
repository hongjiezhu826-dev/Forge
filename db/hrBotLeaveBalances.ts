import { hasCapability } from "../app/auth/capabilities";
import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import type { LeaveBalance, LeaveBalanceRow } from "../lib/server/leaveBalanceXlsx";
import type { TenantScope } from "./accountGroupTypes";
import { runTenantTransaction, tenantTransactionCheck } from "./tenantTransactions";

export type LeaveSnapshot = {
  id: string; version: number; exportedAt: string; uploadedAt: string; uploadedBy: string;
  sourceFileName: string; rowCount: number; isCurrent: boolean;
};
type SnapshotRow = Omit<LeaveSnapshot, "isCurrent"> & { isCurrent: number };
const columns = `id,version,exported_at exportedAt,uploaded_at uploadedAt,uploaded_by uploadedBy,
  source_file_name sourceFileName,row_count rowCount,is_current isCurrent`;
const activeGroup = `EXISTS(SELECT 1 FROM account_groups g WHERE g.id=s.account_group_id AND g.status='active')
  AND NOT EXISTS(SELECT 1 FROM account_group_deletion_jobs j WHERE j.target_group_id=s.account_group_id)`;
const serialize = (row: SnapshotRow): LeaveSnapshot => ({ ...row, isCurrent: Boolean(row.isCurrent) });

function requireLeaveBalanceAccess(scope: TenantScope) {
  if (!hasCapability(scope.effectiveRole, "hrBot.leaveBalance.manage")) throw expectedHttpError("access_denied");
}

export async function listLeaveSnapshots(db: D1Database, scope: TenantScope) {
  requireLeaveBalanceAccess(scope);
  await revalidateTenantScope(db, scope);
  const { results } = await db.prepare(`SELECT ${columns} FROM hr_bot_leave_balance_snapshots
    WHERE account_group_id=? ORDER BY version DESC,id`).bind(scope.accountGroupId).all<SnapshotRow>();
  return results.map(serialize);
}

function prepareRows(db: D1Database, group: string, id: string, rows: LeaveBalanceRow[]) {
  const sql = `INSERT INTO hr_bot_leave_balance_rows(account_group_id,snapshot_id,feishu_user_id,employee_no,employee_name,balances_json)
    SELECT ?,?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json(value->'$[3]')
    FROM json_each(?)`;
  const batches: D1PreparedStatement[] = [];
  const encoder = new TextEncoder();
  let chunk: string[] = [], bytes = 2;
  for (const row of rows) {
    const value = JSON.stringify([row.feishuUserId, row.employeeNo, row.employeeName, row.balances]);
    const size = encoder.encode(value).length + 1;
    if (bytes + size > 512_000) {
      batches.push(db.prepare(sql).bind(group, id, "[" + chunk.join(",") + "]"));
      chunk = [];
      bytes = 2;
    }
    chunk.push(value);
    bytes += size;
  }
  if (chunk.length) batches.push(db.prepare(sql).bind(group, id, "[" + chunk.join(",") + "]"));
  return batches;
}

export async function saveLeaveSnapshot(db: D1Database, scope: TenantScope, input: {
  sourceFileName: string; exportedAt: string; sourceSha256: string; rows: LeaveBalanceRow[];
}) {
  requireLeaveBalanceAccess(scope);
  const group = scope.accountGroupId, id = crypto.randomUUID(), at = new Date().toISOString();
  const { exportedAt, sourceFileName, sourceSha256, rows } = input;
  const isNewer = `NOT EXISTS(SELECT 1 FROM hr_bot_leave_balance_snapshots WHERE account_group_id=? AND is_current=1 AND exported_at>?)`;
  const [, result] = await runTenantTransaction(db, scope, [
    db.prepare("UPDATE hr_bot_leave_balance_snapshots SET is_current=0 WHERE account_group_id=? AND is_current=1").bind(group),
    db.prepare(`INSERT INTO hr_bot_leave_balance_snapshots(account_group_id,id,version,exported_at,source_file_name,source_sha256,
      row_count,is_current,uploaded_by,uploaded_at)
      SELECT ?,?,coalesce(max(version),0)+1,?,?,?,?,1,?,? FROM hr_bot_leave_balance_snapshots WHERE account_group_id=?
      RETURNING ${columns}`).bind(group, id, exportedAt, sourceFileName, sourceSha256, rows.length, scope.actorUsername, at, group),
    ...prepareRows(db, group, id, rows),
  ], { checks: [tenantTransactionCheck(db, isNewer, group, exportedAt)], requiredChanges: [1] });
  return serialize(result.results[0] as SnapshotRow);
}

export async function currentLeaveSnapshot(db: D1Database, group: string) {
  const snapshot = await db.prepare(`SELECT id,version,exported_at exportedAt,uploaded_at uploadedAt,source_sha256 sourceSha256
    FROM hr_bot_leave_balance_snapshots s WHERE s.account_group_id=? AND s.is_current=1 AND ${activeGroup}
    ORDER BY s.version DESC LIMIT 1`).bind(group).first<Pick<LeaveSnapshot, "id" | "version" | "exportedAt" | "uploadedAt"> & { sourceSha256: string }>();
  if (!snapshot) throw new DomainError({ code: "LEAVE_BALANCE_SNAPSHOT_UNAVAILABLE", status: 404,
    publicMessage: "暂无可用的假期余额快照。", reasonCode: "leave_balance_snapshot_unavailable" });
  return snapshot;
}

export async function readLeaveBalances(db: D1Database, group: string, id: string) {
  const { results } = await db.prepare(`SELECT r.feishu_user_id,r.balances_json FROM hr_bot_leave_balance_rows r
    JOIN hr_bot_leave_balance_snapshots s ON s.account_group_id=r.account_group_id AND s.id=r.snapshot_id
    WHERE r.account_group_id=? AND r.snapshot_id=? AND ${activeGroup} ORDER BY r.feishu_user_id`)
    .bind(group, id).all<{ feishu_user_id: string; balances_json: string }>();
  if (!results.length) throw expectedHttpError("resource_not_found");
  return Object.fromEntries(results.map(row => [row.feishu_user_id, JSON.parse(row.balances_json) as LeaveBalance[]]));
}
