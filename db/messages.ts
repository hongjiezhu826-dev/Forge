import { env } from "cloudflare:workers";

import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import type { AccountGroupContext } from "./accountGroupTypes";
import { messageRecipient, messageReferenceChecks, messageScope, prepareProjectMessageCard } from "./messageTenancy";
import { runTenantTransaction } from "./tenantTransactions";
import { prepareRecruitmentMessageCard } from "./messageRecruitmentCards";

type MessageRow = {
  id: string;
  sender_username: string;
  recipient_username: string;
  content: string;
  message_type: string;
  reference_id: string;
  metadata: string;
  created_at: string;
  read_at: string;
};

export type PrivateMessage = {
  id: string;
  senderUsername: string;
  recipientUsername: string;
  content: string;
  messageType: "text" | "project_card" | "recruitment_card" | "file";
  referenceId: string;
  metadata: Record<string, string>;
  createdAt: string;
  readAt: string;
};

export type ConversationThreadSummary = {
  partnerUsername: string;
  lastMessage: string;
  lastMessageType: PrivateMessage["messageType"];
  lastMessageAt: string;
  unreadCount: number;
};

function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

function fromRow(row: MessageRow): PrivateMessage {
  return {
    id: row.id,
    senderUsername: row.sender_username,
    recipientUsername: row.recipient_username,
    content: row.content,
    messageType:
      row.message_type === "project_card"
        ? "project_card"
        : row.message_type === "recruitment_card"
          ? "recruitment_card"
        : row.message_type === "file"
          ? "file"
          : "text",
    referenceId: row.reference_id,
    metadata: (() => {
      try {
        const value = JSON.parse(row.metadata) as unknown;
        return value && typeof value === "object" && !Array.isArray(value)
          ? (value as Record<string, string>)
          : {};
      } catch {
        return {};
      }
    })(),
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

export async function listConversation({
  username,
  partner,
  accountGroup,
}: {
  username: string;
  partner: string;
  accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) return [];
  const scope = await messageScope(db, username, accountGroup);
  const readAt = new Date().toISOString();
  await runTenantTransaction(db, scope, [
    db.prepare(
      `UPDATE forge_messages
       SET read_at = ?
       WHERE account_group_id=? AND sender_username = ?
         AND recipient_username = ?
         AND recipient_deleted = 0
         AND read_at = ''`,
    )
    .bind(readAt, scope.accountGroupId, partner, username),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [username] }),
  ]);
  const result = await db
    .prepare(
      `SELECT id, sender_username, recipient_username, content,
              message_type, reference_id, metadata, created_at, read_at
       FROM forge_messages
       WHERE account_group_id=? AND (
         (sender_username = ? AND recipient_username = ? AND sender_deleted = 0)
         OR
         (sender_username = ? AND recipient_username = ? AND recipient_deleted = 0)
       )
       ORDER BY created_at ASC
       LIMIT 500`,
    )
    .bind(scope.accountGroupId, username, partner, partner, username)
    .all<MessageRow>();
  return (result.results ?? []).map(fromRow);
}

export async function getUnreadMessageCounts(username: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return {} as Record<string, number>;
  const scope = await messageScope(db, username, accountGroup);
  const result = await db
    .prepare(
      `SELECT sender_username, COUNT(*) AS count
       FROM forge_messages
       WHERE account_group_id=? AND recipient_username = ?
         AND read_at = ''
         AND recipient_deleted = 0
       GROUP BY sender_username`,
    )
    .bind(scope.accountGroupId, username)
    .all<{ sender_username: string; count: number }>();
  return Object.fromEntries(
    (result.results ?? []).map((row) => [
      row.sender_username.toLowerCase(),
      Number(row.count) || 0,
    ]),
  );
}

export async function sendPrivateMessage({
  senderUsername,
  recipientUsername,
  content,
  messageType = "text",
  referenceId = "",
  metadata = {},
  accountGroup,
}: {
  senderUsername: string;
  recipientUsername: string;
  content: string;
  messageType?: "text" | "project_card" | "recruitment_card" | "file";
  referenceId?: string;
  metadata?: Record<string, string>;
  accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) throw new Error("Message storage is unavailable");
  const scope = await messageScope(db, senderUsername, accountGroup);
  const recipient = await messageRecipient(db, scope, recipientUsername, messageType);
  const card = messageType === "recruitment_card"
    ? await prepareRecruitmentMessageCard(db, scope, recipient.contact, metadata.referenceKind, referenceId.trim().slice(0, 160)) : null;
  const projectCard = messageType === "project_card"
    ? await prepareProjectMessageCard(db, scope, recipient.contact, referenceId.trim().slice(0, 160)) : null;
  const message: PrivateMessage = {
    id: crypto.randomUUID(),
    senderUsername,
    recipientUsername: recipient.contact.username,
    content: content.trim().slice(0, 2_000) || (card ? `分享${card.metadata.referenceKind === "candidate" ? "候选人" : "岗位"}卡片：${card.metadata.title}` : ""),
    messageType,
    referenceId: referenceId.trim().slice(0, 160),
    metadata: card?.metadata ?? projectCard?.metadata ?? metadata,
    createdAt: new Date().toISOString(),
    readAt: "",
  };
  const references = await messageReferenceChecks(db, scope, message);
  await runTenantTransaction(db, scope, [
    db.prepare(
      `INSERT INTO forge_messages (
        account_group_id,id, sender_username, recipient_username, content, message_type,
        reference_id, metadata, created_at, read_at,
        sender_deleted, recipient_deleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0)`,
    )
    .bind(
      scope.accountGroupId,
      message.id,
      message.senderUsername,
      message.recipientUsername,
      message.content,
      message.messageType,
      message.referenceId,
      JSON.stringify(message.metadata),
      message.createdAt,
    ),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [message.recipientUsername] }),
  ], { requiredChanges: [0], checks: [recipient.check, ...references, ...(card?.checks ?? []), ...(projectCard?.checks ?? [])] });
  return message;
}

export async function listConversationThreads(
  username: string,
  accountGroup?: AccountGroupContext,
): Promise<ConversationThreadSummary[]> {
  const db = getD1();
  if (!db) return [];
  const scope = await messageScope(db, username, accountGroup);
  const result = await db
    .prepare(
      `SELECT id, sender_username, recipient_username, content,
              message_type, reference_id, metadata, created_at, read_at
       FROM forge_messages
       WHERE account_group_id=? AND sender_username = ? AND sender_deleted = 0
       UNION ALL
       SELECT id, sender_username, recipient_username, content,
              message_type, reference_id, metadata, created_at, read_at
       FROM forge_messages
       WHERE account_group_id=? AND recipient_username = ? AND recipient_deleted = 0
       ORDER BY created_at DESC
       LIMIT 1000`,
    )
    .bind(scope.accountGroupId, username, scope.accountGroupId, username)
    .all<MessageRow>();

  const normalizedUsername = username.toLowerCase();
  const threads = new Map<string, ConversationThreadSummary>();
  for (const row of result.results ?? []) {
    const message = fromRow(row);
    const partnerUsername =
      message.senderUsername.toLowerCase() === normalizedUsername
        ? message.recipientUsername
        : message.senderUsername;
    const key = partnerUsername.toLowerCase();
    const existing = threads.get(key);
    const unread =
      message.recipientUsername.toLowerCase() === normalizedUsername &&
      !message.readAt
        ? 1
        : 0;
    if (!existing) {
      threads.set(key, {
        partnerUsername,
        lastMessage: message.content,
        lastMessageType: message.messageType,
        lastMessageAt: message.createdAt,
        unreadCount: unread,
      });
    } else {
      existing.unreadCount += unread;
    }
  }
  return [...threads.values()];
}

export async function getVisibleFileMessage({
  username,
  attachmentId,
  accountGroup,
}: {
  username: string;
  attachmentId: string;
  accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) return null;
  const scope = await messageScope(db, username, accountGroup);
  const row = await db
    .prepare(
      `SELECT id, sender_username, recipient_username, content,
              message_type, reference_id, metadata, created_at, read_at
       FROM forge_messages
       WHERE account_group_id=? AND message_type = 'file'
         AND reference_id = ?
         AND EXISTS(SELECT 1 FROM message_attachments attachment WHERE attachment.account_group_id=forge_messages.account_group_id AND attachment.id=forge_messages.reference_id)
         AND (
           (sender_username = ? AND sender_deleted = 0)
           OR
           (recipient_username = ? AND recipient_deleted = 0)
         )
       LIMIT 1`,
    )
    .bind(scope.accountGroupId, attachmentId, username, username)
    .first<MessageRow>();
  return row ? fromRow(row) : null;
}

export async function hideMessageForUser({
  username,
  messageId,
  accountGroup,
}: {
  username: string;
  messageId: string;
  accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) return false;
  const scope = await messageScope(db, username, accountGroup);
  const results = await runTenantTransaction(db, scope, [
    db.prepare(
      `UPDATE forge_messages
       SET sender_deleted = CASE WHEN sender_username = ? THEN 1 ELSE sender_deleted END,
           recipient_deleted = CASE WHEN recipient_username = ? THEN 1 ELSE recipient_deleted END
       WHERE account_group_id=? AND id = ?
         AND (sender_username = ? OR recipient_username = ?)`,
    )
    .bind(username, username, scope.accountGroupId, messageId, username, username),
    db.prepare(
      "DELETE FROM forge_messages WHERE account_group_id=? AND id = ? AND sender_deleted = 1 AND recipient_deleted = 1 AND (sender_username=? OR recipient_username=?)",
    )
    .bind(scope.accountGroupId, messageId, username, username),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [username] }),
  ]);
  return Number(results[0]?.meta.changes) > 0;
}

export async function clearConversationForUser({
  username,
  partner,
  accountGroup,
}: {
  username: string;
  partner: string;
  accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) return false;
  const scope = await messageScope(db, username, accountGroup);
  await runTenantTransaction(db, scope, [
    db.prepare(
      `UPDATE forge_messages
       SET sender_deleted = CASE WHEN sender_username = ? THEN 1 ELSE sender_deleted END,
           recipient_deleted = CASE WHEN recipient_username = ? THEN 1 ELSE recipient_deleted END
       WHERE account_group_id=? AND ((
         sender_username = ? AND recipient_username = ?
       ) OR (
         sender_username = ? AND recipient_username = ?
       ))`,
    )
    .bind(username, username, scope.accountGroupId, username, partner, partner, username),
    db.prepare(
      `DELETE FROM forge_messages WHERE account_group_id=? AND sender_deleted=1 AND recipient_deleted=1
        AND ((sender_username=? AND recipient_username=?) OR (sender_username=? AND recipient_username=?))`,
    )
    .bind(scope.accountGroupId, username, partner, partner, username),
    await prepareTenantUserSummaryInvalidation(db, scope, { directUsernames: [username] }),
  ]);
  return true;
}
