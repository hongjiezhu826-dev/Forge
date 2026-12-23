import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

import { requireTenantScope } from "../../../auth/accountGroupContext";
import { canonicalUserRole, isActiveUserRole } from '../../../auth/roles';
import { DomainError, errorResponse } from "../../../../lib/server/httpErrors";
import {
  getAuthenticatedUserFromRequest,
  listAccountTombstones,
  listManagedAccounts,
  releaseAccountTombstone,
  unauthorizedResponse,
  updateManagedAccount,
  type AuthenticatedUser,
  type UserRole,
} from "../../../auth/singleUserAuth";

export const runtime = "edge";
const route = "/api/admin/users";

function accountError(input: {
  code: string;
  status: number;
  publicMessage: string;
  reasonCode: string;
}) {
  return new DomainError(input);
}

function safeErrorResponse(
  request: NextRequest,
  error: unknown,
  fallbackCode: string,
  fallbackMessage: string,
) {
  return errorResponse({ request, route, error, fallbackCode, fallbackMessage });
}

async function owner(
  request: NextRequest,
): Promise<{ response: Response } | { session: AuthenticatedUser }> {
  const session = await getAuthenticatedUserFromRequest(request);
  if (!session) return { response: unauthorizedResponse(request) };
  if (session.accountGroup?.effectiveRole !== "owner" || canonicalUserRole(session.role) !== "owner") {
    throw accountError({
      code: "ACCOUNT_ACTION_FORBIDDEN",
      status: 403,
      publicMessage: "仅所有者和站点管理员可以管理本企业账号。",
      reasonCode: "account_governance_forbidden",
    });
  }
  return { session };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await owner(request);
    if ("response" in auth) return auth.response;
    const [accounts, tombstones] = await Promise.all([
      listManagedAccounts(auth.session),
      listAccountTombstones(auth.session),
    ]);
    return NextResponse.json({ accounts, tombstones });
  } catch (error) {
    return safeErrorResponse(
      request,
      error,
      "ACCOUNT_LIST_FAILED",
      "账号列表暂时无法读取，请稍后重试。",
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await owner(request);
    if ("response" in auth) return auth.response;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw accountError({
        code: "ACCOUNT_ACTION_INVALID",
        status: 400,
        publicMessage: "无法读取账号操作。",
        reasonCode: "account_action_json_invalid",
      });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw accountError({
        code: "ACCOUNT_ACTION_INVALID",
        status: 400,
        publicMessage: "账号操作格式不正确。",
        reasonCode: "account_action_shape_invalid",
      });
    }
    const record = body as Record<string, unknown>;
    const username = typeof record.username === "string" ? record.username : "";
    const action =
      record.action === "approve" ||
      record.action === "set_role" ||
      record.action === "disable" ||
      record.action === "restore" ||
      record.action === "delete" ||
      record.action === "rotate_credential" ||
      record.action === "release_username"
        ? record.action
        : null;
    const hasNewPassword = Object.hasOwn(record, "newPassword");
    if (hasNewPassword && typeof record.newPassword !== "string") {
      throw accountError({
        code: "ACCOUNT_ACTION_INVALID",
        status: 400,
        publicMessage: "账号操作格式不正确。",
        reasonCode: "account_credential_shape_invalid",
      });
    }
    const newPassword = hasNewPassword ? record.newPassword as string : undefined;
    const role: UserRole | undefined = isActiveUserRole(record.role) && record.role !== 'owner' ? record.role : undefined;
    if (!username || !action) {
      throw accountError({
        code: "ACCOUNT_ACTION_INVALID",
        status: 400,
        publicMessage: "缺少账号或操作类型。",
        reasonCode: "account_action_missing",
      });
    }
    const scope = requireTenantScope(auth.session);
    if (action === "release_username") {
      const released = await releaseAccountTombstone({
        tenantScope: scope,
        actorUserId: auth.session.userId,
        actorUsername: auth.session.username,
        actorRole: scope.effectiveRole,
        username,
      });
      if (!released) {
        throw accountError({
          code: "ACCOUNT_TOMBSTONE_RESERVED",
          status: 404,
          publicMessage: "该用户名当前不能释放，请确认关联权限与数据均已清理。",
          reasonCode: "account_tombstone_not_releasable",
        });
      }
      const [accounts, tombstones] = await Promise.all([
        listManagedAccounts(auth.session),
        listAccountTombstones(auth.session),
      ]);
      return NextResponse.json({ ok: true, accounts, tombstones });
    }
    if ((action === "approve" || action === "set_role") && !role) {
      throw accountError({
        code: "ACCOUNT_ACTION_INVALID",
        status: 400,
        publicMessage: "请先明确选择账号权限，再启用或保存。",
        reasonCode: "account_role_missing",
      });
    }
    const result = await updateManagedAccount({
      tenantScope: scope,
      actorUserId: auth.session.userId,
      actorUsername: auth.session.username,
      actorRole: scope.effectiveRole,
      username,
      action,
      role,
      newPassword,
    });
    if (!result.ok) {
      const errors = {
        not_found: accountError({ code: "ACCOUNT_NOT_FOUND", status: 404, publicMessage: "没有找到该账号。", reasonCode: "account_not_found" }),
        self: accountError({ code: "ACCOUNT_ACTION_FORBIDDEN", status: 403, publicMessage: "不能在这里修改当前登录账号。", reasonCode: "account_self_action_forbidden" }),
        owner: accountError({ code: "ACCOUNT_ACTION_FORBIDDEN", status: 403, publicMessage: "不能在这里修改所有者账号。", reasonCode: "account_owner_action_forbidden" }),
        forbidden: accountError({ code: "ACCOUNT_ACTION_FORBIDDEN", status: 403, publicMessage: "当前账号无权执行该操作。", reasonCode: "account_action_forbidden" }),
        conflict: accountError({ code: "ACCOUNT_ACTION_CONFLICT", status: 409, publicMessage: "账号状态已发生变化，请刷新后重试。", reasonCode: "account_action_conflict" }),
        replacement_required: accountError({ code: "ACCOUNT_CREDENTIAL_REPLACEMENT_REQUIRED", status: 400, publicMessage: "该账号需要先设置新的登录密码。", reasonCode: "account_credential_replacement_required" }),
        replacement_not_allowed: accountError({ code: "ACCOUNT_CREDENTIAL_REPLACEMENT_NOT_ALLOWED", status: 400, publicMessage: "当前操作不接受替换密码。", reasonCode: "account_credential_replacement_not_allowed" }),
        storage: accountError({ code: "ACCOUNT_STORAGE_UNAVAILABLE", status: 503, publicMessage: "账号服务暂时不可用，请稍后重试。", reasonCode: "account_storage_unavailable" }),
      } as const;
      throw errors[result.reason];
    }
    if (action === "delete" && result.avatarKey) {
      await (env as { FILES?: R2Bucket }).FILES?.delete(result.avatarKey);
    }
    const [accounts, tombstones] = await Promise.all([
      listManagedAccounts(auth.session),
      listAccountTombstones(auth.session),
    ]);
    return NextResponse.json({ ok: true, accounts, tombstones });
  } catch (error) {
    return safeErrorResponse(
      request,
      error,
      "ACCOUNT_ACTION_FAILED",
      "账号操作失败，请稍后重试。",
    );
  }
}
