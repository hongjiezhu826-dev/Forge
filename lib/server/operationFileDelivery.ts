import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";
import { operationFileScope, tenantFileCheck, type FileActor } from "../../db/operationFileAccess";
import { fileAuditStatement } from "../../db/operationFileAudit";
import { runTenantTransaction } from "../../db/tenantTransactions";
import { deleteFileRecord, deleteGlobalAttachmentForGovernance, getFileRecord, getGlobalAttachmentForGovernance } from "../../db/operationFiles";
import { processTenantFileCompensationsForRecord } from "../../db/fileCompensations";
import { buildFileResponseHeaders, inspectFile, normalizeFilename } from "./filePolicy";
import { expectedHttpError, unexpectedDomainError } from "./httpErrors";

/** Authorize canonical metadata before storage I/O and again before any bytes leave the server. */
export async function downloadOperationFile(request: NextRequest, actor: FileActor, governance = false) {
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const load = () => governance ? getGlobalAttachmentForGovernance(id, actor) : getFileRecord(actor.username, actor.role, id, actor.accountGroup);
  const record = await load();
  if (!record) throw expectedHttpError("resource_not_found");
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) throw unexpectedDomainError();
  const filename = normalizeFilename(record.original_name), prefix = await bucket.get(record.object_key, { range: { offset: 0, length: 4096 } });
  if (!prefix) throw expectedHttpError("resource_not_found");
  const inspection = inspectFile({ filename, bytes: new Uint8Array(await prefix.arrayBuffer()), profile: "operations", size: prefix.size });
  const sameRecord = async () => {
    const current = await load();
    if (!current || current.fingerprint !== record.fingerprint) throw expectedHttpError("resource_not_found");
  };
  await sameRecord();
  const object = await bucket.get(record.object_key);
  if (!object) throw expectedHttpError("resource_not_found");
  try {
    await sameRecord();
    const db = (env as { DB?: D1Database }).DB;
    if (!db) throw unexpectedDomainError();
    const scope = await operationFileScope(db, actor, governance);
    await runTenantTransaction(db, scope, [fileAuditStatement(db, scope, "download_file", id, null,
      { originalName: record.original_name, projectId: record.project_id, preview: request.nextUrl.searchParams.get("preview") === "1" })],
    { checks: [tenantFileCheck(db, scope, record, false, governance)], requiredChanges: [0] });
  } catch (error) { await object.body.cancel().catch(() => undefined); throw error; }
  return new NextResponse(object.body, { headers: buildFileResponseHeaders({ filename, inspection,
    previewRequested: request.nextUrl.searchParams.get("preview") === "1", contentLength: object.size }) });
}
export async function deleteOperationFile(request: NextRequest, actor: FileActor, governance = false) {
  const db = (env as { DB?: D1Database }).DB;
  if (!db) throw unexpectedDomainError();
  const scope = await operationFileScope(db, actor, governance), id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (governance) await deleteGlobalAttachmentForGovernance(id, actor);
  else await deleteFileRecord(actor.username, actor.role, id, actor.accountGroup);
  let warning: "object_cleanup_pending" | undefined;
  // The metadata mutation has committed. A storage outage/revocation must not report it as an uncommitted delete.
  try {
    const bucket = (env as { FILES?: R2Bucket }).FILES;
    if (!bucket) throw unexpectedDomainError();
    const result = await processTenantFileCompensationsForRecord(db, bucket, scope, "operations", id);
    if (!result.processed || result.failed) warning = "object_cleanup_pending";
  } catch { warning = "object_cleanup_pending"; }
  return NextResponse.json({ deleted: true, warning }, { headers: { "Cache-Control": "private, no-store" } });
}
