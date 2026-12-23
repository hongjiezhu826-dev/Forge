import { env } from "cloudflare:workers";
import { requireTenantScope, revalidateTenantScope } from "../app/auth/accountGroupContext";
import type { AccountGroupContext } from "./accountGroupTypes";

import { type UserRole } from "../app/auth/roles";
import {
  searchProjectedDocuments,
} from "./performanceFoundation";
import { DomainError } from "../lib/server/httpErrors";
import {
  assertCurrentOperationAccess,
  type OperationAccessAction,
  type OperationResourceKind,
} from "./operationAuthorization";
import {
  AiRunRepositoryError,
  claimRun,
  evaluateRun,
  createQueuedRun,
  finishRun,
} from "../features/ai/runRepository";


export type OperationRole = UserRole;

export { listOperations, serializeOperationProjectCatalog, type OperationScope } from "./operationReadModels";


function getD1() {
  return (env as { DB?: D1Database }).DB ?? null;
}

const AUTHENTICATED_ACTOR_ID = "__authenticatedActorId";

function operationActorId(username: string, input?: Record<string, unknown>, supplied?: string) {
  return clip(supplied ?? input?.[AUTHENTICATED_ACTOR_ID], 128) || username;
}

function operationAccessDenied() {
  return new DomainError({
    code: "OPERATIONS_ACCESS_DENIED",
    status: 403,
    publicMessage: "无法访问指定的运营对象。",
    reasonCode: "current_operation_access_denied",
  });
}

function operationValidationError(publicMessage: string, status = 400) {
  return new DomainError({
    code: "OPERATIONS_VALIDATION_FAILED",
    status,
    publicMessage,
    reasonCode: "operation_validation_failed",
  });
}

async function assertOperationAccess(
  db: D1Database,
  username: string,
  role: OperationRole,
  resourceKind: OperationResourceKind,
  resourceId: string,
  action: OperationAccessAction,
  actorId?: string,
  accountGroup?: AccountGroupContext,
) {
  return assertCurrentOperationAccess(db, {
    accountGroup,
    actorId: operationActorId(username, undefined, actorId),
    actorName: username,
    actorRole: role,
    resourceKind,
    resourceId,
    action,
  });
}

async function throwCurrentAccessOrCause(
  db: D1Database,
  username: string,
  role: OperationRole,
  resourceKind: OperationResourceKind,
  resourceId: string,
  action: OperationAccessAction,
  actorId: string | undefined,
  cause: unknown,
  accountGroup?: AccountGroupContext,
): Promise<never> {
  try {
    await assertOperationAccess(db, username, role, resourceKind, resourceId, action, actorId, accountGroup);
  } catch (accessError) {
    if (accessError instanceof DomainError && accessError.code === "OPERATIONS_ACCESS_DENIED") throw accessError;
  }
  throw cause;
}

/** Schema changes belong to explicit migrations, never a business request. */
async function ready(db: D1Database) {
  await db.prepare("SELECT account_group_id FROM forge_action_items LIMIT 0").all();
}

function clip(value: unknown, max = 1_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function json(value: unknown, max = 350_000) {
  const serialized = JSON.stringify(value ?? {});
  if (serialized.length > max) throw operationValidationError("保存内容超过上限。", 413);
  return serialized;
}

function parse(value: unknown) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value) as unknown; } catch { return value; }
}


export { createCycle, runOrUpdateCycle, deleteCycle, materializeCycleOccurrenceWithDb, materializeDueCycles } from "./operationCycles";

export { createWorkItem, updateWorkItem, deleteWorkItem } from "./operationWorkItems";
export { OperationConflictError } from "./operationErrors";

export { assertDeliverableDecisionAccess, applyDeliverableDecisionToWorkItem } from "./projectDeliverables";

export { createTemplate, updateTemplate, getTemplateForUser, cloneTemplateFilesToProject, applyTemplateUpgrade } from "./operationTemplates";

export { restoreRecycleItem, purgeRecycleItem, processPurgeJobs } from "./operationRecycle";

export { createApproval, decideApproval } from "./operationApprovals";

export { createSavedView, deleteSavedView } from "./operationSavedViews";

export { createImportBatch, createImportBatchWithDb, controlledImportIdempotencyKey, type ControlledImportBatch } from "./operationImports";

export { registerFile, getFileRecord, updateFileMetadata, deleteFileRecord, listGlobalAttachmentsForGovernance,
  getGlobalAttachmentForGovernance, deleteGlobalAttachmentForGovernance, type GlobalAttachmentEntry } from "./operationFiles";

export async function startAiRun(input: { accountGroup?: AccountGroupContext; username: string; actorId?: string; actorRole?: OperationRole; deferExecution?: boolean; surface: string; sourceId?: string; projectId?: string; sourcePath?: string; model: string; promptVersion?: string; schemaVersion?: string; inputSnapshot: unknown }) {
  const db = getD1();
  if (!db) return null;
  await ready(db);
  const projectId = clip(input.projectId, 100);
  if (projectId) {
    await assertCurrentOperationAccess(db, {
      accountGroup: input.accountGroup,
      actorId: clip(input.actorId, 128),
      actorName: clip(input.username, 80),
      actorRole: input.actorRole ?? "visitor",
      resourceKind: "project",
      resourceId: projectId,
      action: "create",
    });
  }
  try {
    const queued = await createQueuedRun(db, {
      accountGroup: input.accountGroup,
      actorRole: input.actorRole,
      inputSnapshot: input.inputSnapshot,
      model: clip(input.model, 100),
      projectId,
      promptVersion: clip(input.promptVersion, 60) || "v1",
      schemaVersion: clip(input.schemaVersion, 60) || "v1",
      sourceId: clip(input.sourceId, 160),
      sourcePath: clip(input.sourcePath, 500),
      store: "generic",
      surface: clip(input.surface, 80),
      username: clip(input.username, 80),
    });
    if (input.deferExecution) {
      return { id: queued.ref.id, leaseToken: "", ref: queued.ref, run: queued, runKey: queued.runKey, startedAt: "" };
    }
    const claimedAt = new Date().toISOString();
    const leaseToken = `legacy-route:${crypto.randomUUID()}`;
    const claimed = await claimRun(
      db,
      queued.ref,
      leaseToken,
      claimedAt,
      new Date(Date.parse(claimedAt) + 120_000).toISOString(),
    );
    if (!claimed) throw new Error("AI_RUN_CLAIM_FAILED");
    return { id: claimed.ref.id, leaseToken, ref: claimed.ref, runKey: claimed.runKey, startedAt: claimed.startedAt };
  } catch (error) {
    if (projectId) {
      return throwCurrentAccessOrCause(db, input.username, input.actorRole ?? "visitor", "project", projectId, "create", input.actorId, error, input.accountGroup);
    }
    throw error;
  }
}

export async function finishAiRun(
  id: string | null,
  status: "succeeded" | "partial" | "failed" | "canceled",
  outputSnapshot: unknown,
  errorCode = "",
  errorMessage = "",
  actorContext?: { accountGroup?: AccountGroupContext; actorId: string; actorName: string; actorRole: OperationRole },
) {
  const db = getD1();
  if (!db || !id) return;
  const scope = requireTenantScope(actorContext ?? {});
  await revalidateTenantScope(db, scope);
  await ready(db);
  const row = await db.prepare("SELECT project_id,lease_token FROM forge_ai_runs WHERE account_group_id=? AND id = ?").bind(scope.accountGroupId, id).first<{ lease_token: string; project_id: string }>();
  const completedAt = new Date().toISOString();
  const projectId = String(row?.project_id || "");
  if (projectId && (!actorContext?.actorId || !actorContext.actorName)) throw operationAccessDenied();
  try {
    await finishRun(db, { accountGroupId: scope.accountGroupId, id, store: "generic" }, {
      actorUsername: actorContext?.actorName,
      authorizationActor: actorContext ? {
        accountGroup: scope,
        role: actorContext.actorRole,
        userId: actorContext.actorId,
        username: actorContext.actorName,
      } : undefined,
      completedAt,
      error: status === "failed" ? {
        code: clip(errorCode, 80) || "AI_RUN_FAILED",
        correlationId: `${id}:${completedAt}`,
        dataPreserved: true,
        nextAction: "retry",
        reason: clip(errorMessage, 1_000) || "AI 运行未能完成。",
        title: "AI 运行失败",
      } : null,
      leaseToken: String(row?.lease_token || "") || undefined,
      outputSnapshot: parse(json(outputSnapshot, 300_000)),
      status: status === "canceled" ? "canceled" : status === "failed" ? "failed" : "succeeded",
    });
  } catch (error) {
    if (projectId && actorContext) {
      return throwCurrentAccessOrCause(db, actorContext.actorName, actorContext.actorRole, "ai-run", id, "update", actorContext.actorId, error, actorContext.accountGroup);
    }
    throw error;
  }
}

export async function evaluateAiRun(username: string, role: OperationRole, input: Record<string, unknown>, accountGroup?: AccountGroupContext) {
  const db = getD1();
  if (!db) throw new Error("AI运行记录暂时不可用。");
  try {
    return await evaluateRun(db, { username, role, accountGroup,
      userId: typeof input.__authenticatedActorId === "string" ? input.__authenticatedActorId : undefined }, clip(input.id, 80), clip(input.evaluation, 40));
  } catch (error) {
    if (error instanceof AiRunRepositoryError && ["AI_RUN_ACCESS_DENIED", "AI_RUN_NOT_FOUND"].includes(error.code)) {
      throw operationAccessDenied();
    }
    throw error;
  }
}

export { restoreRevision } from "./operationRevisions";

export async function searchOperations(username: string, role: OperationRole, rawQuery: string, accountGroup?: import("./accountGroupTypes").AccountGroupContext) {
  return searchProjectedDocuments(username, role, rawQuery, accountGroup);
}
