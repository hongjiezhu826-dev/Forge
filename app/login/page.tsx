import type { Metadata } from "next";
import Link from "next/link";

import { SiteCompliance } from "../components/SiteCompliance";
import { safeBusinessReturnPath, type BusinessSearchParams } from "./returnTo";
import { LoginForm } from "./LoginForm";
import "./login.css";

export const metadata: Metadata = {
  title: "登录｜FORGE HR OS",
  description: "进入以证据为基础、由 AI 协助的 HR 诊断与决策工作台。",
};

export default async function LoginPage({searchParams}:{searchParams?:Promise<BusinessSearchParams>}={}) {
  const params=await searchParams;
  const returnTo=params?.returnTo;
  const feishuStatus=typeof params?.feishu==="string"?params.feishu:undefined;
  return (
    <main className="login-page">
      <header className="login-header">
        <Link className="login-brand" href="/">
          <span aria-hidden="true">
            <svg width="21" height="21" viewBox="0 0 20 20">
              <path fill="currentColor" d="M3 3.5h14l-2.4 3H6.5v3h7.4l-2.3 3H6.5V17H3z" />
            </svg>
          </span>
          <b>FORGE</b> <small>HR OS</small>
        </Link>
      </header>
      <section className="login-shell">
        <LoginForm initialFeishuStatus={feishuStatus} returnTo={safeBusinessReturnPath(typeof returnTo==="string"?returnTo:"/")} />
      </section>
      <SiteCompliance className="login-compliance" />
    </main>
  );
}
