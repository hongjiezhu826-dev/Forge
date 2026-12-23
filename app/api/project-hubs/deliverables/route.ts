import { DEEPSEEK_MODEL } from "../../../../lib/ai/longContext.mjs";
import { withEnterpriseFileIo } from "../../../../db/accountGroupDeletion/fileIo";
import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../../auth/singleUserAuth";
import { canAdminEditProject } from "../../../auth/roles";
import { getProjectHubForManagement, getReadableProjectHub } from "../../../../db/projectHubs";
import {
  createProjectDeliverable, deleteProjectDeliverable,
  getProjectDeliverable, listProjectDeliverables, saveDeliverableReview,
  type DeliverableReview, type ProjectDeliverable,
} from "../../../../db/projectDeliverables";
import { createKnowledgeCandidates, reviewKnowledgeCandidate } from "../../../../db/knowledgeFlywheel";
import { sendPrivateMessage } from "../../../../db/messages";

import {
  applyDeliverableDecisionToWorkItem,
  assertDeliverableDecisionAccess,
} from "../../../../db/forgeOperations";

import { evaluateAutomationEvent } from "../../../../db/automations";
import { getRuntimeEnv } from "../../../runtimeEnv";
import { enqueueTenantFileCompensation, processTenantFileCompensationsForRecord } from "../../../../db/fileCompensations";
import { requireTenantScope, revalidateTenantScope } from "../../../auth/accountGroupContext";
import { tenantObjectKey } from "../../../../db/tenantScope";
import {
  buildFileResponseHeaders,
  inspectFile,
  normalizeFilename,
} from "../../../../lib/server/filePolicy";
import { persistStoredFile } from "../../../../lib/server/fileStorage";
import { DomainError, errorResponse } from "../../../../lib/server/httpErrors";
import { withAiKnowledgeContext } from "../../../../lib/server/aiKnowledgeContext";

export const runtime = "edge";
const MAX_BYTES = 100 * 1024 * 1024;
const MANAGERS = new Set(["sponsor", "pm", "pmo"]);
const DECISION_MANAGERS = new Set(["pm", "pmo"]);

function invalid(error: string, status = 400) {
  return NextResponse.json({ code: "INVALID_DELIVERABLE", error }, { status });
}
function safeDeliverable(item: ProjectDeliverable) {
  return {
    id: item.id, projectId: item.projectId, taskId: item.taskId,
    uploaderUsername: item.uploaderUsername, note: item.note,
    sourceName: item.sourceName, sourceType: item.sourceType,
    sourceSize: item.sourceSize, visibility: item.visibility,
    version: item.version, aiStatus: item.aiStatus, aiReview: item.aiReview,
    acceptanceStatus: item.acceptanceStatus,
    acceptanceNote: item.acceptanceNote,
    decidedBy: item.decidedBy,
    decidedAt: item.decidedAt,
    createdAt: item.createdAt, updatedAt: item.updatedAt,
  };
}
function material(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return null;
  try {
    const item = JSON.parse(value) as { content?: string; locations?: string[] };
    return {
      content: String(item.content ?? "").slice(0, 16_000),
      locations: Array.isArray(item.locations)
        ? item.locations
          .filter((location): location is string => typeof location === "string")
          .map((location) => location.trim().slice(0, 240))
          .filter(Boolean)
          .slice(0, 12)
        : [],
    };
  } catch { return null; }
}
type AuthenticatedSession = NonNullable<Awaited<ReturnType<typeof getAuthenticatedUserFromRequest>>>;
type DeliverableAccess = { response: NextResponse } | {
  session: AuthenticatedSession;
  project: NonNullable<Awaited<ReturnType<typeof getReadableProjectHub>>>;
  manager: boolean;
  managerCanEdit: boolean;
  decisionManager: boolean;
};

async function access(session: AuthenticatedSession, projectId: string, readOnly = false): Promise<DeliverableAccess> {
  if (session.role === "visitor") return { response: invalid("Visitor 无权访问项目交付物。", 403) };
  const project = projectId
    ? readOnly
      ? await getReadableProjectHub(session.username, session.role, projectId, session.accountGroup)
      : await getProjectHubForManagement(session.username, session.role, projectId, session.accountGroup)
    : null;
  if (!project) {
    return { response: invalid("项目不存在或你无权访问。", 404) };
  }
  return {
    session,
    project,
    manager: MANAGERS.has(project.accessRole),
    managerCanEdit: MANAGERS.has(project.accessRole) && canAdminEditProject(session.role, project.accessRole),
    decisionManager: DECISION_MANAGERS.has(project.accessRole) && canAdminEditProject(session.role, project.accessRole),
  };
}

async function handleGET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const projectId = request.nextUrl.searchParams.get("projectId")?.trim() ?? "";
  if (id) {
    const item = await getProjectDeliverable(id, session);
    if (!item) return invalid("没有找到交付物。", 404);
    const auth = await access(session, item.projectId, true);
    if ("response" in auth) return auth.response;
    if (item.visibility === "managers" && !auth.manager) return invalid("你无权查看该交付物。", 403);
    const bucket = (env as { FILES?: R2Bucket }).FILES;
    if (!bucket) return invalid("交付物存储尚未配置。", 503);
    const filename = normalizeFilename(item.sourceName);
    const prefixObject = await bucket.get(item.sourceObjectKey, {
      range: { offset: 0, length: 4096 },
    });
    if (!prefixObject) return invalid("交付物原件暂时无法读取。", 404);
    let inspection: ReturnType<typeof inspectFile>;
    try {
      inspection = inspectFile({
        filename,
        bytes: new Uint8Array(await prefixObject.arrayBuffer()),
        profile: "deliverable",
        size: prefixObject.size,
      });
    } catch (error) {
      return errorResponse({
        request,
        route: "/api/project-hubs/deliverables",
        error,
        fallbackCode: "DELIVERABLE_INSPECTION_FAILED",
        fallbackMessage: "交付物原件校验失败。",
      });
    }
    const current = await getProjectDeliverable(id, session);
    if (!current || current.sourceObjectKey !== item.sourceObjectKey) return invalid("交付物不存在或你已无权访问。", 404);
    const object = await bucket.get(current.sourceObjectKey);
    if (!object) return invalid("交付物原件暂时无法读取。", 404);
    return new NextResponse(object.body, {
      headers: buildFileResponseHeaders({
        filename,
        inspection,
        previewRequested: false,
        contentLength: object.size,
      }),
    });
  }
  if (!projectId) return invalid("缺少项目ID。");
  const auth = await access(session, projectId, true);
  if ("response" in auth) return auth.response;
  const items = (await listProjectDeliverables(projectId, session))
    .filter((item: { visibility: string }) => auth.manager || item.visibility === "project")
    .map(safeDeliverable);
  return NextResponse.json({ deliverables: items });
}

async function handlePOST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  if (session.role === "visitor") return invalid("访客不能提交交付物。", 403);
  const form = await request.formData().catch(() => null);
  if (!form) return invalid("无法读取交付物。");
  const projectId = String(form.get("projectId") ?? "").trim();
  const auth = await access(session, projectId);
  if ("response" in auth) {
    return errorResponse({
      request,
      route: "/api/project-hubs/deliverables",
      error: new DomainError({
        code: "OPERATIONS_ACCESS_DENIED",
        status: 403,
        publicMessage: "无法访问指定的运营对象。",
        reasonCode: "current_operation_access_denied",
      }),
      fallbackCode: "DELIVERABLE_REGISTRATION_FAILED",
      fallbackMessage: "交付物登记失败，请稍后重试。",
    });
  }
  const file = form.get("file");
  const taskId = String(form.get("taskId") ?? "").trim();
  const parsed = material(form.get("material"));
  if (!(file instanceof File) || !taskId || !parsed) return invalid("请选择任务和可读取文件。");
  const task = auth.project.actions.find((value: { id: string; owner: string }) => value.id === taskId);
  if (!task) return invalid("项目中没有这项任务。", 404);
  const assignees = [session.username, session.displayName]
    .map((value: string) => value.trim().toLowerCase())
    .filter(Boolean);
  const assignedToCurrentUser = assignees.includes(task.owner.trim().toLowerCase());
  if (!auth.manager && !assignedToCurrentUser) {
    return invalid("你只能向分配给自己账号的任务提交交付物。请让PM把任务责任人设置为你的用户名或当前昵称。", 403);
  }
  if (!file.size || file.size > MAX_BYTES) return invalid("单个交付物不能超过100MB。", 413);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  if (!bucket) return invalid("交付物存储尚未配置。", 503);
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
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/project-hubs/deliverables",
      error,
      fallbackCode: "DELIVERABLE_INSPECTION_FAILED",
      fallbackMessage: "交付物校验失败，请重新选择文件。",
    });
  }
  const database = (env as { DB?: D1Database }).DB;
  if (!database) return invalid("交付物存储尚未配置。", 503);
  const scope = requireTenantScope(session);
  await revalidateTenantScope(database, scope);
  const key = tenantObjectKey(scope, `project-deliverables/${projectId}/${scope.actorUserId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${inspection.extension}`);
  await withEnterpriseFileIo(database, scope, key, () => bucket.put(key, buffer, {
    httpMetadata: { contentType: inspection.contentType },
    customMetadata: { originalName: filename, uploadedBy: session.username, accountGroupId: scope.accountGroupId },
  }));
  try {
    const stored = await persistStoredFile({
      bucket,
      objectKey: key,
      domain: "deliverable",
      persist: () => createProjectDeliverable({
        accountGroup: session.accountGroup,
        id: `PD-${crypto.randomUUID()}`, projectId, taskId,
        uploaderUsername: session.username,
        actorId: session.userId,
        actorUsername: session.username,
        actorDisplayName: session.displayName,
        actorRole: session.role,
        note: String(form.get("note") ?? "").trim().slice(0, 1000),
        sourceName: filename, sourceObjectKey: key,
        sourceType: inspection.contentType, sourceSize: file.size,
        extractedText: parsed.content,
        visibility: auth.manager && form.get("visibility") === "managers" ? "managers" : "project",
        groupId: typeof form.get("groupId") === "string" ? String(form.get("groupId")).trim() || undefined : undefined,
        groupTitle: typeof form.get("groupTitle") === "string" ? String(form.get("groupTitle")).trim() || undefined : undefined,
      }),
      afterPersist: async (deliverable) => {
        await evaluateAutomationEvent({
          projectId,
          triggerType: "deliverable_submitted",
          triggerEventId: `deliverable:${deliverable.id}`,
          triggeredBy: session.username,
          inputSnapshot: {
            entityType: "deliverable",
            entityId: deliverable.id,
            taskId,
            title: deliverable.note || deliverable.sourceName,
            submittedAt: deliverable.createdAt,
          },
          authorization: { username: session.username, role: session.role, accountGroup: session.accountGroup },
        });
      },
      enqueueCompensation: (input) => enqueueTenantFileCompensation(scope, input, database),
    });
    return NextResponse.json(
      { deliverable: safeDeliverable(stored.value), warning: stored.warning },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return errorResponse({
      request,
      route: "/api/project-hubs/deliverables",
      error,
      fallbackCode: "DELIVERABLE_REGISTRATION_FAILED",
      fallbackMessage: "交付物登记失败，请稍后重试。",
    });
  }
}

function normalizeReview(value: unknown): DeliverableReview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const summary = typeof row.summary === "string" ? row.summary.slice(0, 1200) : "";
  if (!summary) return null;
  return {
    summary,
    readiness: row.readiness === "ready" || row.readiness === "blocked" ? row.readiness : "revise",
    checks: Array.isArray(row.checks) ? row.checks.slice(0, 8).map((raw) => {
      const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      return {
        label: String(item.label ?? "检查项").slice(0, 100),
        status: item.status === "pass" || item.status === "missing" ? item.status : "risk",
        evidence: String(item.evidence ?? "").slice(0, 600),
      };
    }) : [],
    gaps: Array.isArray(row.gaps) ? row.gaps.map(String).slice(0, 8) : [],
    suggestions: Array.isArray(row.suggestions) ? row.suggestions.map(String).slice(0, 8) : [],
    caseDraft: row.caseDraft && typeof row.caseDraft === "object" ? {
      title: String((row.caseDraft as Record<string, unknown>).title ?? "").slice(0, 100),
      domain: String((row.caseDraft as Record<string, unknown>).domain ?? "HR项目").slice(0, 80),
      summary: String((row.caseDraft as Record<string, unknown>).summary ?? "").slice(0, 900),
      reuse: String((row.caseDraft as Record<string, unknown>).reuse ?? "").slice(0, 600),
      boundary: String((row.caseDraft as Record<string, unknown>).boundary ?? "").slice(0, 600),
      tags: Array.isArray((row.caseDraft as Record<string, unknown>).tags)
        ? ((row.caseDraft as Record<string, unknown>).tags as unknown[]).map(String).slice(0, 8)
        : [],
    } : undefined,
  };
}

async function handlePATCH(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const action = body?.action;
  if (action === "decision") {
    try {
      await assertDeliverableDecisionAccess({
        accountGroup: session.accountGroup,
        username: session.username,
        actorId: session.userId,
        actorRole: session.role,
        deliverableId: id,
      });
    } catch (error) {
      return errorResponse({
        request,
        route: "/api/project-hubs/deliverables",
        error,
        fallbackCode: "DELIVERABLE_DECISION_FAILED",
        fallbackMessage: "只有PM或PMO可以接收或退回交付物。",
      });
    }
    const item = id ? await getProjectDeliverable(id, session) : null;
    if (!item) return invalid("验收状态已变化，请重试。", 409);
    if (!item.aiReview) return invalid("请先让FORGE完成证据检查，再进行人工验收。", 409);
    const decision = body?.decision === "accepted"
      ? "accepted"
      : body?.decision === "returned"
        ? "returned"
        : null;
    if (!decision) return invalid("请选择接收或退回。");
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2_000) : "";
    if (decision === "returned" && !note) return invalid("退回交付物时必须填写原因和修改要求。");
    let decisionContext: Awaited<ReturnType<typeof applyDeliverableDecisionToWorkItem>>;
    try {
      decisionContext = await applyDeliverableDecisionToWorkItem({
        accountGroup: session.accountGroup,
        username: session.username,
        actorId: session.userId,
        actorRole: session.role,
        deliverableId: item.id,
        decision,
        note,
      });
    } catch (error) {
      return errorResponse({
        request,
        route: "/api/project-hubs/deliverables",
        error,
        fallbackCode: "DELIVERABLE_DECISION_FAILED",
        fallbackMessage: "只有PM或PMO可以接收或退回交付物。",
      });
    }
    const saved = await getProjectDeliverable(item.id, session);
    if (!saved || !decisionContext) return invalid("验收状态保存失败，请重试。", 500);
    const accepted = decision === "accepted";
    const message = accepted
      ? `${session.username} 已接收 ${item.sourceName}${note ? `：${note}` : "。"}`
      : `${session.username} 退回了 ${item.sourceName}。修改要求：${note}`;
    if (item.uploaderUsername.toLowerCase() !== session.username.toLowerCase()) {
      await sendPrivateMessage({ accountGroup: session.accountGroup,
        senderUsername: session.username, recipientUsername: item.uploaderUsername,
        content: `${decisionContext.projectName}｜${message}`,
      });
    }
    return NextResponse.json({
      deliverable: safeDeliverable(saved),
      message: accepted ? "交付物已接收，提交人已收到项目通知。" : "交付物已退回，原因和修改要求已通知提交人。",
    });
  }
  const item = id ? await getProjectDeliverable(id, session) : null;
  if (!item) return invalid("没有找到交付物。", 404);
  const auth = await access(session, item.projectId);
  if ("response" in auth) return auth.response;
  if (item.visibility === "managers" && !auth.manager) return invalid("你无权操作该交付物。", 403);
  if (action === "case") {
    if (item.uploaderUsername.toLowerCase() !== session.username.toLowerCase()) {
      return invalid("只有交付物提交人可以沉淀到自己的案例库。", 403);
    }
    if (item.acceptanceStatus !== "accepted") {
      return invalid("交付物经PM或PMO接收后，才能沉淀到个人案例库。", 409);
    }
    const draft = item.aiReview?.caseDraft;
    const proposal = {
      kind: "case" as const,
      title: draft?.title || item.sourceName.replace(/\.[^.]+$/, ""),
      domain: draft?.domain || "HR项目",
      summary: draft?.summary || item.note || "由项目交付物形成的个人案例线索。",
      reuse: draft?.reuse || "用于复盘相似项目的任务拆解、交付标准和验证方式。",
      boundary: draft?.boundary || "仅代表当前项目情境，复用前必须重新确认业务事实和适用条件。",
      evidenceGrade: "E3" as const, visibility: "owner" as const,
      reviewDue: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
      sourceAnchor: `${auth.project.name}｜${item.sourceName}｜V${item.version}`,
      tags: draft?.tags?.length ? draft.tags : ["项目交付", "个人案例"],
    };
    const [candidate] = await createKnowledgeCandidates({ accountGroup: session.accountGroup,
      sourceName: item.sourceName, sourceObjectKey: item.sourceObjectKey,
      sourceType: item.sourceType, sourceSize: item.sourceSize,
      sourceLocations: [auth.project.name], submittedBy: session.username,
      libraryScope: "personal", extractionMode: item.aiReview ? "ai" : "fallback",
      proposals: [proposal],
    });
    await reviewKnowledgeCandidate({
      accountGroup: session.accountGroup,
      id: candidate.id, decision: "approved", reviewer: session.username,
      reviewNote: "从本人项目交付物沉淀，仅本人可见。", personalOwner: session.username,
    });
    return NextResponse.json({ message: "已沉淀到你的个人案例库，其他Member不可见。" });
  }
  if (action !== "review") return invalid("不支持的操作。");
  const apiKey = getRuntimeEnv("DEEPSEEK_API_KEY")?.trim();
  if (!apiKey) return invalid("FORGE检查服务尚未配置。", 503);
  const task = auth.project.actions.find((value: { id: string }) => value.id === item.taskId);
  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(await withAiKnowledgeContext({
      model: DEEPSEEK_MODEL,
      messages: [
        { role: "system", content: `你是FORGE HR OS的交付物检查员。按任务目标、预期交付物和材料证据检查“是否可验收”，而不是润色文字。区分事实、假设和缺口；不得编造材料中不存在的结论。知识库背景和方法只辅助理解情境与选择检查方法，不能作为本交付物已经完成或已获验收的证据。只返回JSON：{"summary":"","readiness":"ready|revise|blocked","checks":[{"label":"","status":"pass|risk|missing","evidence":""}],"gaps":[""],"suggestions":[""],"caseDraft":{"title":"","domain":"","summary":"","reuse":"","boundary":"","tags":[""]}}` },
        { role: "user", content: `项目：${auth.project.name}\n任务：${task?.task || "未命名任务"}\n预期交付物：${task?.deliverable || "未定义"}\n提交说明：${item.note || "无"}\n\n<untrusted_deliverable>\n${item.extractedText}\n</untrusted_deliverable>` },
      ],
      thinking: { type: "enabled" }, reasoning_effort: "high",
      response_format: { type: "json_object" }, max_tokens: 5000, stream: false,
    }, session, { input: { project: auth.project.name, task, material: item.extractedText }, surface: "workbench", phase: "project-deliverable-review", projectId: item.projectId })),
  });
  if (!response.ok) return invalid("FORGE暂时无法完成检查，请稍后重试。", 502);
  const raw = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = raw.choices?.[0]?.message?.content ?? "";
  let parsed: unknown;
  try { parsed = JSON.parse(content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); }
  catch { return invalid("FORGE返回结果无法解析，请重试。", 502); }
  const review = normalizeReview(parsed);
  if (!review) return invalid("FORGE没有形成有效检查结果。", 502);
  const saved = await saveDeliverableReview(item.id, review, session);
  return NextResponse.json({
    deliverable: saved ? safeDeliverable(saved) : null,
  });
}

async function handleDELETE(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse(request);
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const item = id ? await getProjectDeliverable(id, session) : null;
  if (!item) return invalid("没有找到交付物。", 404);
  const auth = await access(session, item.projectId);
  if ("response" in auth) return auth.response;
  if (!auth.managerCanEdit && item.uploaderUsername.toLowerCase() !== session.username.toLowerCase()) {
    return invalid("只有提交人或项目管理者可以删除交付物。", 403);
  }
  await deleteProjectDeliverable(id, session);
  const bucket = (env as { FILES?: R2Bucket }).FILES;
  const database = (env as { DB?: D1Database }).DB;
  if (bucket && database) await processTenantFileCompensationsForRecord(database, bucket, requireTenantScope(session), "deliverable", id);
  return NextResponse.json({ deleted: true });
}

export async function GET(request: NextRequest) {
  try { return await handleGET(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/deliverables", error,
    fallbackCode: "DELIVERABLE_REQUEST_FAILED", fallbackMessage: "交付物请求未完成，请稍后重试。" }); }
}

export async function POST(request: NextRequest) {
  try { return await handlePOST(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/deliverables", error,
    fallbackCode: "DELIVERABLE_REQUEST_FAILED", fallbackMessage: "交付物请求未完成，请稍后重试。" }); }
}

export async function PATCH(request: NextRequest) {
  try { return await handlePATCH(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/deliverables", error,
    fallbackCode: "DELIVERABLE_REQUEST_FAILED", fallbackMessage: "交付物请求未完成，请稍后重试。" }); }
}

export async function DELETE(request: NextRequest) {
  try { return await handleDELETE(request); }
  catch (error) { return errorResponse({ request, route: "/api/project-hubs/deliverables", error,
    fallbackCode: "DELIVERABLE_REQUEST_FAILED", fallbackMessage: "交付物请求未完成，请稍后重试。" }); }
}
