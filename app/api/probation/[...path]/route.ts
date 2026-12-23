import { env } from "cloudflare:workers";
import type { NextRequest } from "next/server";
import { assertAccountGroupRequest } from "../../../auth/accountGroupRequest";
import {
  requireTenantScope,
  revalidateTenantScope,
} from "../../../auth/accountGroupContext";
import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../../auth/singleUserAuth";
import {
  caseOptions,
  changeCaseTrash,
  clearProbationTrash,
  createCase,
  getCase,
  listCases,
  listTrashedCases,
  mutateCase,
} from "../../../../db/probation/store";
import {
  downloadProbationFile,
  uploadProbationFile,
  withFileNames,
} from "../../../../db/probationFiles";
import { listProbationTasks } from "../../../../db/probationTasks";
import { probationBotStatus } from "../../../../db/probationBotIdentity";
import { feishuConfig } from "../../../../lib/server/feishuClient";
import { readCaseCommand } from "../../../../lib/probation/commands";
import { managerAssignment } from "../../../../lib/probation/validation";
import {
  DomainError,
  errorResponse,
  expectedHttpError,
} from "../../../../lib/server/httpErrors";
import { readBoundedJson } from "../../../../lib/server/readBoundedJson";

export const runtime = "edge";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
type RouteContext = { params: Promise<{ path: string[] }> };

function positiveParameter(
  value: string | null,
  fallback: number,
  max: number,
) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}
function bodyObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw expectedHttpError("invalid_request");
  return value as Record<string, unknown>;
}
function textField(value: unknown, optional = false): string {
  if (optional && value === undefined) return "";
  if (typeof value !== "string") throw expectedHttpError("invalid_request");
  return value.trim();
}
function storageUnavailable() {
  return new DomainError({
    code: "PROBATION_STORAGE_UNAVAILABLE",
    status: 503,
    publicMessage: "试用期数据存储暂不可用，请稍后重试。",
    reasonCode: "probation_storage_missing",
  });
}
async function handle(request: NextRequest, context: RouteContext) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    assertAccountGroupRequest(request, scope);
    const bindings = env as { DB?: D1Database; FILES?: R2Bucket };
    const db = bindings.DB;
    if (!db) throw storageUnavailable();
    const { path } = await context.params;
    const json = (value: unknown, status = 200) =>
      Response.json(value, { status, headers });
    if (request.method === "GET" && path.length === 1 && path[0] === "bot-status")
      return json(await probationBotStatus(db, scope, feishuConfig()));
    await revalidateTenantScope(db, scope);
    if (scope.effectiveRole === "visitor")
      throw expectedHttpError("access_denied");

    if (!path.length || path.some((s) => !s || s.length > 128))
      throw expectedHttpError("resource_not_found");
    const [resource, id, section, fileId] = path;
    const method = request.method;
    const params = new URL(request.url).searchParams;
    if (method === "GET" && path.length === 1) {
      if (resource === "options")
        return json(await caseOptions(db, scope, params.get("caseId")));
      if (resource === "cases") return json(await listCases(db, scope, params));
      if (resource === "trash") return json(await listTrashedCases(db, scope, params));
      if (resource === "tasks") {
        const limit = positiveParameter(params.get("pageSize"), 20, 100);
        const page = positiveParameter(params.get("page"), 1, 1000000);
        const tasks = await listProbationTasks(
          db,
          scope,
          limit + 1,
          (page - 1) * limit,
        );
        return json({
          tasks: tasks.slice(0, limit),
          hasMore: tasks.length > limit,
        });
      }
    }
    if (method === "POST" && resource === "trash" && id === "clear" && path.length === 2) {
      const body=bodyObject(await readBoundedJson(request));
      return json(await clearProbationTrash(db,scope,textField(body.requestId),textField(body.snapshot),bindings.FILES));
    }
    if (resource !== "cases") throw expectedHttpError("resource_not_found");
    if (method === "GET") {
      if (path.length === 2)
        return json(
          await withFileNames(db, scope, await getCase(db, scope, id)),
        );
      if (section === "history" && path.length === 3)
        return json({ events: (await getCase(db, scope, id)).record.events });
      if (section === "files" && path.length === 4) {
        if (!bindings.FILES) throw storageUnavailable();
        return await downloadProbationFile(
          db,
          bindings.FILES,
          scope,
          id,
          fileId,
        );
      }
      throw expectedHttpError("resource_not_found");
    }
    if (method === "POST" && section === "files" && path.length === 3) {
      if (!bindings.FILES) throw storageUnavailable();
      return json(
        await uploadProbationFile(db, bindings.FILES, scope, id, request),
        201,
      );
    }
    const { requestId, expectedRevision, ...input } = bodyObject(
      await readBoundedJson(request),
    );
    if (
      typeof requestId !== "string" ||
      !requestId.trim() ||
      requestId.length > 128
    )
      throw expectedHttpError("invalid_request");
    if (method === "POST" && path.length === 1) {
      const intakeQueueId = input.intakeQueueId === undefined ? undefined : textField(input.intakeQueueId);
      const result = await createCase(
        db,
        scope,
        {
          ...(intakeQueueId !== undefined ? { intakeQueueId } : {}),
          employeeId: textField(input.employeeId, intakeQueueId !== undefined),
          managerUserId: textField(input.managerUserId, intakeQueueId !== undefined),
          ...(input.managerAssignment === undefined
            ? {}
            : {
                managerAssignment: managerAssignment(input.managerAssignment),
              }),
          ...(typeof input.approverUserId === "string" ? { approverUserId: input.approverUserId } : {}),
          startsOn: textField(input.startsOn, intakeQueueId !== undefined),
          endsOn: textField(input.endsOn, intakeQueueId !== undefined),
          checkOn: textField(input.checkOn, true),
        },
        requestId,
      );
      return json(await withFileNames(db, scope, result), 201);
    }
    if (
      !id ||
      !Number.isSafeInteger(expectedRevision) ||
      Number(expectedRevision) < 1
    )
      throw expectedHttpError("invalid_request");
    if (method === "POST" && path.length === 3 && (section === "trash" || section === "restore")) {
      return json(await changeCaseTrash(db, scope, id, section, requestId, Number(expectedRevision), input.reason));
    }
    const command = readCaseCommand(method, path.slice(2), input);
    if (command.action === "transfer")
      command.input = {
        manager: { id: textField(input.managerUserId) },
        ...(input.managerAssignment === undefined
          ? {}
          : { managerAssignment: managerAssignment(input.managerAssignment) }),
        reason: input.reason,
      };
    try {
      const result = await mutateCase(
        db,
        scope,
        id,
        command,
        requestId,
        Number(expectedRevision),
      );
      return json(await withFileNames(db, scope, result));
    } catch (error) {
      if (error instanceof DomainError && error.status === 409) {
        const latest = await getCase(db, scope, id);
        return json(
          {
            code: error.code,
            error: error.publicMessage,
            latest: {
              revision: latest.record.revision,
              stage: latest.record.stage,
              activeVersion: latest.record.activeVersion,
            },
          },
          409,
        );
      }
      throw error;
    }
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/probation",
      error,
      fallbackCode: "PROBATION_REQUEST_FAILED",
      fallbackMessage: "试用期业务暂时无法完成，请稍后重试。",
    });
  }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
