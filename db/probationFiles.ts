import { revalidateTenantScope } from "../app/auth/accountGroupContext";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../lib/server/filePolicy";
import { persistStoredFile } from "../lib/server/fileStorage";
import { DomainError, expectedHttpError } from "../lib/server/httpErrors";
import type { CaseView } from "../lib/probation/types";
import { withEnterpriseFileIo } from "./accountGroupDeletion/fileIo";
import type { TenantScope } from "./accountGroupTypes";
import { enqueueTenantFileCompensation } from "./fileCompensations";
import { probationAccess } from "./probation/access";
import { caseFileIds, getCase } from "./probation/store";
import { tenantObjectKey } from "./tenantScope";
import { runTenantTransaction } from "./tenantTransactions";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_FORM_BYTES = MAX_BYTES + 64 * 1024;
const fileProfile = "operations" as const;

function canUploadDeliveryProof({ rights, record }: CaseView) {
  return rights.hr && record.stage === "closing" && !!record.review?.recorded && !record.review.received;
}

export async function withFileNames(
  db: D1Database,
  scope: TenantScope,
  view: CaseView,
): Promise<CaseView> {
  const ids = [...caseFileIds(view.record)];
  if (!ids.length) return { ...view, files: {} };
  const access = probationAccess(scope, "read");
  const result = await db
    .prepare(
      `SELECT f.id, f.name FROM probation_files f
    JOIN probation_cases c ON c.account_group_id=f.account_group_id AND c.id=f.case_id
    WHERE c.account_group_id=? AND c.id=? AND c.revision>=? AND f.id IN (SELECT value FROM json_each(?)) AND (${access.sql})`,
    )
    .bind(
      scope.accountGroupId,
      view.record.id,
      view.record.revision,
      JSON.stringify(ids),
      ...access.bindings,
    )
    .all<{ id: string; name: string }>();
  if (result.results.length !== ids.length)
    throw expectedHttpError("state_conflict");
  const current = await getCase(db, scope, view.record.id);
  if (
    (["employee", "manager", "hr"] as const).some(
      (role) => view.rights[role] && !current.rights[role],
    )
  ) {
    throw expectedHttpError("state_conflict");
  }
  return {
    ...view,
    files: Object.fromEntries(result.results.map((f) => [f.id, f.name])),
  };
}

async function readUpload(request: Request): Promise<File> {
  if (Number(request.headers.get("content-length")) > MAX_FORM_BYTES)
    throw expectedHttpError("payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw expectedHttpError("invalid_request");
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_FORM_BYTES) {
        await reader.cancel();
        throw expectedHttpError("payload_too_large");
      }
      chunks.push(new Uint8Array(part.value).buffer);
    }
  } finally {
    reader.releaseLock();
  }
  const contentType = request.headers.get("content-type") ?? "";
  const form = await new Response(new Blob(chunks), {
    headers: { "Content-Type": contentType },
  })
    .formData()
    .catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string" || !file.size)
    throw expectedHttpError("invalid_request");
  if (file.size > MAX_BYTES) throw expectedHttpError("payload_too_large");
  return file;
}

export async function uploadProbationFile(
  db: D1Database,
  bucket: R2Bucket,
  scope: TenantScope,
  caseId: string,
  request: Request,
) {
  const view = await getCase(db, scope, caseId);
  const stage = view.record.stage;
  const supplemental =
    !!view.record.review?.supplementTo &&
    (stage === "self" || stage === "manager");
  const canUploadEvidence = (view.rights.manager || view.rights.employee) &&
    (stage === "goals" || stage === "tracking" || supplemental);
  if (!canUploadEvidence && !canUploadDeliveryProof(view))
    throw expectedHttpError("access_denied");
  const file = await readUpload(request);
  const buffer = await file.arrayBuffer();
  const name = normalizeFilename(file.name);
  const inspection = inspectFile({
    filename: name,
    profile: fileProfile,
    bytes: new Uint8Array(buffer, 0, Math.min(4096, buffer.byteLength)),
    size: file.size,
  });
  const id = crypto.randomUUID();
  const key = tenantObjectKey(
    scope,
    "probation/" + caseId + "/" + id + "." + inspection.extension,
  );
  const access = probationAccess(scope, canUploadEvidence ? "upload" : "hr");
  const stageCheck = canUploadEvidence ? "c.stage<>'archived'" : `c.stage='closing'
    AND json_type(c.record_json,'$.review.recorded')='object' AND json_type(c.record_json,'$.review.received')='null'`;
  const permission = db.prepare(`WITH permitted AS MATERIALIZED (
    SELECT 1 FROM probation_cases c
    WHERE c.account_group_id=? AND c.id=? AND ${stageCheck} AND (${access.sql})
  ) SELECT json(CASE WHEN count(*)=1 THEN 'true' ELSE 'TENANT_WRITE_CONFLICT' END) FROM permitted`).bind(
    scope.accountGroupId,
    caseId,
    ...access.bindings,
  );
  await withEnterpriseFileIo(db, scope, key, () =>
    bucket.put(key, buffer, {
      httpMetadata: { contentType: inspection.contentType },
    }),
  );
  const result = await persistStoredFile({
    bucket,
    domain: "probation",
    objectKey: key,
    enqueueCompensation: (job) => enqueueTenantFileCompensation(scope, job, db),
    persist: async () => {
      await runTenantTransaction(
        db,
        scope,
        [
          db
            .prepare(
              `INSERT INTO probation_files
        (account_group_id,id,case_id,object_key,name,media_type,size,uploaded_by,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`,
            )
            .bind(
              scope.accountGroupId,
              id,
              caseId,
              key,
              name,
              inspection.contentType,
              file.size,
              scope.actorUserId,
              new Date().toISOString(),
            ),
        ],
        { checks: [permission], requiredChanges: [0] },
      );
      return { id, name };
    },
  });
  return result.value;
}

export async function downloadProbationFile(
  db: D1Database,
  bucket: R2Bucket,
  scope: TenantScope,
  caseId: string,
  id: string,
): Promise<Response> {
  const view = await getCase(db, scope, caseId);
  const access = probationAccess(scope, "read");
  const metadata = async () =>
    db
      .prepare(
        `SELECT f.object_key,f.name,f.size,f.uploaded_by FROM probation_files f
    JOIN probation_cases c ON c.account_group_id=f.account_group_id AND c.id=f.case_id
    WHERE c.account_group_id=? AND c.id=? AND c.revision=? AND f.id=? AND (${access.sql})`,
      )
      .bind(
        scope.accountGroupId,
        caseId,
        view.record.revision,
        id,
        ...access.bindings,
      )
      .first<{
        object_key: string;
        name: string;
        size: number;
        uploaded_by: string;
      }>();
  const file = await metadata();
  const visible = (candidate: CaseView) =>
    caseFileIds(candidate.record).has(id) ||
    (file?.uploaded_by === scope.actorUserId &&
      (candidate.rights.manager || candidate.rights.employee || canUploadDeliveryProof(candidate)));
  if (!file || !visible(view)) throw expectedHttpError("resource_not_found");
  const prefix = tenantObjectKey(scope, "probation/" + caseId) + "/";
  if (!file.object_key.startsWith(prefix))
    throw expectedHttpError("resource_not_found");
  const prefixObject = await bucket.get(file.object_key, {
    range: { offset: 0, length: 4096 },
  });
  if (!prefixObject) throw expectedHttpError("resource_not_found");
  const inspection = inspectFile({
    filename: file.name,
    profile: fileProfile,
    size: prefixObject.size,
    bytes: new Uint8Array(await prefixObject.arrayBuffer()),
  });
  const object = await bucket.get(file.object_key, {
    onlyIf: { etagMatches: prefixObject.etag },
  });
  if (!object || !("body" in object))
    throw new DomainError({
      code: "PROBATION_FILE_MISSING",
      status: 404,
      publicMessage: "此附件暂不可读取。",
      reasonCode: "probation_file_missing",
    });
  await revalidateTenantScope(db, scope);
  const latest = await getCase(db, scope, caseId);
  if (
    latest.record.revision !== view.record.revision ||
    !visible(latest) ||
    !(await metadata())
  )
    throw expectedHttpError("resource_not_found");
  return new Response(object.body, {
    headers: buildFileResponseHeaders({
      filename: file.name,
      inspection,
      previewRequested: false,
      contentLength: object.size,
    }),
  });
}
