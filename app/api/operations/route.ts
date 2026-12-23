import { hasOwnerPermissions } from "../../auth/roles";
import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse, type AuthenticatedUser } from "../../auth/singleUserAuth";
import {
  createApproval,
  applyTemplateUpgrade,
  createCycle,
  controlledImportIdempotencyKey,
  createImportBatch,
  createSavedView,
  createTemplate,
  createWorkItem,
  deleteCycle,
  deleteWorkItem,
  deleteSavedView,
  decideApproval,
  evaluateAiRun,
  listOperations,
  materializeDueCycles,
  purgeRecycleItem,
  restoreRevision,
  restoreRecycleItem,
  runOrUpdateCycle,
  searchOperations,
  serializeOperationProjectCatalog,
  updateFileMetadata,
  updateTemplate,
  updateWorkItem,
  type OperationScope,
} from "../../../db/forgeOperations";
import { listCurrentOperationProjectCatalog, listProjectHubOptions } from "../../../db/projectHubs";
import { listConversationThreads } from "../../../db/messages";
import {
  claimAutomationRun,
  completeAutomationRun,
  createAutomationRule,
  manageAutomationRun,
  updateAutomationRule,
  evaluateAutomationEvent,
  materializeAutomationCandidates,
} from "../../../db/automations";
import { listUserProjectNotifications, markProjectNotificationRead } from "../../../db/projectNotifications";
import { listTenantUserDirectory } from "../../../db/tenantDirectory";
import { inboxFilter } from "../../../db/operationInbox";
import { DomainError, errorResponse, requestCorrelationId } from "../../../lib/server/httpErrors";
import { logServerEvent } from "../../../lib/server/safeLogger";

export const runtime = "edge";

function error(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function operationError(request: Request, cause: unknown) {
  return errorResponse({
    request,
    route: "/api/operations",
    error: cause,
    fallbackCode: "OPERATIONS_REQUEST_FAILED",
    fallbackMessage: "运营请求未完成。",
  });
}

async function activeUsername(value: unknown, session: AuthenticatedUser) {
  const requested = typeof value === "string" && value.trim() ? value.trim() : session.username;
  const directory = await listTenantUserDirectory(session);
  const matched = directory.find((item: { username: string; role: string }) => item.role !== "visitor" && item.username.toLowerCase() === requested.toLowerCase());
  if (!matched) {
    throw new DomainError({
      code: "OPERATIONS_VALIDATION_FAILED",
      status: 400,
      publicMessage: "负责人账号不存在、尚未启用，或当前只有访客权限。",
      reasonCode: "operation_assignee_inactive",
    });
  }
  return matched.username;
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return error("当前账号仅开放招聘工作台权限。", 403);
  const { resolveAccessManifest } = await import("../../auth/accessManifest");
  const access = (await resolveAccessManifest(session)).capabilities.operations;
  const query = request.nextUrl.searchParams.get("search")?.trim();
  if (query) {
    return NextResponse.json({ access, results: await searchOperations(session.username, session.role, query, session.accountGroup) });
  }
  const requestedScope = request.nextUrl.searchParams.get("tab") || "all";
  const allowedScopes = new Set<OperationScope>(["all", "overview", "inbox", "ai", "templates", "cycles", "files", "imports", "approvals", "revisions", "trash"]);
  const scope: OperationScope = allowedScopes.has(requestedScope as OperationScope) ? requestedScope as OperationScope : "all";
  const filter = scope === "inbox" ? inboxFilter(request.nextUrl.searchParams) : undefined;
  // Reading the recycle bin must never execute a global purge worker.
  const canWrite = access.canCreate || access.canEdit || access.canDelete;
  if (canWrite && ["all", "overview", "inbox", "cycles"].includes(scope)) await materializeDueCycles(session.username, session.role, session.accountGroup);
  if (canWrite && ["all", "overview"].includes(scope)) await materializeAutomationCandidates(session.username, session.role, session.accountGroup);
  const needsProjects = canWrite && ["all", "overview", "inbox", "templates", "cycles", "files", "imports", "approvals", "trash"].includes(scope);
  const needsDirectory = (access.canCreate || access.canEdit) && ["all", "inbox", "cycles", "approvals"].includes(scope);
  const needsNotifications = scope === "all" || scope === "overview";
  const cursor = request.nextUrl.searchParams.get("cursor")?.trim() || "";
  const limit = Math.max(20, Math.min(100, Number(request.nextUrl.searchParams.get("limit")) || 60));
  const [operations, projects, projectNotifications, messageThreads, directory] = await Promise.all([
    listOperations(session.username, session.role, scope, { cursor, limit, ...filter, focus: request.nextUrl.searchParams.get("focus") || "", actorId: session.userId, accountGroup: session.accountGroup }),
    !needsProjects
      ? Promise.resolve([])
      : hasOwnerPermissions(session.role) || scope === "templates" || scope === "all"
        ? listCurrentOperationProjectCatalog(session.username, session.role, session.accountGroup)
        : listProjectHubOptions(session.username, session.accountGroup),
    needsNotifications ? listUserProjectNotifications(session.username, session.role, session.accountGroup) : Promise.resolve([]),
    needsNotifications ? listConversationThreads(session.username, session.accountGroup) : Promise.resolve([]),
    needsDirectory ? listTenantUserDirectory(session) : Promise.resolve([]),
  ]);
  return NextResponse.json({
    access,
    ...operations,
    directory: directory.filter((item: { role: string }) => item.role !== "visitor"),
    projects: await serializeOperationProjectCatalog(session.username, session.role, projects, session.accountGroup),
    notifications: [
      ...projectNotifications.map((item: Record<string, unknown>) => ({ ...item, kind: "project", createdAt: String(item.createdAt ?? ""), href: `/projects?id=${encodeURIComponent(String(item.projectId ?? ""))}${item.deliverableId ? `&deliverable=${encodeURIComponent(String(item.deliverableId))}` : ""}` })),
      ...messageThreads.filter((item: { unreadCount: number }) => item.unreadCount > 0).map((item: { partnerUsername: string; unreadCount: number; lastMessage: string; lastMessageAt: string }) => ({ id: `message:${item.partnerUsername}`, kind: "message", title: `${item.partnerUsername} 发来 ${item.unreadCount} 条未读私信`, message: item.lastMessage, readAt: "", createdAt: item.lastMessageAt, href: `/messages?with=${encodeURIComponent(item.partnerUsername)}` })),
    ].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    session: { userId: session.userId, username: session.username, displayName: session.displayName, role: session.role },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return error("当前账号仅开放招聘工作台权限。", 403);
  if (session.role === "visitor") return error("访客只能查看，不能创建记录。", 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return error("无法读取提交内容。");
  Object.defineProperty(body, "__authenticatedActorId", { value: session.userId });
  try {
    const kind = String(body.kind ?? "");
    if (kind === "work-item") {
      body.assignedTo = await activeUsername(body.assignedTo, session);
      const item = await createWorkItem(session.username, session.role, body, session.accountGroup);
      if (String(item.projectId) && String(item.dueAt) && String(item.dueAt).slice(0, 10) < new Date().toISOString().slice(0, 10)) await evaluateAutomationEvent({ projectId: String(item.projectId), triggerType: "task_overdue", triggerEventId: `overdue:${item.id}:${new Date().toISOString().slice(0, 10)}`, triggeredBy: session.username, inputSnapshot: { entityType: "work-item", entityId: item.id, title: item.title, dueAt: item.dueAt, recipientUsername: item.assignedTo }, authorization: { username: session.username, role: session.role, accountGroup: session.accountGroup } }).catch(() => { logServerEvent("warn", { event: "automation.candidate.deferred", requestId: requestCorrelationId(request), route: "/api/operations", outcome: "retrying", reasonCode: "automation_candidate_retry_pending" }); });
      return NextResponse.json({ item }, { status: 201 });
    }
    if (kind === "automation-rule") {
      const rule = await createAutomationRule(session.username, session.role, body, session.accountGroup);
      return NextResponse.json({ rule }, { status: 201 });
    }
    if (kind === "template") return NextResponse.json({ template: await createTemplate(session.username, body, session.accountGroup) }, { status: 201 });
    if (kind === "cycle") {
      body.assignedTo = await activeUsername(body.assignedTo, session);
      const cycle = await createCycle(session.username, session.role, body, session.accountGroup);
      return NextResponse.json({ cycle }, { status: 201 });
    }
    if (kind === "approval") {
      const approval = await createApproval(session.username, session.role, {
        target: { kind: String(body.entityType || ""), id: String(body.entityId || "") },
        approverUsername: await activeUsername(body.approverUsername, session),
        title: body.title,
        evidence: body.evidence,
        dueAt: body.dueAt,
        __authenticatedActorId: session.userId,
      }, session.accountGroup);
      return NextResponse.json({ approval }, { status: 201 });
    }
    if (kind === "view") return NextResponse.json({ view: await createSavedView(session.username, body, session.accountGroup) }, { status: 201 });
    if (kind === "import") {
      try {
        const idempotencyKey = controlledImportIdempotencyKey(request.headers.get("Idempotency-Key"));
        const batch = await createImportBatch(session.username, session.role, body, idempotencyKey, session.userId, session.accountGroup);
        return NextResponse.json({ batch, idempotencyKey }, { status: 201, headers: { "Idempotency-Key": idempotencyKey } });
      } catch (cause) {
        return errorResponse({
          request,
          route: "/api/operations",
          error: cause,
          fallbackCode: "OPERATIONS_IMPORT_FAILED",
          fallbackMessage: "导入请求未完成。",
        });
      }
    }
    return error("无法识别要创建的记录类型。");
  } catch (cause) {
    return operationError(request, cause);
  }
}

async function handlePATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return error("当前账号仅开放招聘工作台权限。", 403);
  if (session.role === "visitor") return error("访客不能修改记录。", 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return error("无法读取提交内容。");
  Object.defineProperty(body, "__authenticatedActorId", { value: session.userId });
  try {
    const kind = String(body.kind ?? "");
    if (kind === "work-item") {
      if (body.assignedTo !== undefined) body.assignedTo = await activeUsername(body.assignedTo, session);
      const result = await updateWorkItem(session.username, session.role, body, session.accountGroup);
      if (result.projectId && result.dueAt && ["pending", "snoozed"].includes(result.status) && result.dueAt.slice(0, 10) < new Date().toISOString().slice(0, 10)) await evaluateAutomationEvent({ projectId: result.projectId, triggerType: "task_overdue", triggerEventId: `overdue:${result.id}:${new Date().toISOString().slice(0, 10)}`, triggeredBy: session.username, inputSnapshot: { entityType: "work-item", entityId: result.id, title: result.title, dueAt: result.dueAt, recipientUsername: result.assignedTo }, authorization: { username: session.username, role: session.role, accountGroup: session.accountGroup } }).catch(() => { logServerEvent("warn", { event: "automation.candidate.deferred", requestId: requestCorrelationId(request), route: "/api/operations", outcome: "retrying", reasonCode: "automation_candidate_retry_pending" }); });
    }
    else if (kind === "template") await updateTemplate(session.username, session.role, body, session.accountGroup);
    else if (kind === "template-upgrade") {
      await applyTemplateUpgrade(session.username, session.role, body, session.accountGroup);
    }
    else if (kind === "cycle") {
      await runOrUpdateCycle(session.username, session.role, body, session.accountGroup);
    }
    else if (kind === "approval") {
      await decideApproval(session.username, session.role, body, session.accountGroup);
    }
    else if (kind === "ai-run") await evaluateAiRun(session.username, session.role, body, session.accountGroup);
    else if (kind === "file") await updateFileMetadata(session.username, session.role, body, session.accountGroup);
    else if (kind === "revision") await restoreRevision(session.username, session.role, body, session.accountGroup);
    else if (kind === "automation-rule") await updateAutomationRule(session.username, session.role, body, session.accountGroup);
    else if (kind === "recycle") {
      const restored = await restoreRecycleItem(session.username, session.role, body, session.accountGroup);
      return NextResponse.json({updated:true,restored});
    }
    else if (kind === "automation-run") {
      if (body.action === "retry" || body.action === "cancel") {
        await manageAutomationRun(session.username, session.role, body, session.accountGroup);
        return NextResponse.json({ updated: true });
      }
      const claimed = await claimAutomationRun(session.username, session.role, body, session.accountGroup);
      if (!claimed.rejected) {
        try {
          await completeAutomationRun(claimed.capability, "executed", {});
        } catch (cause) {
          try { await completeAutomationRun(claimed.capability, "failed", {}); }
          catch {
            logServerEvent("warn", { event: "automation.failure.deferred", requestId: requestCorrelationId(request),
              route: "/api/operations", outcome: "retrying", reasonCode: "automation_claim_recovery_pending" });
          }
          throw cause;
        }
      }
    }
    else if (kind === "notification") {
      const updated = await markProjectNotificationRead({
        id: String(body.id || ""),
        projectId: String(body.projectId || ""),
        recipientUsername: session.username,
        recipientRole: session.role,
        accountGroup: session.accountGroup,
      });
      return NextResponse.json({ updated });
    }
    else return error("无法识别要修改的记录类型。");
    return NextResponse.json({ updated: true });
  } catch (cause) {
    return operationError(request, cause);
  }
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return error("当前账号仅开放招聘工作台权限。", 403);
  if (session.role === "visitor") return error("访客不能删除记录。", 403);
  const kind = request.nextUrl.searchParams.get("kind")?.trim();
  const id = request.nextUrl.searchParams.get("id")?.trim();
  try {
    if (kind === "work-item") {
      await deleteWorkItem(session.username, session.role, id, session.userId, session.accountGroup);
      return NextResponse.json({ deleted: true });
    }
    if (kind === "view") {
      await deleteSavedView(session.username, session.role, id, session.accountGroup);
      return NextResponse.json({ deleted: true });
    }
    if (kind === "cycle") {
      const result = await deleteCycle(session.username, session.role, id, session.userId, session.accountGroup);
      return NextResponse.json({ deleted: true, retainedInstances: result.retainedInstances });
    }
    if (kind === "recycle") {
      const entityType = request.nextUrl.searchParams.get("entityType")?.trim() ?? "";
      const result = await purgeRecycleItem(session.username, session.role, { id, entityType, __authenticatedActorId: session.userId }, session.accountGroup);
      return NextResponse.json({ deleted: true, result });
    }
    return error("无法识别要删除的记录类型。");
  } catch (cause) {
    return operationError(request, cause);
  }
}

export async function GET(request: NextRequest) {
  try { return await handleGET(request); } catch (cause) { return operationError(request, cause); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); } catch (cause) { return operationError(request, cause); }
}

export async function PATCH(request: NextRequest) {
  try { return await handlePATCH(request); } catch (cause) { return operationError(request, cause); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); } catch (cause) { return operationError(request, cause); }
}
