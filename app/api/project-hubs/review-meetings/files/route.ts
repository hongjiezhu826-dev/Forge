import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../../auth/singleUserAuth";
import { revalidateTenantScope, requireTenantScope } from "../../../../auth/accountGroupContext";
import { withEnterpriseFileIo } from "../../../../../db/accountGroupDeletion/fileIo";
import {
  enqueueTenantFileCompensation,
  processTenantFileCompensationsForRecord,
} from "../../../../../db/fileCompensations";
import {
  REVIEW_FILE_MAX_BYTES,
  attachReviewMeetingFile,
  deleteReviewMeetingFile,
  readReviewMeetingFileObject,
  type ReviewMeetingActor,
} from "../../../../../db/projectReviewMeetings";
import { tenantObjectKey } from "../../../../../db/tenantScope";
import { buildFileResponseHeaders, inspectFile, normalizeFilename } from "../../../../../lib/server/filePolicy";
import { persistStoredFile } from "../../../../../lib/server/fileStorage";
import { errorResponse } from "../../../../../lib/server/httpErrors";

export const runtime = "edge";
const ROUTE = "/api/project-hubs/review-meetings/files";
/** Compensation domain for the cleanup queue; keeps meeting attachments apart from deliverables. */
const FILE_DOMAIN = "review-minutes";

type Session = NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>;

function invalid(error: string, status = 400) {
  return NextResponse.json({ code: "REVIEW_FILE_INVALID", error }, { status });
}

function actorFor(session: Session): ReviewMeetingActor {
  return { username: session.username, role: session.role, accountGroup: session.accountGroup, userId: session.userId };
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const database = (env as { DB?: D1Database }).DB;
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!database || !bucket) return invalid("复盘附件存储尚未配置。", 503);
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!projectId || !id) return invalid("缺少附件标识。");
  const scope = requireTenantScope(session);
  await revalidateTenantScope(database, scope);
  const { file } = await readReviewMeetingFileObject(database, actorFor(session), { projectId, id });
  const filename = normalizeFilename(file.fileName);
  const prefix = await bucket.get(file.objectKey, { range: { offset: 0, length: 4096 } });
  if (!prefix) return invalid("附件原件暂时无法读取。", 404);
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(await prefix.arrayBuffer()),
      profile: "deliverable",
      size: prefix.size,
    });
  } catch {
    return invalid("附件内容校验失败，无法安全下载。", 415);
  }
  const object = await bucket.get(file.objectKey);
  if (!object) return invalid("附件原件暂时无法读取。", 404);
  return new NextResponse(object.body, {
    headers: buildFileResponseHeaders({
      filename,
      inspection,
      previewRequested: false,
      contentLength: object.size,
    }),
  });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const form = await request.formData().catch(() => null);
  if (!form) return invalid("无法读取上传内容。");
  const projectId = String(form.get("projectId") ?? "").trim();
  const meetingId = String(form.get("meetingId") ?? "").trim();
  const file = form.get("file");
  if (!projectId || !meetingId) return invalid("缺少复盘标识。");
  if (!(file instanceof File)) return invalid("请选择要上传的附件。");
  if (!file.size || file.size > REVIEW_FILE_MAX_BYTES) return invalid("单个附件不能超过 20MB。", 413);
  const database = (env as { DB?: D1Database }).DB;
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!database || !bucket) return invalid("复盘附件存储尚未配置。", 503);
  const scope = requireTenantScope(session);
  await revalidateTenantScope(database, scope);
  const filename = normalizeFilename(file.name);
  const buffer = await file.arrayBuffer();
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(buffer.slice(0, 4096)),
      profile: "deliverable",
      size: file.size,
    });
  } catch {
    return invalid("附件类型不受支持，请重新选择文件。", 415);
  }
  const key = tenantObjectKey(
    scope,
    `project-review-meetings/${projectId}/${meetingId}/${crypto.randomUUID()}.${inspection.extension}`,
  );
  await withEnterpriseFileIo(database, scope, key, () =>
    bucket.put(key, buffer, {
      httpMetadata: { contentType: inspection.contentType },
      customMetadata: {
        originalName: filename,
        uploadedBy: session.username,
        accountGroupId: scope.accountGroupId,
      },
    }),
  );
  const stored = await persistStoredFile({
    bucket,
    objectKey: key,
    domain: FILE_DOMAIN,
    persist: () =>
      attachReviewMeetingFile(database, actorFor(session), {
        projectId,
        meetingId,
        fileName: filename,
        contentType: inspection.contentType,
        size: file.size,
        objectKey: key,
      }),
    enqueueCompensation: (input) => enqueueTenantFileCompensation(scope, input, database),
  });
  return NextResponse.json(
    { file: stored.value.file, warning: stored.warning },
    { status: 201, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return invalid("复盘附件存储尚未配置。", 503);
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!projectId || !id) return invalid("缺少附件标识。");
  const scope = requireTenantScope(session);
  await revalidateTenantScope(database, scope);
  const { id: removed } = await deleteReviewMeetingFile(database, actorFor(session), { projectId, id });
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (bucket) {
    await processTenantFileCompensationsForRecord(database, bucket, scope, FILE_DOMAIN, removed);
  }
  return NextResponse.json({ deleted: true });
}

export async function GET(request: NextRequest) {
  try {
    return await handleGET(request);
  } catch (error) {
    return errorResponse({
      request,
      route: ROUTE,
      error,
      fallbackCode: "REVIEW_FILE_REQUEST_FAILED",
      fallbackMessage: "复盘附件请求未完成，请稍后重试。",
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    return await handlePOST(request);
  } catch (error) {
    return errorResponse({
      request,
      route: ROUTE,
      error,
      fallbackCode: "REVIEW_FILE_REQUEST_FAILED",
      fallbackMessage: "复盘附件上传未完成，请稍后重试。",
    });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    return await handleDELETE(request);
  } catch (error) {
    return errorResponse({
      request,
      route: ROUTE,
      error,
      fallbackCode: "REVIEW_FILE_REQUEST_FAILED",
      fallbackMessage: "复盘附件删除未完成，请稍后重试。",
    });
  }
}
