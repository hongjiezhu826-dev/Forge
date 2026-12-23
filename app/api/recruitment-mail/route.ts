import { analyzeDocument } from "../recruitment-os/route";
import { runAiRunNow } from "../../../features/ai/executionContext";
import { backgroundScheduler } from "../../../lib/server/backgroundTasks";
import { NextRequest, NextResponse } from "next/server";

import { hasOwnerPermissions } from "../../auth/roles";
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from "../../auth/singleUserAuth";
import {
  approveRecruitmentMailInbox,
  configureFeishuImapRecruitmentMail,
  deleteRecruitmentMailInbox,
  disconnectFeishuRecruitmentMail,
  getPersonalRecruitmentMailQueue,
  listRecruitmentMailWorkspace,
  mailPositionBatchSize,
  reconcileRecruitmentMailPositions,
  mergeRecruitmentMailInbox,
  reextractRecruitmentMailInbox,
  rejectRecruitmentMailInbox,
  setRecruitmentMailInboxStatus,
  syncFeishuRecruitmentMail,
  updateRecruitmentMailInbox,
} from "../../../db/recruitmentMail";
import { errorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown, max = 2_000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function invalid(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor" || session.role === "department_manager") {
    return NextResponse.json({ connection: null, inbox: [], runs: [], canManage: false });
  }
  try {
    const view = request.nextUrl.searchParams.get("view");
    if (view === "personal-queue") {
      const queue = await getPersonalRecruitmentMailQueue(session.username, session.accountGroup);
      return NextResponse.json({queue}, {headers:{"Cache-Control":"private, no-store"}});
    }
    if (view === "detail") {
      const id = text(request.nextUrl.searchParams.get("id"), 200);
      if (!id) return invalid("请选择一份简历。");
      const queue = request.nextUrl.searchParams.get("queue") === "unlinked" ? "unlinked" : undefined;
      const data = await listRecruitmentMailWorkspace(session.username, session.accountGroup, queue, id);
      const item = data.inbox[0];
      return item ? NextResponse.json({item}, {headers:{"Cache-Control":"private, no-store"}}) : invalid("这份简历已移除或当前账号无法查看。", 404);
    }
    return NextResponse.json({ ...(await listRecruitmentMailWorkspace(session.username, session.accountGroup, view === "unlinked" || view === "workspace" || view === "workspace-unlinked" ? view : undefined)), canManage: true }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse({ request, route: '/api/recruitment-mail', error, fallbackCode: 'RECRUITMENT_MAIL_READ_FAILED', fallbackMessage: '暂时无法读取招聘邮箱。' });
  }
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "visitor") return invalid("当前角色不能连接或处理招聘邮箱。", 403);
  const body = record(await request.json().catch(() => null));
  const action = text(body.action, 80);
  try {
    if (action === "reconcile_positions") {
      if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > mailPositionBatchSize || !body.ids.every((id): id is string => typeof id === "string" && !!id && id.length <= 200))
        return invalid("请选择本邮箱中的一批简历。");
      return NextResponse.json(await reconcileRecruitmentMailPositions(session.username, body.ids, session.accountGroup), {headers:{"Cache-Control":"private, no-store"}});
    }
    if (action === "save_settings") {
      const connection = await configureFeishuImapRecruitmentMail({
        username: session.username,
        email: text(body.email, 320),
        appPassword: text(body.appPassword, 500),
        folderId: text(body.folderId, 240) || "INBOX",
      }, session.accountGroup);
      return NextResponse.json({ connection });
    }
    if (action === "sync") {
      const schedule=backgroundScheduler();
      const result=await syncFeishuRecruitmentMail(session.username,session.accountGroup,schedule);
      return NextResponse.json({result},{status:202});
    }
    if (action === "disconnect") {
      return NextResponse.json({ disconnected: await disconnectFeishuRecruitmentMail(session.username, session.accountGroup) });
    }
    const id = text(body.id, 200);
    if (!id) return invalid("缺少简历收件箱记录 ID。");
    if (action === "resolve_position") {
      if (!Object.hasOwn(body, "jobId") || (body.jobId !== null && !text(body.jobId, 200))) return invalid("请选择有效岗位，或明确选择仅入人才库。");
      const result = await updateRecruitmentMailInbox(id, {linkedJobIds: body.jobId === null ? [] : [text(body.jobId, 200)], expectedUpdatedAt: text(body.expectedUpdatedAt, 80)}, session.username, hasOwnerPermissions(session.role), session.accountGroup);
      return result ? NextResponse.json(result) : invalid("没有找到这份简历。", 404);
    }
    if (action === "update") {
      const result = await updateRecruitmentMailInbox(id, record(body.value), session.username, hasOwnerPermissions(session.role), session.accountGroup);
      return result ? NextResponse.json(result) : invalid("没有找到这份简历。", 404);
    }
    if (action === "reextract") {
      const result = await reextractRecruitmentMailInbox(id, session.username, text(body.extractedText, 20_000), session.accountGroup, text(body.expectedUpdatedAt, 80));
      return result ? NextResponse.json(result) : invalid("没有找到这份简历。", 404);
    }
    if (action === "delete") {
      const result = await deleteRecruitmentMailInbox(id, session.username, session.accountGroup);
      return result ? NextResponse.json(result) : invalid("没有找到这份简历。", 404);
    }
    if (action === "approve") {
      const result=await approveRecruitmentMailInbox(id, session.username, session.accountGroup, { ...(Object.hasOwn(body, "jobId") ? { jobId: body.jobId === null ? null : text(body.jobId, 200) } : {}), expectedUpdatedAt: text(body.expectedUpdatedAt, 80), confirmNew: body.confirmNew === true, confirmedDuplicateIds: Array.isArray(body.confirmedDuplicateIds) ? body.confirmedDuplicateIds.filter((v): v is string => typeof v === "string") : [] });
      if ("replayed" in result && result.replayed) return NextResponse.json(result,{headers:{"Cache-Control":"private, no-store"}});
      try {
        const run=await analyzeDocument({userId:session.userId,username:session.username,displayName:session.displayName,role:session.role,accountGroup:session.accountGroup}, {documentId:result.operatingSystem.documentId});
        try { backgroundScheduler()(runAiRunNow(run.ref)); } catch { /* The durable run remains available to the recovery worker. */ }
        return NextResponse.json({...result,run},{headers:{"Cache-Control":"private, no-store"}});
      } catch {
        return NextResponse.json({...result,warning:"已加入人才库，自动提取未能启动。请在人才档案中重新提取简历字段。"},{headers:{"Cache-Control":"private, no-store"}});
      }
    }
    if (action === "analyze" || action === "analyze_and_approve") {
      return invalid("简历收件箱仅办理入库审核。岗位匹配分析请在候选人申请中发起。",410);
    }
    if (action === "reject") {
      return NextResponse.json({ item: await rejectRecruitmentMailInbox(id, session.username, session.accountGroup) });
    }
    if (action === "merge") {
      const targetTalentId = text(body.targetTalentId, 200);
      if (!targetTalentId) return invalid("请选择要合并的人才档案。");
      if (targetTalentId.startsWith("candidate:")) return NextResponse.json(await approveRecruitmentMailInbox(id, session.username, session.accountGroup, {modernCandidateId: targetTalentId.slice(10), ...(Object.hasOwn(body, "jobId") ? {jobId: body.jobId === null ? null : text(body.jobId, 200)} : {}), expectedUpdatedAt: text(body.expectedUpdatedAt, 80)}));
      return NextResponse.json(await mergeRecruitmentMailInbox(id, targetTalentId, session.username, hasOwnerPermissions(session.role), session.accountGroup, { ...(Object.hasOwn(body, "jobId") ? { jobId: body.jobId === null ? null : text(body.jobId, 200) } : {}), expectedUpdatedAt: text(body.expectedUpdatedAt, 80) }));
    }
    if (action === "ignore" || action === "retry") {
      const item = await setRecruitmentMailInboxStatus(id, action === "ignore" ? "ignored" : "needs_review", session.username, session.accountGroup);
      return item ? NextResponse.json({ item }) : invalid("没有找到这份简历。", 404);
    }
    return invalid("不支持的招聘邮箱操作。");
  } catch (error) {
    return errorResponse({ request, route: "/api/recruitment-mail", error, fallbackCode: "RECRUITMENT_MAIL_OPERATION_FAILED", fallbackMessage: "招聘邮箱操作暂时不可用。" });
  }
}
