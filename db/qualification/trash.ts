import { hasQualificationOwnerAuthority } from "../../app/qualification/accessPolicy";
import type { AuditEntry, QualificationEntityType, QualificationWorkspaceData } from "../../app/qualification/types";
import { runTenantTransaction, tenantRequireChanges } from "../tenantTransactions";
import { parseWorkspace } from "./legacyCompat";
import { latestTimestamp, scopedDatabase } from "./shared";
import type { QualificationSession, QualificationWorkspaceRow } from "./types";
import { getOwnerQualificationWorkspace, getQualificationWorkspace } from "./workspace";

export class QualificationTrashConflictError extends Error {
  constructor(message = "回收站记录已发生变化，请刷新后重试。") {
    super(message);
    this.name = "QualificationTrashConflictError";
  }
}

export async function purgeQualificationTrash(
  session: QualificationSession,
  input: { trashId: string; entityType: QualificationEntityType; entityId: string },
) {
  const { database, scope, key } = await scopedDatabase(session);
  await getQualificationWorkspace(session);
  const hasGlobalAuthority = hasQualificationOwnerAuthority(scope.effectiveRole);
  const rows = hasGlobalAuthority
    ? await database.prepare("SELECT username,payload,version,updated_at FROM qualification_workspaces WHERE account_group_id=? ORDER BY updated_at DESC").bind(scope.accountGroupId).all<QualificationWorkspaceRow>()
    : await database.prepare("SELECT username,payload,version,updated_at FROM qualification_workspaces WHERE account_group_id=? AND username=?").bind(scope.accountGroupId, key).all<QualificationWorkspaceRow>();
  const parsed = (rows.results ?? []).flatMap((row) => {
    const workspace = parseWorkspace(row);
    return workspace ? [{ row, workspace }] : [];
  });
  const matches = parsed.flatMap(({ row, workspace }) => workspace.trash
    .filter((item) => item.entityType === input.entityType && item.entityId === input.entityId)
    .map((item) => ({ item, row, workspace })));
  if (!matches.length) throw new QualificationTrashConflictError("回收站记录不存在或已经被彻底删除。");
  matches.sort((left, right) => latestTimestamp(right.item.deletedAt) - latestTimestamp(left.item.deletedAt));
  const newestAt = latestTimestamp(matches[0].item.deletedAt);
  const newest = matches.filter((match) => latestTimestamp(match.item.deletedAt) === newestAt);
  // 管理方工作区合并参与者的副本。同一条删除记录可出现在多个工作区，
  // 标识和删除时间一致时可一起清理。若最新时间对应多个不同标识，
  // 则拒绝清理，防止旧请求移除较新的记录。


  const newestIds = new Set(newest.map((match) => match.item.id));
  if (newestIds.size !== 1 || !newestIds.has(input.trashId)) {
    throw new QualificationTrashConflictError();
  }

  const changedAt = new Date().toISOString();
  const audit: AuditEntry = {
    id: `AUD-${crypto.randomUUID()}`,
    actor: scope.actorUsername,
    action: "purge_from_trash",
    entityType: input.entityType,
    entityId: input.entityId,
    detail: `彻底删除：${newest[0].item.title}`,
    createdAt: changedAt,
  };
  const affectedUsernames = new Set(matches.map((match) => match.row.username));
  affectedUsernames.add(key);
  const statements = parsed.flatMap(({ row, workspace }) => {
    if (!affectedUsernames.has(row.username)) return [];
    const next: QualificationWorkspaceData = {
      ...workspace,
      version: Number(row.version) + 1,
      trash: workspace.trash.filter((item) => item.entityType !== input.entityType || item.entityId !== input.entityId),
      audit: row.username === key
        ? [audit, ...workspace.audit.filter((item) => item.id !== audit.id)].slice(0, 1_200)
        : workspace.audit,
    };
    return [database.prepare("UPDATE qualification_workspaces SET payload=?,version=?,updated_at=? WHERE account_group_id=? AND username=? AND version=?")
      .bind(JSON.stringify(next), next.version, changedAt, scope.accountGroupId, row.username, row.version), tenantRequireChanges(database)];
  });
  if (statements.length) await runTenantTransaction(database, scope, statements);
  return hasGlobalAuthority ? getOwnerQualificationWorkspace(session) : getQualificationWorkspace(session);
}

function containsQualificationObjectKey(value: unknown, objectKey: string): boolean {
  if (Array.isArray(value)) return value.some((item) => containsQualificationObjectKey(item, objectKey));
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.objectKey === objectKey) return true;
  return Object.values(record).some((item) => containsQualificationObjectKey(item, objectKey));
}

export async function qualificationObjectKeyIsReferenced(session: QualificationSession, objectKey: string) {
  const { database, scope } = await scopedDatabase(session);
  if (!objectKey.startsWith("qualification/") && !objectKey.startsWith(`account-groups/${scope.accountGroupId}/qualification/`)) return false;
  const workspaces = await database.prepare("SELECT payload FROM qualification_workspaces WHERE account_group_id=?").bind(scope.accountGroupId).all<{ payload: string }>();
  for (const row of workspaces.results ?? []) {
    try {
      if (containsQualificationObjectKey(JSON.parse(row.payload), objectKey)) return true;
    } catch {
      // 跳过无法解析的工作区，继续核对其他引用。
    }
  }
  try {
    const cases = await database.prepare("SELECT employee_snapshot,standard_snapshot FROM qualification_review_cases WHERE account_group_id=?").bind(scope.accountGroupId).all<{ employee_snapshot: string; standard_snapshot: string }>();
    for (const row of cases.results ?? []) {
      for (const snapshot of [row.employee_snapshot, row.standard_snapshot]) {
        try {
          if (containsQualificationObjectKey(JSON.parse(snapshot), objectKey)) return true;
        } catch {
          // 保留无法解析的历史快照，继续核对其余快照。
        }
      }
    }
  } catch {
    // 新环境可能尚未初始化正式评审表。
  }
  return false;
}
