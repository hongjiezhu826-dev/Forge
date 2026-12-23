import { withEnterpriseFileIo } from "../../../../db/accountGroupDeletion/fileIo";
import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../../../auth/accountGroupContext";
import type { TenantScope } from "../../../../db/accountGroupTypes";
import { tenantObjectKey } from "../../../../db/tenantScope";
import { beginQualificationUpload, claimQualificationUploadDeletion, endQualificationUpload, findQualificationUpload, finishQualificationUpload, isQualificationObjectKeyInGroup, setQualificationMultipartId } from "../../../../db/qualificationFiles";
import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse, type AuthenticatedUser } from "../../../auth/singleUserAuth";
import { hasQualificationOwnerAuthority } from "../../../qualification/accessPolicy";
import type { Material } from "../../../qualification/types";
import {
  MAX_QUALIFICATION_ATTACHMENT_BYTES,
  MAX_QUALIFICATION_MULTIPART_PART_BYTES,
  qualificationPartAllowed,
  readQualificationPart,
} from "../../../qualification/uploadPolicy";
import {
  assertQualificationReviewCaseMaterialAccess,
  attachQualificationReviewCaseMaterial,
  canAccessQualificationReviewMaterial,
} from "../../../../db/qualificationReviewWorkflow";
import { isQualificationReviewError } from "../../../../db/qualificationReview/errors";
import { canAccessScopedQualificationMaterial, getScopedQualificationRole } from "../../../../db/qualificationScopedAccess";
import { qualificationObjectKeyIsReferenced } from "../../../../db/qualification";
import { enqueueFileCompensation } from "../../../../db/fileCompensations";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../../../../lib/server/filePolicy";
import { errorResponse } from "../../../../lib/server/httpErrors";

export const runtime = "edge";

const MAX_DIRECT_UPLOAD_BYTES = 20 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set(["txt", "md", "csv", "json"]);

function invalid(message: string, status = 400) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

function extension(name: string) {
  return name.toLowerCase().split(".").pop()?.replace(/[^a-z0-9]/g, "") ?? "";
}

function userPrefix(scope: TenantScope) {
  return `${tenantObjectKey(scope, `qualification/${scope.actorUserId}`)}/`;
}

function requestedObjectKey(request: NextRequest) {
  return (request.nextUrl.searchParams.get("key")
    ?? request.nextUrl.searchParams.get("objectKey")
    ?? "").trim();
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function canAccessObjectKey(scope: TenantScope, objectKey: string) {
  if (!isQualificationObjectKeyInGroup(scope, objectKey)) return false;
  return objectKey.startsWith(userPrefix(scope))
    || objectKey.startsWith(`qualification/${encodeURIComponent(scope.actorUsername.trim().toLowerCase())}/`)
    || hasQualificationOwnerAuthority(scope.effectiveRole);
}

function uploadIdentity(scope: TenantScope, input: Record<string, unknown>) {
  const entityType = String(input.entityType ?? "").trim();
  const entityId = String(input.entityId ?? "").trim().slice(0, 160);
  const name = normalizeFilename(String(input.name ?? ""));
  const size = Number(input.size ?? 0);
  if (!["standard", "employee", "review_case"].includes(entityType) || !entityId) return { ok: false as const, error: "缺少有效的附件归属。" };
  if (!Number.isFinite(size) || size <= 0 || size > MAX_QUALIFICATION_ATTACHMENT_BYTES) return { ok: false as const, error: "单个附件支持最大 512MB。" };
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({ filename: name, profile: "qualification", size });
  } catch {
    return { ok: false as const, error: "仅支持常见文档、表格、演示、文本和图片格式。" };
  }
  const materialId = `QMAT-${crypto.randomUUID()}`;
  const uploadedAt = new Date().toISOString();
  const objectKey = `${userPrefix(scope)}${uploadedAt.slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`;
  return {
    ok: true as const,
    entityType,
    entityId,
    name,
    size,
    ext: inspection.extension,
    materialId,
    uploadedAt,
    objectKey,
    contentType: inspection.contentType,
  };
}

async function cleanupUnregisteredObject(bucket: R2Bucket, scope: TenantScope, objectKey: string, reasonCode: string) {
  await endQualificationUpload(scope, objectKey, "failed").catch(() => undefined);
  try {
    await bucket.delete(objectKey);
  } catch {
    try {
      await enqueueFileCompensation({
        kind: "delete-unregistered-object",
        objectKey,
        domain: "qualification",
        reasonCode,
      });
    } catch {
      // 附件未登记，清理任务入队失败时仍无法访问。
    }
  }
}

async function uploadAccessError(session: AuthenticatedUser, entityType: string, entityId: string) {
  if (entityType === "review_case") {
    try {
      await assertQualificationReviewCaseMaterialAccess(session, entityId);
      return null;
    } catch (error) {
      return isQualificationReviewError(error)
        ? invalid(error.publicMessage, error.status)
        : invalid("无法确认本次评审材料的上传权限。", 403);
    }
  }
  return hasQualificationOwnerAuthority(session.role) ? null : invalid("当前账号不能上传任职资格附件。", 403);
}

async function multipartAction(request: NextRequest, session: AuthenticatedUser, input: Record<string, unknown>) {
  const scope = requireTenantScope(session);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("附件存储尚未配置。", 503);
  const action = String(input.action ?? "");
  if (action === "multipart-init") {
    const identity = uploadIdentity(scope, input);
    if (!identity.ok) return invalid(identity.error);
    const accessError = await uploadAccessError(session, identity.entityType, identity.entityId);
    if (accessError) return accessError;
    await beginQualificationUpload(scope, identity);
    const upload = await withEnterpriseFileIo((env as { DB: D1Database }).DB, scope, identity.objectKey, () => bucket.createMultipartUpload(identity.objectKey, {
      httpMetadata: { contentType: identity.contentType },
      customMetadata: {
        accountGroupId: scope.accountGroupId,
        originalName: identity.name,
        uploadedBy: session.username,
        materialId: identity.materialId,
        entityType: identity.entityType,
        entityId: identity.entityId,
        expectedSize: String(identity.size),
      },
    }), { operation: "multipart_create" });
    await setQualificationMultipartId(scope, identity.objectKey, upload.uploadId);
    return NextResponse.json({ uploadId: upload.uploadId, objectKey: identity.objectKey, materialId: identity.materialId, uploadedAt: identity.uploadedAt }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const objectKey = String(input.objectKey ?? "").trim();
  const uploadId = String(input.uploadId ?? "").trim();
  if (!objectKey || !uploadId || !canAccessObjectKey(scope, objectKey)) return invalid("附件上传会话无效。", 404);
  const registered = await findQualificationUpload(scope, objectKey);
  if (!registered || registered.status !== "uploading" || registered.owner_username !== scope.actorUsername || registered.upload_id !== uploadId) {
    return invalid("附件上传会话无效。", 404);
  }
  const accessErrorBeforeUpload = await uploadAccessError(session, registered.entity_type, registered.entity_id);
  if (accessErrorBeforeUpload) return accessErrorBeforeUpload;
  const upload = bucket.resumeMultipartUpload(objectKey, uploadId);
  if (action === "multipart-abort") {
    await withEnterpriseFileIo((env as { DB: D1Database }).DB, scope, objectKey, () => upload.abort(), { operation: "multipart_abort", uploadId });
    await endQualificationUpload(scope, objectKey, 'deleted');
    return NextResponse.json({ aborted: true }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (action !== "multipart-complete") return invalid("不支持的附件上传操作。");
  const parts = Array.isArray(input.parts)
    ? input.parts.map((item) => record(item)).map((item) => ({ partNumber: Number(item.partNumber), etag: String(item.etag ?? "") })).filter((item) => Number.isInteger(item.partNumber) && item.partNumber > 0 && item.etag)
    : [];
  if (!parts.length) return invalid("缺少附件分片。");
  await withEnterpriseFileIo((env as { DB: D1Database }).DB, scope, objectKey, () => upload.complete(parts.sort((left, right) => left.partNumber - right.partNumber)), { operation: "multipart_complete", uploadId });
  const object = await bucket.head(objectKey);
  if (!object) {
    await cleanupUnregisteredObject(bucket, scope, objectKey, "multipart_object_missing");
    return invalid("附件上传完成但原件不可见，请重新上传。", 502);
  }
  const metadata = object.customMetadata ?? {};
  const originalName = normalizeFilename(String(metadata.originalName ?? ""));
  const ext = extension(originalName);
  const expectedSize = Number(metadata.expectedSize ?? 0);
  const materialId = String(metadata.materialId ?? "").trim();
  const entityType = String(metadata.entityType ?? "").trim();
  const entityId = String(metadata.entityId ?? "").trim();
  const uploadedBy = String(metadata.uploadedBy ?? "").trim().toLowerCase();
  const invalidMetadata = metadata.accountGroupId !== scope.accountGroupId
    || uploadedBy !== session.username.trim().toLowerCase()
    || materialId !== registered.id || entityType !== registered.entity_type || entityId !== registered.entity_id
    || expectedSize !== registered.expected_size
    || !materialId.startsWith("QMAT-")
    || !["standard", "employee", "review_case"].includes(entityType)
    || !entityId
    || extension(objectKey) !== ext
    || !Number.isFinite(expectedSize)
    || expectedSize <= 0
    || expectedSize > MAX_QUALIFICATION_ATTACHMENT_BYTES
    || object.size !== expectedSize;
  if (invalidMetadata) {
    await cleanupUnregisteredObject(bucket, scope, objectKey, "multipart_metadata_invalid");
    return invalid("附件上传校验失败，请重新上传。");
  }
  const accessError = await uploadAccessError(session, entityType, entityId);
  if (accessError) {
    await cleanupUnregisteredObject(bucket, scope, objectKey, "multipart_access_rejected");
    return accessError;
  }
  const prefixObject = await bucket.get(objectKey, { range: { offset: 0, length: 4096 } });
  if (!prefixObject) {
    await cleanupUnregisteredObject(bucket, scope, objectKey, "multipart_prefix_missing");
    return invalid("附件上传完成但原件不可见，请重新上传。", 502);
  }
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename: originalName,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: "qualification",
      size: object.size,
    });
  } catch {
    await cleanupUnregisteredObject(bucket, scope, objectKey, "multipart_signature_invalid");
    return invalid("附件上传校验失败，请重新上传。");
  }
  if (String(object.httpMetadata?.contentType ?? "").trim() !== inspection.contentType) {
    await cleanupUnregisteredObject(bucket, scope, objectKey, "multipart_content_type_invalid");
    return invalid("附件上传校验失败，请重新上传。");
  }
  const excerpt = String(input.excerpt ?? "").trim().slice(0, 80_000);
  const material: Material = {
    id: materialId,
    name: originalName,
    size: object.size,
    type: inspection.contentType,
    status: "needs-review",
    excerpt,
    analysisStatus: excerpt ? "ready" : "unreadable",
    extractedChars: excerpt.length,
    objectKey,
    uploadedAt: new Date().toISOString(),
  };
  await finishQualificationUpload(scope, objectKey);
  if (entityType === "review_case") {
    try {
      await attachQualificationReviewCaseMaterial(session, { caseId: entityId, material });
    } catch (error) {
      await cleanupUnregisteredObject(bucket, scope, objectKey, "review_case_material_registration_failed");
      return isQualificationReviewError(error)
        ? invalid(error.publicMessage, error.status)
        : invalid("本次评审材料未能锁定到案例，请重新上传。", 500);
    }
  }
  return NextResponse.json({ material }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (!hasQualificationOwnerAuthority(session.role)) return invalid("当前账号不能上传任职资格附件。", 403);
  const scope = requireTenantScope(session);
  await revalidateTenantScope((env as { DB: D1Database }).DB, scope);
  if (request.headers.get("content-type")?.includes("application/json")) {
    const input = record(await request.json().catch(() => null));
    return multipartAction(request, session, input);
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return invalid("请选择需要上传的附件。");
  const entityType = String(form?.get("entityType") ?? "").trim();
  const entityId = String(form?.get("entityId") ?? "").trim().slice(0, 160);
  if (!["standard", "employee", "review_case"].includes(entityType) || !entityId) return invalid("缺少有效的附件归属。");
  const accessError = await uploadAccessError(session, entityType, entityId);
  if (accessError) return accessError;
  if (!file.size || file.size > MAX_QUALIFICATION_ATTACHMENT_BYTES) return invalid("单个附件支持最大 512MB。", 413);
  if (file.size > MAX_DIRECT_UPLOAD_BYTES) return invalid("附件将使用分片上传，请刷新页面后重试。", 413);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("附件存储尚未配置。", 503);
  const originalName = normalizeFilename(file.name);
  const buffer = await file.arrayBuffer();
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename: originalName,
      bytes: new Uint8Array(buffer.slice(0, 4096)),
      profile: "qualification",
      size: file.size,
    });
  } catch (cause) {
    return errorResponse({
      request,
      route: "/api/qualification/files",
      error: cause,
      fallbackCode: "QUALIFICATION_FILE_REJECTED",
      fallbackMessage: "附件校验失败，请核对文件格式后重试。",
    });
  }
  const uploadedAt = new Date().toISOString();
  const materialId = `QMAT-${crypto.randomUUID()}`;
  const objectKey = `${userPrefix(scope)}${uploadedAt.slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`;
  const submittedExcerpt = String(form?.get("excerpt") ?? "").trim().slice(0, 80_000);
  const excerpt = submittedExcerpt || (TEXT_EXTENSIONS.has(inspection.extension)
    ? new TextDecoder().decode(buffer).trim().slice(0, 80_000)
    : "");
  await beginQualificationUpload(scope, { materialId, objectKey, entityType, entityId, name: originalName,
    contentType: inspection.contentType, size: file.size, uploadedAt });
  await withEnterpriseFileIo((env as { DB: D1Database }).DB, scope, objectKey, () => bucket.put(objectKey, buffer, {
    httpMetadata: { contentType: inspection.contentType },
    customMetadata: {
      accountGroupId: scope.accountGroupId,
      originalName,
      uploadedBy: session.username,
      materialId,
      entityType,
      entityId,
    },
  }));
  const material: Material = {
    id: materialId,
    name: originalName,
    size: file.size,
    type: inspection.contentType,
    status: "needs-review",
    excerpt,
    analysisStatus: excerpt ? "ready" : "unreadable",
    extractedChars: excerpt.length,
    objectKey,
    uploadedAt,
  };
  await finishQualificationUpload(scope, objectKey);
  if (entityType === "review_case") {
    try {
      await attachQualificationReviewCaseMaterial(session, { caseId: entityId, material });
    } catch (error) {
      await cleanupUnregisteredObject(bucket, scope, objectKey, "review_case_material_registration_failed");
      return isQualificationReviewError(error)
        ? invalid(error.publicMessage, error.status)
        : invalid("本次评审材料未能锁定到案例，请重新上传。", 500);
    }
  }
  return NextResponse.json(
    { material },
    { status: 201, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function handlePUT(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (!hasQualificationOwnerAuthority(session.role)) return invalid("当前账号不能上传任职资格附件。", 403);
  const scope = requireTenantScope(session);
  await revalidateTenantScope((env as { DB: D1Database }).DB, scope);
  const objectKey = String(request.headers.get("x-qualification-object-key") ?? "").trim();
  const uploadId = String(request.headers.get("x-qualification-upload-id") ?? "").trim();
  const partNumber = Number(request.headers.get("x-qualification-part-number"));
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (!objectKey || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || !canAccessObjectKey(scope, objectKey)) {
    return invalid("附件分片上传会话无效。", 404);
  }
  if (!qualificationPartAllowed(contentLength)) {
    return contentLength > MAX_QUALIFICATION_MULTIPART_PART_BYTES
      ? invalid("附件分片超过应用允许的 6MiB。", 413)
      : invalid("附件分片长度无效，请重新上传。");
  }
  if (!request.body) return invalid("附件分片为空。");
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("附件存储尚未配置。", 503);
  const registered = await findQualificationUpload(scope, objectKey);
  if (!registered || registered.status !== "uploading" || registered.owner_username !== scope.actorUsername || registered.upload_id !== uploadId) {
    return invalid("附件上传会话无效。", 404);
  }
  const accessErrorBeforeUpload = await uploadAccessError(session, registered.entity_type, registered.entity_id);
  if (accessErrorBeforeUpload) return accessErrorBeforeUpload;
  const bytes = await readQualificationPart(request.body, contentLength);
  if (!bytes) return invalid("附件分片长度与本次请求不符，请重新上传。");
  const upload = bucket.resumeMultipartUpload(objectKey, uploadId);
  const part = await withEnterpriseFileIo((env as { DB: D1Database }).DB, scope, objectKey, () => upload.uploadPart(partNumber, bytes), { operation: "multipart_part", uploadId });
  return NextResponse.json({ partNumber, etag: part.etag }, { headers: { "Cache-Control": "private, no-store" } });
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const scope = requireTenantScope(session);
  await revalidateTenantScope((env as { DB: D1Database }).DB, scope);
  if (session.role === "visitor") return invalid("Visitor 无权查看任职资格附件。", 403);
  const objectKey = requestedObjectKey(request);
  if (!objectKey) return invalid("缺少附件路径。");
  if (!isQualificationObjectKeyInGroup(scope, objectKey)) return invalid("附件不存在或无权访问。", 404);
  const registered = await findQualificationUpload(scope, objectKey);
  if ((!objectKey.startsWith("qualification/") && !registered) || (registered && registered.status !== "ready")) {
    return invalid("附件不存在或无权访问。", 404);
  }
  const scopedRole = await getScopedQualificationRole(session);
  const canReadOwnObject = (!scopedRole || (session.role === "hrbp" && registered?.owner_username === scope.actorUsername))
    && canAccessObjectKey(scope, objectKey);
  const canRead = canReadOwnObject
    || await canAccessScopedQualificationMaterial(session, objectKey)
    || await canAccessQualificationReviewMaterial(session, objectKey);
  if (!canRead) return invalid("附件不存在或无权访问。", 404);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("附件存储尚未配置。", 503);
  const prefixObject = await bucket.get(objectKey, { range: { offset: 0, length: 4096 } });
  if (!prefixObject) return invalid("附件原件不存在。", 404);
  if ((registered && prefixObject.customMetadata?.accountGroupId !== scope.accountGroupId)
    || (prefixObject.customMetadata?.accountGroupId && prefixObject.customMetadata.accountGroupId !== scope.accountGroupId)) {
    return invalid("附件不存在或无权访问。", 404);
  }
  const originalName = normalizeFilename(prefixObject.customMetadata?.originalName ?? objectKey.split("/").pop() ?? "attachment");
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename: originalName,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: "qualification",
      size: prefixObject.size,
    });
  } catch (cause) {
    return errorResponse({
      request,
      route: "/api/qualification/files",
      error: cause,
      fallbackCode: "QUALIFICATION_FILE_REJECTED",
      fallbackMessage: "附件校验失败，无法安全下载。",
    });
  }
  const object = await bucket.get(objectKey);
  if (!object) return invalid("附件原件不存在。", 404);
  await revalidateTenantScope((env as { DB: D1Database }).DB, scope);
  if (scopedRole && !canReadOwnObject && !await canAccessScopedQualificationMaterial(session,objectKey)
      && !await canAccessQualificationReviewMaterial(session,objectKey)) return invalid("附件不存在或无权访问。", 404);
  return new NextResponse(object.body, {
    headers: buildFileResponseHeaders({
      filename: originalName,
      inspection,
      previewRequested: request.nextUrl.searchParams.get("preview") === "1",
      contentLength: object.size,
    }),
  });
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (!hasQualificationOwnerAuthority(session.role)) return invalid("当前账号不能删除任职资格附件。", 403);
  const scope = requireTenantScope(session);
  await revalidateTenantScope((env as { DB: D1Database }).DB, scope);
  if (await getScopedQualificationRole(session)) return invalid("正式评审角色不能删除任职资格原始附件。", 403);
  const objectKey = requestedObjectKey(request);
  if (!objectKey || !canAccessObjectKey(scope, objectKey)) {
    return invalid("附件不存在或无权删除。", 404);
  }
  const registered = await findQualificationUpload(scope, objectKey);
  if ((!objectKey.startsWith("qualification/") && !registered) || (registered && !["ready", "deleting"].includes(registered.status))) return invalid("附件不存在或无权删除。", 404);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("附件存储尚未配置。", 503);
  const exists = await bucket.head(objectKey);
  if (!exists) return invalid("附件原件不存在。", 404);
  if (await qualificationObjectKeyIsReferenced(session, objectKey)) {
    return invalid("附件仍被任职资格档案或正式评审快照引用，不能删除原件。", 409);
  }
  await claimQualificationUploadDeletion(scope, objectKey, {
    name: exists.customMetadata?.originalName || "attachment", contentType: exists.httpMetadata?.contentType || "application/octet-stream", size: exists.size,
  });
  await bucket.delete(objectKey);
  await endQualificationUpload(scope, objectKey, 'deleted');
  return NextResponse.json(
    { deleted: true, objectKey },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (cause) { return errorResponse({ request, route: "/api/qualification/files", error: cause,
    fallbackCode: "QUALIFICATION_FILE_FAILED", fallbackMessage: "附件操作未完成，请重试。" }); }
}

export async function PUT(request: NextRequest) {
  try { return await handlePUT(request); }
  catch (cause) { return errorResponse({ request, route: "/api/qualification/files", error: cause,
    fallbackCode: "QUALIFICATION_FILE_FAILED", fallbackMessage: "附件操作未完成，请重试。" }); }
}

export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (cause) { return errorResponse({ request, route: "/api/qualification/files", error: cause,
    fallbackCode: "QUALIFICATION_FILE_FAILED", fallbackMessage: "附件操作未完成，请重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (cause) { return errorResponse({ request, route: "/api/qualification/files", error: cause,
    fallbackCode: "QUALIFICATION_FILE_FAILED", fallbackMessage: "附件操作未完成，请重试。" }); }
}

