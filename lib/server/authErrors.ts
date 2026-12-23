export type CredentialFailureReason = "invalid" | "pending" | "disabled" | "deleted" | "storage";

export function publicAuthenticationFailure(reason: CredentialFailureReason) {
  return reason === "storage"
    ? {
        status: 503 as const,
        code: "AUTH_UNAVAILABLE",
        error: "登录服务暂时不可用，请稍后重试。",
      }
    : {
        status: 401 as const,
        code: "AUTH_INVALID",
        error: "账号或密码不正确。",
      };
}
