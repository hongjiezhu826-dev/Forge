import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { assertAccountGroupRequest } from "../../../auth/accountGroupRequest";
import { requireTenantScope } from "../../../auth/accountGroupContext";
import { hasCapability } from "../../../auth/capabilities";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { listLeaveSnapshots, saveLeaveSnapshot } from "../../../../db/hrBotLeaveBalances";
import { inspectFile, normalizeFilename } from "../../../../lib/server/filePolicy";
import { DomainError, errorResponse, expectedHttpError } from "../../../../lib/server/httpErrors";
import { maxLeaveWorkbookBytes, parseLeaveBalanceXlsx } from "../../../../lib/server/leaveBalanceXlsx";

export const runtime = "edge";
const route = "/api/admin/hr-bot-leave-balances";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function exportedTimestamp(value: FormDataEntryValue | null) {
  const match = typeof value === "string"
    && /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(value);
  const time = match ? Date.parse(value as string) : NaN;
  const day = match ? new Date(match[1] + "T00:00:00.000Z") : new Date(NaN);
  if (!Number.isFinite(time) || !Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== (match && match[1]) || time > Date.now())
    throw new DomainError({ code: "INVALID_LEAVE_EXPORT_TIME", status: 400,
      publicMessage: "请填写实际导出时间，并保留时区。", reasonCode: "invalid_leave_export_time" });
  return new Date(time).toISOString();
}

async function uploadForm(request: Request) {
  const limit = maxLeaveWorkbookBytes + 32_000;
  const contentType = request.headers.get("content-type");
  if (!request.body || !contentType || !/^multipart\/form-data\s*;/i.test(contentType)) throw expectedHttpError("invalid_request");
  if (Number(request.headers.get("content-length")) > limit) throw expectedHttpError("payload_too_large");
  let size = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) throw expectedHttpError("payload_too_large");
      controller.enqueue(chunk);
    },
  }));
  try {
    return await new Response(bounded, { headers: { "Content-Type": contentType } }).formData();
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw expectedHttpError("invalid_request");
  }
}

async function handle(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    if (!hasCapability(scope.effectiveRole, "hrBot.leaveBalance.manage")) throw expectedHttpError("access_denied");
    if (request.method === "GET") return Response.json({ snapshots: await listLeaveSnapshots(env.DB, scope) }, { headers });
    const form = await uploadForm(request);
    const file = form.get("file");
    if (!(file instanceof File) || form.getAll("file").length !== 1 || form.getAll("exportedAt").length !== 1 || !file.size)
      throw expectedHttpError("invalid_request");
    if (file.size > maxLeaveWorkbookBytes) throw expectedHttpError("payload_too_large");
    const exportedAt = exportedTimestamp(form.get("exportedAt"));
    const sourceFileName = normalizeFilename(file.name);
    const bytes = await file.arrayBuffer();
    if (inspectFile({ filename: sourceFileName, bytes: new Uint8Array(bytes), profile: "operations", size: file.size }).extension !== "xlsx")
      throw expectedHttpError("invalid_request");
    const rows = await parseLeaveBalanceXlsx(bytes);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const sourceSha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
    return Response.json({ snapshot: await saveLeaveSnapshot(env.DB, scope, { sourceFileName, sourceSha256, exportedAt, rows }) },
      { status: 201, headers });
  } catch (error) {
    return errorResponse({ request, error, route, fallbackCode: "LEAVE_BALANCE_UPLOAD_FAILED", fallbackMessage: "假期余额暂时无法处理。" });
  }
}

export const GET = handle;
export const POST = handle;
