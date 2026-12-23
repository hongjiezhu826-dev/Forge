import { withEnterpriseFileIo } from "../../../../db/accountGroupDeletion/fileIo";
import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { operationFileScope } from "../../../../db/operationFileAccess";
import { registerFile } from "../../../../db/operationFiles";
import { reserveOperationFileUpload, abandonOperationFileUpload } from "../../../../db/operationFileUploads";
import { inspectFile, normalizeFilename } from "../../../../lib/server/filePolicy";
import { deleteOperationFile, downloadOperationFile } from "../../../../lib/server/operationFileDelivery";
import { errorResponse, expectedHttpError, unexpectedDomainError } from "../../../../lib/server/httpErrors";

export const runtime = "edge";
async function postFile(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "recruitment_specialist") throw expectedHttpError("access_denied");
  const db = (env as { DB?: D1Database }).DB, bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!db || !bucket) throw unexpectedDomainError();
  const scope = await operationFileScope(db, session), form = await request.formData().catch(() => null), file = form?.get("file");
  if (!(file instanceof File)) throw expectedHttpError("invalid_request");
  if (!file.size || file.size > 25 * 1024 * 1024) throw expectedHttpError("payload_too_large");
  const filename = normalizeFilename(file.name), buffer = await file.arrayBuffer();
  const inspection = inspectFile({ filename, bytes: new Uint8Array(buffer.slice(0, 4096)), profile: "operations", size: file.size });
  const sensitivity = form?.get("sensitivity") === "highly-sensitive" ? "highly-sensitive"
    : form?.get("sensitivity") === "sensitive" || /薪酬|工资|社保|身份证|salary|payroll/i.test(filename) ? "sensitive" : "normal";
  const visibilityInput = String(form?.get("visibility") ?? "personal");
  const visibility = sensitivity === "normal" && ["personal", "project", "shared"].includes(visibilityInput) ? visibilityInput : "personal";
  const source = { projectId: String(form?.get("projectId") ?? "").trim().slice(0, 100),
    sourceModule: String(form?.get("sourceModule") ?? "files").trim().slice(0, 60),
    sourceId: String(form?.get("sourceId") ?? "").trim().slice(0, 160), visibility };
  const extractedText = ["txt", "md", "csv", "json"].includes(inspection.extension) && file.size < 1_000_000
    ? new TextDecoder().decode(buffer).slice(0, 80_000) : "";
  const upload = await reserveOperationFileUpload(db, scope, source, inspection.extension), objectKey = upload.objectKey;
  let stored: Awaited<ReturnType<typeof registerFile>>;
  try {
    await withEnterpriseFileIo(db, scope, objectKey, () => bucket.put(objectKey, buffer, { httpMetadata: { contentType: inspection.contentType },
      customMetadata: { originalName: filename, uploadedBy: scope.actorUsername, accountGroupId: scope.accountGroupId, sensitivity } }));
    stored = await registerFile({ upload, accountGroup: scope, ownerUsername: scope.actorUsername, actorId: scope.actorUserId, actorRole: scope.effectiveRole,
      objectKey, originalName: filename, contentType: inspection.contentType, size: file.size, sensitivity, ...source,
      tags: String(form?.get("tags") ?? "").split(","), extractedText });
  } catch (error) { await abandonOperationFileUpload(db, bucket, scope, upload); throw error; }
  return NextResponse.json({ file: { ...stored, objectKey: undefined } },
    { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
async function fileRequest(request: NextRequest, handler: () => Promise<Response>) {
  try { return await handler(); }
  catch (error) { return errorResponse({ request, route: "/api/operations/files", error,
    fallbackCode: "OPERATIONS_FILE_FAILED", fallbackMessage: "文件操作失败，请稍后重试。" }); }
}
export async function POST(request: NextRequest) { return fileRequest(request, () => postFile(request)); }
export async function GET(request: NextRequest) {
  return fileRequest(request, async () => { const session = await getAuthenticatedUserFromRequest(request);
    if (session?.role === "recruitment_specialist") throw expectedHttpError("access_denied");
    return session ? downloadOperationFile(request, session) : unauthorizedResponse(request); });
}
export async function DELETE(request: NextRequest) {
  return fileRequest(request, async () => { const session = await getAuthenticatedUserFromRequest(request);
    if (session?.role === "recruitment_specialist") throw expectedHttpError("access_denied");
    return session ? deleteOperationFile(request, session) : unauthorizedResponse(request); });
}
