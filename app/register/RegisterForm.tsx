"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

import { Button } from "../components/ui/Button";

/**
 * Kept deliberately: the public entry point is closed (app/api/auth/register/route.ts holds the
 * switch, app/register/RegisterClosed.tsx is the live page), so this form is no longer reachable
 * from the product. It stays because reopening the queue is a two-line change, and its behaviour
 * is still covered by tests/component/client/PublicShellConsumers.test.tsx.
 */
export function RegisterForm() {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" })
      .then((response) => response.json() as Promise<{ authenticated?: boolean }>)
      .then((session) => {
        if (session.authenticated) window.location.replace("/");
      })
      .catch(() => undefined);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("两次输入的密码不一致。");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, displayName, password }),
      });
      const data = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(data.error || "申请提交失败。");
      setSuccess(data.message || "申请已提交。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "申请提交失败。");
    } finally {
      setLoading(false);
    }
  }

  if (success) {
    return (
      <section aria-live="polite" className="register-card register-success" role="status">
        <span>APPLICATION RECEIVED</span>
        <h1>申请已进入审核队列。</h1>
        <p>{success}</p>
        <Link href="/login">返回登录 →</Link>
      </section>
    );
  }

  return (
    <form className="register-card" onSubmit={submit}>
      <span>ACCOUNT APPLICATION</span>
      <h1>申请一个 FORGE 账号。</h1>
      <label>
        <b>用户名</b>
        <input
          autoComplete="username"
          maxLength={32}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="英文、数字、点、短横线或下划线"
          required
          value={username}
        />
      </label>
      <label>
        <b>显示名称</b>
        <input
          maxLength={60}
          onChange={(event) => setDisplayName(event.target.value)}
          placeholder="其他成员看到的名字"
          required
          value={displayName}
        />
      </label>
      <label>
        <b>密码</b>
        <input
          autoComplete="new-password"
          minLength={8}
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
      </label>
      <label>
        <b>确认密码</b>
        <input
          autoComplete="new-password"
          minLength={8}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
          type="password"
          value={confirmPassword}
        />
      </label>
      {error && <p aria-live="assertive" className="register-error" role="alert">{error}</p>}
      <Button
        actionId="register"
        className="register-submit"
        disabled={!username || !displayName || !password || !confirmPassword}
        loading={loading}
        size="large"
        type="submit"
        variant="primary"
      >
        {loading ? "正在提交…" : "提交账号申请"}
        <span aria-hidden="true">→</span>
      </Button>
      <Link href="/login">已有账号？返回登录</Link>
    </form>
  );
}
