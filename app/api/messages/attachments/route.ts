import { withEnterpriseFileIo } from "../../../../db/accountGroupDeletion/fileIo";
import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import {
  createMessageAttachmentWithMessage,
  getMessageAttachment,
} from "../../../../db/messageAttachments";
import { enqueueTenantFileCompensation } from "../../../../db/fileCompensations";
import { messageRecipient, messageScope } from "../../../../db/messageTenancy";
import { revalidateTenantScope } from "../../../auth/accountGroupContext";
import { tenantObjectKey } from "../../../../db/tenantScope";
import { getVisibleFileMessage } from "../../../../db/messages";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../../../../lib/server/filePolicy";
import { persistStoredFile } from "../../../../lib/server/fileStorage";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

const MAX_BYTES = 20 * 1024 * 1024;

function invalid(error: string, status = 400) {
  return NextResponse.json(
    { code: "INVALID_ATTACHMENT", error },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function postAttachment(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return invalid("附件存储尚未配置。", 503);
  const scope = await messageScope(database, session.username, session.accountGroup);
  const form = await request.formData().catch(() => null);
  if (!form) return invalid("无法读取附件。");
  const file = form.get("file");
  const recipient = String(form.get("recipient") ?? "").trim();
  if (!(file instanceof File) || !recipient) return invalid("请选择联系人和文件。");
  if (!file.size || file.size > MAX_BYTES) return invalid("单个附件不能超过20MB。", 413);
  if (recipient.toLowerCase() === session.username.toLowerCase()) {
    return invalid("不能给自己发送附件。");
  }
  const { contact: account } = await messageRecipient(database, scope, recipient, "file");
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("附件存储尚未配置。", 503);
  const filename = normalizeFilename(file.name);
  const buffer = await file.arrayBuffer();
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(buffer.slice(0, 4096)),
      profile: "message",
      size: file.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/messages/attachments",
      error,
      fallbackCode: "ATTACHMENT_INSPECTION_FAILED",
      fallbackMessage: "附件校验失败，请重新选择文件。",
    });
  }
  const id = `MA-${crypto.randomUUID()}`;
  const key = tenantObjectKey(scope, `messages/${session.userId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`);
  await revalidateTenantScope(database, scope);
  await messageRecipient(database, scope, recipient, "file");
  await withEnterpriseFileIo(database, scope, key, () => bucket.put(key, buffer, {
    httpMetadata: { contentType: inspection.contentType },
    customMetadata: {
      originalName: filename,
      uploadedBy: session.username,
      accountGroupId: scope.accountGroupId,
    },
  }));
  try {
    const stored = await persistStoredFile({
      bucket,
      objectKey: key,
      domain: "message",
      persist: () => createMessageAttachmentWithMessage({
        accountGroup: session.accountGroup,
        attachment: {
          id,
          objectKey: key,
          originalName: filename,
          contentType: inspection.contentType,
          size: file.size,
          uploadedBy: session.username,
        },
        message: {
          senderUsername: session.username,
          recipientUsername: account.username,
          content: filename,
          messageType: "file",
          metadata: {
            name: filename,
            type: inspection.contentType,
            size: String(file.size),
          },
        },
      }),
      enqueueCompensation: (input) => enqueueTenantFileCompensation(scope, input, database),
      recordId: (value) => value.attachment.id,
    });
    return NextResponse.json(
      { message: stored.value.message },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/messages/attachments",
      error,
      fallbackCode: "ATTACHMENT_REGISTRATION_FAILED",
      fallbackMessage: "附件发送失败，请稍后重试。",
    });
  }
}

async function getAttachment(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return invalid("附件存储尚未配置。", 503);
  const scope = await messageScope(database, session.username, session.accountGroup);
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const visible = id
    ? await getVisibleFileMessage({ username: session.username, attachmentId: id, accountGroup: session.accountGroup })
    : null;
  if (!visible) return invalid("附件不存在或你无权访问。", 404);
  const attachment = await getMessageAttachment(id, session.username, session.accountGroup);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!attachment || !bucket) return invalid("附件暂时无法读取。", 404);
  const filename = normalizeFilename(attachment.originalName);
  const prefixObject = await bucket.get(attachment.objectKey, {
    range: { offset: 0, length: 4096 },
  });
  if (!prefixObject) return invalid("附件原件不存在。", 404);
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: "message",
      size: prefixObject.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/messages/attachments",
      error,
      fallbackCode: "ATTACHMENT_INSPECTION_FAILED",
      fallbackMessage: "附件原件校验失败。",
    });
  }
  await revalidateTenantScope(database, scope);
  if (!await getVisibleFileMessage({ username: session.username, attachmentId: id, accountGroup: session.accountGroup })) return invalid("附件不存在或你无权访问。", 404);
  const object = await bucket.get(attachment.objectKey);
  if (!object) return invalid("附件原件不存在。", 404);
  return new NextResponse(object.body, {
    headers: buildFileResponseHeaders({
      filename,
      inspection,
      previewRequested: false,
      contentLength: object.size,
    }),
  });
}

async function attachmentRequest(request: NextRequest, handler: (request: NextRequest) => Promise<Response>) {
  try { return await handler(request); }
  catch (error) {
    return errorResponse({ request, route: "/api/messages/attachments", error,
      fallbackCode: "MESSAGE_ATTACHMENT_UNAVAILABLE", fallbackMessage: "附件暂时不可用，请稍后重试。" });
  }
}

export async function POST(request: NextRequest) { return attachmentRequest(request, postAttachment); }
export async function GET(request: NextRequest) { return attachmentRequest(request, getAttachment); }
