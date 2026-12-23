import { DomainError } from "../../lib/server/httpErrors";

export const ACCOUNT_GROUP_HEADER = "X-Forge-Account-Group";

export function assertSameOriginWrite(request: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) return;
  const origin = request.headers.get("Origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    throw new DomainError({ code: "ACCOUNT_GROUP_ORIGIN_DENIED", status: 403,
      publicMessage: "请从本站页面执行该操作。", reasonCode: "account_group_origin_denied" });
  }
}

// This header is a stale-page check, NEVER an authorization source. The scope
// must already have been resolved from the signed session and live membership.
export function assertAccountGroupRequest(request: Request, scope: { accountGroupId: string }) {
  assertSameOriginWrite(request);
  const supplied = request.headers.get(ACCOUNT_GROUP_HEADER);
  const writes = !["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase());
  if ((writes || supplied !== null) && supplied !== scope.accountGroupId) {
    throw new DomainError({ code: "ACCOUNT_GROUP_CONTEXT_CHANGED", status: 409,
      publicMessage: "当前企业与此页面不一致，请保留填写内容并刷新页面后重试。",
      reasonCode: "account_group_context_changed" });
  }
}
