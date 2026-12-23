import { withEnterpriseFileIo } from "../../../../db/accountGroupDeletion/fileIo";
import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { enqueueTenantFileCompensation, processTenantFileCompensationsForRecord } from "../../../../db/fileCompensations";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { tenantObjectKey } from "../../../../db/tenantScope";
import {
  deleteRecruitmentDocument,
  getRecruitmentDocument,
  getRecruitmentWorkspace,
  registerRecruitmentDocument,
  updateRecruitmentDocument,
  type RecruitmentActor,
} from "../../../../db/recruitmentOperatingSystem";
import { buildFileResponseHeaders, inspectFile, normalizeFilename } from "../../../../lib/server/filePolicy";
import { persistStoredFile } from "../../../../lib/server/fileStorage";
import { DomainError, errorResponse } from "../../../../lib/server/httpErrors";
import { findImportedResume, registerTalentResume } from "../../../../db/recruitment/talentResumeImport";

export const runtime = "edge";

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_ENTITY_TYPES = new Set(["requisition", "job", "candidate", "application", "interview"]);

function invalid(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

function actorFrom(session: { accountGroup?: RecruitmentActor["accountGroup"]; userId: string; username: string; displayName: string; role: RecruitmentActor["role"] }): RecruitmentActor {
  return { accountGroup: session.accountGroup, userId: session.userId, username: session.username, displayName: session.displayName, role: session.role };
}

async function sha256(buffer: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "visitor" || session.role === "department_manager") return invalid("当前角色不能上传招聘附件。", 403);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return invalid("请选择需要上传的附件。");
  if (!file.size || file.size > MAX_BYTES) return invalid("单个招聘附件不能超过 20MB。", 413);
  const entityType = String(form?.get("entityType") ?? "").trim();
  const entityId = String(form?.get("entityId") ?? "").trim().slice(0, 100);
  const importing = form?.get("mode")==="talent-resume-import" && entityType==="candidate" && !entityId;
  if (!ALLOWED_ENTITY_TYPES.has(entityType) || (!entityId && !importing)) return invalid("附件归属对象无效。");
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("招聘附件存储尚未配置。", 503);
  const buffer = await file.arrayBuffer();
  const filename = normalizeFilename(file.name);
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(buffer.slice(0, 4096)),
      profile: "recruitment",
      size: file.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/recruitment-os/files",
      error,
      fallbackCode: "FILE_INSPECTION_FAILED",
      fallbackMessage: "招聘附件校验失败，请重新选择文件。",
    });
  }
  const digest = await sha256(buffer);
  const scope = requireTenantScope(session);
  const database=(env as {DB:D1Database}).DB;
  const objectKey = tenantObjectKey(scope, `recruitment-os/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`);
  const cached=async () => {
    if (!importing) return null;
    const receipt=await findImportedResume(database,scope,digest);
    return receipt ? NextResponse.json({item:{id:receipt.id,ownerId:receipt.entity_id,reusedResume:true}},
      {headers:{"Cache-Control":"private, no-store"}}) : null;
  };
  try {
    const previous=await cached();
    if (previous) return previous;
    await withEnterpriseFileIo(database, scope, objectKey, () => bucket.put(objectKey, buffer, {
    httpMetadata: { contentType: inspection.contentType },
    customMetadata: {
      originalName: filename,
      accountGroupId: scope.accountGroupId,
      uploadedBy: session.username,
      entityType,
      entityId,
      sha256: digest,
    },
    }));
    const actor = actorFrom(session);
    const retentionDate = new Date();
    retentionDate.setUTCFullYear(retentionDate.getUTCFullYear() + 2);
    let workspace: Awaited<ReturnType<typeof getRecruitmentWorkspace>> | null = null;
    const stored = await persistStoredFile({
      bucket,
      objectKey,
      domain: "recruitment",
      persist: async () => {
        if(importing) {
          const saved=await registerTalentResume(database,scope,{
            name: filename.replace(/\.[^.]+$/, "").slice(0,160) || "待核对候选人", objectKey, originalName:filename,
            contentType:inspection.contentType,size:file.size,sha256:digest,retentionUntil:retentionDate.toISOString(),
            extractedText:String(form?.get("extractedText") ?? ""),extractionError:String(form?.get("extractionError") ?? ""),
          });
          return {id:saved.id,ownerId:saved.entity_id,reusedResume:false};
        }
        return registerRecruitmentDocument(actor, {
        entityType,
        entityId,
        documentType: String(form?.get("documentType") ?? "attachment").slice(0, 80),
        objectKey,
        originalName: filename,
        contentType: inspection.contentType,
        size: file.size,
        sha256: digest,
        accessLevel: "restricted",
        retentionUntil: retentionDate.toISOString(),
        extractedText: String(form?.get("extractedText") ?? ""),
        extractionError: String(form?.get("extractionError") ?? ""),
        });
      },
      afterPersist: async () => { workspace = await getRecruitmentWorkspace(actor); },
      enqueueCompensation: (input) => enqueueTenantFileCompensation(scope, input),
    });
    return NextResponse.json(
      { item: stored.value, workspace, warning: stored.warning },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (importing && error instanceof DomainError && error.status===409) {
      const previous=await cached().catch(()=>null);
      if (previous) return previous;
    }
    return errorResponse({
      request,
      route: "/api/recruitment-os/files",
      error,
      fallbackCode: "FILE_REGISTRATION_FAILED",
      fallbackMessage: "招聘附件登记失败，请稍后重试。",
    });
  }
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "visitor") return invalid("Visitor 无权查看招聘附件。", 403);
  const documentId = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const document = await getRecruitmentDocument(actorFrom(session), documentId);
  if (!document) return invalid("附件不存在或无权访问。", 404);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("招聘附件存储尚未配置。", 503);
  const objectKey = String(document.row.object_key);
  const filename = normalizeFilename(String(document.row.original_name || "attachment"));
  const prefixObject = await bucket.get(objectKey, { range: { offset: 0, length: 4096 } });
  if (!prefixObject) return invalid("附件原件不存在。", 404);
  let inspection: ReturnType<typeof inspectFile>;
  try {
    inspection = inspectFile({
      filename,
      bytes: new Uint8Array(await prefixObject.arrayBuffer()),
      profile: document.row.document_type === "photo" ? "avatar" : "recruitment",
      size: prefixObject.size,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/recruitment-os/files",
      error,
      fallbackCode: "FILE_INSPECTION_FAILED",
      fallbackMessage: "招聘附件原件校验失败。",
    });
  }
  const object = await bucket.get(objectKey);
  if (!object) return invalid("附件原件不存在。", 404);
  return new NextResponse(object.body, {
    headers: buildFileResponseHeaders({
      filename,
      inspection,
      previewRequested: request.nextUrl.searchParams.get("preview") === "1",
      contentLength: object.size,
    }),
  });
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "visitor" || session.role === "department_manager") return invalid("当前角色不能修改招聘附件。", 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const documentId = typeof body?.id === "string" ? body.id.trim() : typeof body?.documentId === "string" ? body.documentId.trim() : "";
  if (!documentId) return invalid("缺少附件编号。");
  try {
    const actor = actorFrom(session);
    const item = await updateRecruitmentDocument(actor, documentId, {
      extractedText: body?.extractedText,
      proposedFields: body?.proposedFields,
      extractionError: body?.extractionError,
    });
    try {
      return NextResponse.json({ item, workspace: await getRecruitmentWorkspace(actor) });
    } catch {
      return NextResponse.json({ item, workspace: null, warning: "workspace_refresh_failed" });
    }
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/recruitment-os/files",
      error,
      fallbackCode: "FILE_UPDATE_FAILED",
      fallbackMessage: "招聘附件文本保存失败，请稍后重试。",
    });
  }
}

export async function DELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "visitor" || session.role === "department_manager") return invalid("当前角色不能删除招聘附件。", 403);
  const documentId = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!documentId) return invalid("缺少附件编号。");
  try {
    const actor = actorFrom(session);
    const result = await deleteRecruitmentDocument(actor, documentId);
    const bucket = (env as { FILES?: R2Bucket }).FILES;
    let warning: string | undefined;
    if (result.cleanupPending) {
      try {
        const database = (env as { DB?: D1Database }).DB;
        if (!bucket || !database) throw new Error("storage unavailable");
        const cleanup = await processTenantFileCompensationsForRecord(database, bucket, requireTenantScope(session), "recruitment-os", documentId);
        if (cleanup.failed > 0) warning = "object_cleanup_pending";
      } catch {
        // The deletion and durable claim have committed; a revoked session cannot undo them.
        warning = "object_cleanup_pending";
      }
    }
    let workspace: Awaited<ReturnType<typeof getRecruitmentWorkspace>> | null = null;
    try {
      workspace = await getRecruitmentWorkspace(actor);
    } catch {
      warning ??= "workspace_refresh_failed";
    }
    return NextResponse.json({ item: { id: documentId, deleted: true }, workspace, warning });
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/recruitment-os/files",
      error,
      fallbackCode: "FILE_DELETE_FAILED",
      fallbackMessage: "招聘附件删除失败，请稍后重试。",
    });
  }
}
