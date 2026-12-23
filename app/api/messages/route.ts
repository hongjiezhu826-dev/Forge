import { hasOwnerPermissions } from "../../auth/roles";
import { NextRequest, NextResponse } from "next/server";

import {
  getAuthenticatedUserFromRequest,
  unauthorizedResponse,
} from "../../auth/singleUserAuth";
import { listTenantUserDirectory } from "../../../db/tenantDirectory";
import {
  clearConversationForUser,
  getUnreadMessageCounts,
  hideMessageForUser,
  listConversation,
  listConversationThreads,
  sendPrivateMessage,
  type ConversationThreadSummary,
} from "../../../db/messages";
import { DomainError, errorResponse } from "../../../lib/server/httpErrors";

export const runtime = "edge";

function invalid(error: string, status = 400) {
  return NextResponse.json({ code: "INVALID_MESSAGE", error }, { status });
}

async function readWithDeadline<T>(work: Promise<T>, fallback: T, waitMs = 3_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then((value) => ({ value, degraded: false })),
      new Promise<{ value: T; degraded: boolean }>((resolve) => {
        timer = setTimeout(
          () => resolve({ value: fallback, degraded: true }),
          waitMs,
        );
      }),
    ]);
  } catch (error) {
    if (error instanceof DomainError) throw error;
    return { value: fallback, degraded: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function unreadFromThreads(threads: ConversationThreadSummary[]) {
  return Object.fromEntries(
    threads
      .filter((thread) => thread.unreadCount > 0)
      .map((thread) => [
        thread.partnerUsername.toLowerCase(),
        thread.unreadCount,
      ]),
  );
}

function visitorVisibleThreads(
  threads: ConversationThreadSummary[],
  role: string,
  directory: Awaited<ReturnType<typeof listTenantUserDirectory>>,
) {
  if (role !== "visitor") return threads;
  const ownerNames = new Set(
    directory
      .filter((user) => hasOwnerPermissions(user.role))
      .map((user) => user.username.toLowerCase()),
  );
  return threads.filter(
    (thread) =>
      ownerNames.has(thread.partnerUsername.toLowerCase()) &&
      thread.lastMessageType !== "recruitment_card",
  );
}

async function getMessages(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  if (request.nextUrl.searchParams.get("summary") === "unread") {
    const unread = await readWithDeadline(
      getUnreadMessageCounts(session.username, session.accountGroup),
      {} as Record<string, number>,
      2_000,
    );
    const directory = session.role === "visitor" ? await listTenantUserDirectory(session) : [];
    const unreadCounts = session.role === "visitor"
      ? Object.fromEntries(
          Object.entries(unread.value).filter(([username]) =>
            directory.some((user) => hasOwnerPermissions(user.role) && user.username.toLowerCase() === username),
          ),
        )
      : unread.value;
    return NextResponse.json({
      unreadCounts,
      degraded: unread.degraded,
    });
  }
  const partner = request.nextUrl.searchParams.get("with")?.trim() ?? "";
  const directory = (await listTenantUserDirectory(session)).filter(
    (user) =>
      user.username.toLowerCase() !== session.username.toLowerCase() &&
      (session.role !== "visitor" || hasOwnerPermissions(user.role)),
  );
  if (!partner) {
    const threadResult = await readWithDeadline(
      listConversationThreads(session.username, session.accountGroup),
      [] as ConversationThreadSummary[],
    );
    const threads = visitorVisibleThreads(threadResult.value, session.role, directory);
    return NextResponse.json({
      directory,
      unreadCounts: unreadFromThreads(threads),
      threads,
      degraded: threadResult.degraded,
    });
  }
  const allowedPartner = directory.find(
    (user) => user.username.toLowerCase() === partner.toLowerCase(),
  );
  if (!allowedPartner) return invalid("没有找到这个站内账号。", 404);
  const conversationResult = await readWithDeadline(
    listConversation({ accountGroup: session.accountGroup,
      username: session.username,
      partner: allowedPartner.username,
    }),
    [],
  );
  const refreshedThreads = await readWithDeadline(
    listConversationThreads(session.username, session.accountGroup),
    [] as ConversationThreadSummary[],
  );
  const threads = visitorVisibleThreads(refreshedThreads.value, session.role, directory);
  const messages = session.role === "visitor"
    ? conversationResult.value.filter((message) => message.messageType !== "recruitment_card")
    : conversationResult.value;
  return NextResponse.json({
    directory,
    unreadCounts: {
      ...unreadFromThreads(threads),
      [allowedPartner.username.toLowerCase()]: 0,
    },
    threads,
    messages,
    partner: allowedPartner,
    degraded:
      conversationResult.degraded || refreshedThreads.degraded,
  });
}

async function postMessage(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return invalid("无法读取私信内容。");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return invalid("私信格式不正确。");
  }
  const record = payload as Record<string, unknown>;
  const recipient =
    typeof record.recipient === "string" ? record.recipient.trim() : "";
  const content = typeof record.content === "string" ? record.content.trim() : "";
  const messageType = record.messageType === "recruitment_card" ? "recruitment_card" : "text";
  if (!recipient || (!content && messageType === "text")) return invalid("请选择联系人并填写消息。");
  if (content.length > 2_000) return invalid("单条私信不能超过2000字。");
  if (recipient.toLowerCase() === session.username.toLowerCase()) {
    return invalid("不能给自己发送私信。");
  }
  const account = (await listTenantUserDirectory(session)).find((contact) => contact.username.toLowerCase() === recipient.toLowerCase());
  if (!account) return invalid("没有找到这个站内账号。", 404);
  if (session.role === "visitor" && !hasOwnerPermissions(account.role)) {
    return invalid("Visitor 只能与 Owner 私信。", 403);
  }
  if (session.role === "visitor" && messageType === "recruitment_card") {
    return invalid("Visitor 不能发送招聘卡片。", 403);
  }
  try {
    let referenceId = "";
    let metadata: Record<string, string> = {};
    if (messageType === "recruitment_card") {
      const referenceKind = record.referenceKind === "job" ? "job" : record.referenceKind === "candidate" ? "candidate" : "";
      referenceId = typeof record.referenceId === "string" ? record.referenceId.trim().slice(0, 160) : "";
      if (!referenceKind || !referenceId) return invalid("请选择要分享的候选人或岗位卡片。");
      metadata = { kind: "recruitment_card", referenceKind };
    }
    const message = await sendPrivateMessage({ accountGroup: session.accountGroup,
      senderUsername: session.username,
      recipientUsername: account.username,
      content,
      messageType,
      referenceId,
      metadata,
    });
    return NextResponse.json({ message }, { status: 201 });
  } catch (error) {
    return errorResponse({ request, route: "/api/messages", error, fallbackCode: "MESSAGE_STORAGE_UNAVAILABLE", fallbackMessage: "私信暂时无法保存，请稍后重试。" });
  }
}

async function deleteMessage(request: NextRequest) {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return unauthorizedResponse();
  if (session.role === "recruitment_specialist") return NextResponse.json({ code: "FORBIDDEN", error: "当前账号仅开放招聘工作台权限。" }, { status: 403 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return invalid("无法读取删除操作。");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return invalid("删除操作格式不正确。");
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.messageId === "string" && record.messageId) {
    const ok = await hideMessageForUser({ accountGroup: session.accountGroup,
      username: session.username,
      messageId: record.messageId,
    });
    return ok
      ? NextResponse.json({ ok: true })
      : invalid("没有找到这条私信。", 404);
  }
  if (record.clear === true && typeof record.partner === "string") {
    const partner = (await listTenantUserDirectory(session)).find((contact) => contact.username.toLowerCase() === String(record.partner).toLowerCase());
    if (session.role === "visitor" && !hasOwnerPermissions(partner?.role)) {
      return invalid("Visitor 只能清除与 Owner 的私信。", 403);
    }
    await clearConversationForUser({ accountGroup: session.accountGroup,
      username: session.username,
      partner: partner?.username ?? record.partner,
    });
    return NextResponse.json({ ok: true });
  }
  return invalid("请选择要删除的私信或会话。");
}

async function messageRequest(request: NextRequest, handler: (request: NextRequest) => Promise<Response>) {
  try { return await handler(request); }
  catch (error) {
    return errorResponse({ request, route: "/api/messages", error, fallbackCode: "MESSAGES_UNAVAILABLE", fallbackMessage: "私信暂时不可用，请稍后重试。" });
  }
}

export async function GET(request: NextRequest) { return messageRequest(request, getMessages); }
export async function POST(request: NextRequest) { return messageRequest(request, postMessage); }
export async function DELETE(request: NextRequest) { return messageRequest(request, deleteMessage); }
