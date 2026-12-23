import { env } from "cloudflare:workers";

import { storedObjectBelongsToGroup, tenantObjectKeyReferenceCheck } from "./fileCompensations";
import { prepareTenantUserSummaryInvalidation } from "./userSummaryInvalidation";
import { messageRecipient, messageScope } from "./messageTenancy";
import { runTenantTransaction } from "./tenantTransactions";
import type { AccountGroupContext, TenantScope } from "./accountGroupTypes";
import { expectedHttpError } from "../lib/server/httpErrors";

type AttachmentRow = {
  id: string;
  object_key: string;
  original_name: string;
  content_type: string;
  size: number;
  uploaded_by: string;
  created_at: string;
};

export type MessageAttachment = {
  id: string;
  objectKey: string;
  originalName: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
};

type MessageAttachmentInput = Omit<MessageAttachment, "createdAt">;

type FileMessageInput = {
  senderUsername: string;
  recipientUsername: string;
  content: string;
  messageType: "file";
  metadata: Record<string, string>;
};

function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

function assertNewAttachment(scope: TenantScope, value: MessageAttachmentInput) {
  if (value.uploadedBy.toLowerCase() !== scope.actorUsername.toLowerCase()) throw expectedHttpError("access_denied");
  if (!storedObjectBelongsToGroup(scope.accountGroupId, value.objectKey)
    || !value.objectKey.startsWith(`account-groups/${scope.accountGroupId}/messages/${scope.actorUserId}/`)) throw expectedHttpError("resource_not_found");
}

function attachmentInsert(
  db: D1Database,
  scope: TenantScope,
  value: MessageAttachmentInput,
  createdAt: string,
) {
  return db
    .prepare(
      `INSERT INTO message_attachments
       (account_group_id,id, object_key, original_name, content_type, size, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      scope.accountGroupId,
      value.id,
      value.objectKey,
      value.originalName,
      value.contentType,
      value.size,
      value.uploadedBy,
      createdAt,
    );
}

export async function createMessageAttachment(
  value: MessageAttachmentInput,
  accountGroup?: AccountGroupContext,
): Promise<MessageAttachment> {
  const db = getD1();
  if (!db) throw new Error("Attachment storage is unavailable");
  const scope = await messageScope(db, value.uploadedBy, accountGroup);
  assertNewAttachment(scope, value);
  const createdAt = new Date().toISOString();
  await runTenantTransaction(db, scope, [attachmentInsert(db, scope, value, createdAt)], {
    requiredChanges: [0], checks: [tenantObjectKeyReferenceCheck(db, scope, value.objectKey)],
  });
  return { ...value, createdAt };
}

export async function createMessageAttachmentWithMessage({
  attachment: value,
  message: input,
  accountGroup,
}: {
  attachment: MessageAttachmentInput;
  message: FileMessageInput;
  accountGroup?: AccountGroupContext;
}) {
  const db = getD1();
  if (!db) throw new Error("Attachment storage is unavailable");
  const scope = await messageScope(db, input.senderUsername, accountGroup);
  assertNewAttachment(scope, value);
  const recipient = await messageRecipient(db, scope, input.recipientUsername, "file");
  const createdAt = new Date().toISOString();
  const attachment: MessageAttachment = { ...value, createdAt };
  const message = {
    id: crypto.randomUUID(),
    senderUsername: input.senderUsername,
    recipientUsername: recipient.contact.username,
    content: input.content.trim().slice(0, 2_000),
    messageType: input.messageType,
    referenceId: value.id,
    metadata: input.metadata,
    createdAt,
    readAt: "",
  };
  await runTenantTransaction(db, scope, [
    attachmentInsert(db, scope, value, createdAt),
    db
      .prepare(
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
  ], { requiredChanges: [0, 1], checks: [recipient.check, tenantObjectKeyReferenceCheck(db, scope, value.objectKey)] });
  return { attachment, message };
}

export async function getMessageAttachment(id: string, username: string, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) return null;
  const scope = await messageScope(db, username, accountGroup);
  const row = await db
    .prepare(`SELECT attachment.* FROM message_attachments attachment WHERE attachment.account_group_id=? AND attachment.id=?
      AND (lower(attachment.uploaded_by)=lower(?) OR EXISTS(SELECT 1 FROM forge_messages message
        WHERE message.account_group_id=attachment.account_group_id AND message.message_type='file' AND message.reference_id=attachment.id
          AND ((lower(message.sender_username)=lower(?) AND message.sender_deleted=0)
            OR (lower(message.recipient_username)=lower(?) AND message.recipient_deleted=0))))`)
    .bind(scope.accountGroupId, id, username, username, username)
    .first<AttachmentRow>();
  return row && storedObjectBelongsToGroup(scope.accountGroupId, row.object_key)
    && (row.object_key.startsWith(`account-groups/${scope.accountGroupId}/messages/`)
      || (scope.accountGroupId === "ag_example" && row.object_key.startsWith("messages/")))
    ? {
        id: row.id,
        objectKey: row.object_key,
        originalName: row.original_name,
        contentType: row.content_type,
        size: row.size,
        uploadedBy: row.uploaded_by,
        createdAt: row.created_at,
      }
    : null;
}
