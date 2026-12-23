"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { ButtonLink } from "../components/ui/Button";
import { useEffect } from "react";

/**
 * The public application form is retired for this single-company deployment, but the route stays:
 * the address must not 404 and must not advertise a form. Signed-in visitors are still bounced home,
 * so the route contract keeps its "login redirect" behaviour and a stale bookmark never dead-ends.
 */
export function RegisterClosed() {
  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
      .then((response) => response.json() as Promise<{ authenticated?: boolean }>)
      .then((session) => {
        if (session.authenticated) window.location.replace("/");
      })
      .catch(() => undefined);
  }, []);

  return (
    <section aria-live="polite" className="register-card register-success" role="status">
      <h1>公开注册已关闭</h1>
      <p>
        本站只服务本企业成员。账号由飞书扫码自动开通，或由站点负责人在「账号治理」中创建。
      </p>
      <ButtonLink href="/login" variant="primary">返回登录</ButtonLink>
    </section>
  );
}
