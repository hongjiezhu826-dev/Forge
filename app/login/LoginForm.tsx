"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { ArrowRight, Eye, EyeOff, Keyboard, ScanLine } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";

import { SegmentedControl } from "../components/ui/mobile/SegmentedControl";
import { Button, IconButton } from "../components/ui/Button";
import type { FeishuAccountChoice } from "../../db/feishuAccess";
import { safeBusinessReturnPath } from "./returnTo";

export function safeReturnTo(search = typeof window === "undefined" ? "" : window.location.search) {
  const target = new URLSearchParams(search).get("returnTo") || "/";
  return safeBusinessReturnPath(target);
}

async function readJsonResponse<T>(response: Response): Promise<T | null> {
  const body = await response.text();
  if (!body) return null;
  try {
    return JSON.parse(body) as T;
  } catch {
    return null;
  }
}

const FEISHU_STATUS_MESSAGES: Record<string, string> = {
  unbound: "该飞书账号尚未绑定本站账号：请先用密码登录，再到「个人中心 → 飞书提醒」绑定后使用扫码登录。",
  duplicate_account: "检测到该飞书身份关联了多个本站账号，请联系站点负责人删除多余账号后再扫码登录。",
  account_blocked: "该飞书关联的本站账号已停用、待重置密码或已暂停飞书绑定，请联系站点负责人处理。",
  conflict: "该飞书身份与站点已有绑定记录冲突，请联系站点负责人核对后重试。",
  provision: "暂时无法为您创建账号，请联系站点负责人处理。",
  expired: "扫码登录已过期，请重新点击「飞书扫码登录」。",
  denied: "飞书授权已取消。",
  unconfigured: "扫码登录暂未开放，请使用账号密码登录。",
  failed: "飞书登录未完成，请重试或使用账号密码登录。",
};

const FEISHU_PANEL_STATUSES = new Set(["duplicate_account", "account_blocked", "conflict", "provision", "expired", "denied", "choose_account"]);
const accountSelectUrl = "/api/integrations/feishu/select-account";

type LoginMode = "feishu" | "password";

function FeishuAccountPicker() {
  const [accounts, setAccounts] = useState<FeishuAccountChoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function loadAccounts() {
      try {
        // Selection expiry is independent of the normal Forge session.
        const response = await window.fetch(accountSelectUrl, { cache: "no-store", signal: controller.signal });
        if (response.status === 401) {
          setMessage(FEISHU_STATUS_MESSAGES.expired);
          return;
        }
        if (!response.ok) throw new Error("Feishu account selection unavailable");
        const data: { accounts: FeishuAccountChoice[] } = await response.json();
        setAccounts(data.accounts);
      } catch {
        if (!controller.signal.aborted) setMessage(FEISHU_STATUS_MESSAGES.failed);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadAccounts();
    return () => controller.abort();
  }, []);

  async function select(userId: string) {
    if (pending) return;
    setPending(userId);
    setMessage("");
    try {
      const response = await window.fetch(accountSelectUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (response.status === 401 || response.status === 403) {
        setAccounts([]);
        setMessage(FEISHU_STATUS_MESSAGES.expired);
      } else {
        if (!response.ok) throw new Error("Feishu account selection unavailable");
        const data: { redirectTo: string } = await response.json();
        window.location.replace(safeBusinessReturnPath(data.redirectTo));
        return;
      }
    } catch {
      setMessage(FEISHU_STATUS_MESSAGES.failed);
    }
    setPending("");
  }

  return (
    <div className="login-account-picker" role="group" aria-label="本次可登录的账号" aria-busy={loading}>
      {loading && <div role="status">正在查询可登录账号…</div>}
      {accounts.map(account => (
        <Button className="login-account-choice" size="large" key={account.userId} disabled={Boolean(pending)}
          loading={pending === account.userId} onClick={() => void select(account.userId)}>
          <span className="login-account-name">
            <strong>{account.displayName}</strong>
            <span>{account.username}</span>
          </span>
          <span className="login-account-role">{account.roleLabel}</span>
        </Button>
      ))}
      {message && <div className="login-notice" role="status">{message}</div>}
    </div>
  );
}

export function LoginForm({
  returnTo = "/",
  initialFeishuStatus,
}: {
  returnTo?: string;
  initialFeishuStatus?: string;
} = {}) {
  const target=safeBusinessReturnPath(returnTo);
  const feishuHref="/api/auth/feishu"+(target==="/"?"":"?"+new URLSearchParams({returnTo:target}));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status] = useState(() => initialFeishuStatus ??
    (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("feishu") ?? ""));
  const [mode, setMode] = useState<LoginMode>(() => FEISHU_PANEL_STATUSES.has(status) ? "feishu" : "password");
  const choosingAccount = status === "choose_account";
  const passwordActive = mode === "password";
  const notice = Object.hasOwn(FEISHU_STATUS_MESSAGES, status) ? FEISHU_STATUS_MESSAGES[status] : "";
  const FeishuTitle = passwordActive ? "h2" : "h1";
  const PasswordTitle = passwordActive ? "h1" : "h2";
  const [showPassword, setShowPassword] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const feishuRef = useRef<HTMLAnchorElement>(null);
  const previousMode = useRef(mode);

  useEffect(() => {
    const isInitial = previousMode.current === mode;
    previousMode.current = mode;
    if (isInitial) {
      if (mode === "password") usernameRef.current?.focus({ preventScroll: true });
      return;
    }
    // 切换模式时避开首帧同步 focus 触发的强制重排，待滑动过渡完成后再聚焦目标控件。
    const delay = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 420;
    const timer = window.setTimeout(() => {
      if (mode === "password") usernameRef.current?.focus({ preventScroll: true });
      else feishuRef.current?.focus({ preventScroll: true });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [mode]);

  useEffect(() => {
    if (choosingAccount) return;
    fetch("/api/auth/session", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then((response) =>
        readJsonResponse<{ authenticated?: boolean }>(response),
      )
      .then((session) => {
        if (session?.authenticated) {
          const destination = safeReturnTo();
          window.location.replace(destination === "/" ? "/today" : destination);
        }
      })
      .catch(() => undefined);
  }, [choosingAccount]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading || !username.trim() || !password) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({ username, password }),
      });
      const data = await readJsonResponse<{ error?: string }>(response);
      if (!response.ok) {
        throw new Error(
          data?.error || "登录服务暂时没有返回有效结果，请稍后重试。",
        );
      }
      const destination = safeReturnTo();
      window.location.replace(destination === "/" ? "/today" : destination);
    } catch (submitError) {
      setPassword("");
      setShowPassword(false);
      passwordRef.current?.focus();
      setError(
        submitError instanceof Error
          ? submitError.message
          : "登录失败，请重新尝试。",
      );
      setLoading(false);
    }
  };

  const feishuStatusNotice = notice && (
    <div aria-live={passwordActive ? undefined : "polite"} className="login-notice" role={passwordActive ? undefined : "status"}>{notice}</div>
  );
  const passwordStatusNotice = notice && (
    <div aria-live={passwordActive ? "polite" : undefined} className="login-notice" role={passwordActive ? "status" : undefined}>{notice}</div>
  );

  return (
    <div className="login-card login-dual-card" data-mode={mode}>
      <div className="login-mobile-controls">
        <SegmentedControl<LoginMode>
          ariaLabel="登录方式"
          options={[{ value: "password", label: "账号密码" }, { value: "feishu", label: "飞书扫码" }]}
          value={mode}
          onChange={setMode}
        />
      </div>
      <section className="login-panel login-feishu-panel" aria-hidden={passwordActive} inert={passwordActive}>
        <FeishuTitle className={choosingAccount ? "login-account-title" : undefined}>
          {choosingAccount ? "选择本次登录账号" : "欢迎回来"}
        </FeishuTitle>
        <div className="login-feishu-actions">
          {!choosingAccount && (
            <div className="login-feishu-prompt">
              <span className="login-scan-icon"><ScanLine aria-hidden="true" size={30} strokeWidth={1.6} /></span>
              <p>前往飞书完成身份验证后，会自动返回工作台。</p>
            </div>
          )}
          {choosingAccount && <FeishuAccountPicker />}
          {feishuStatusNotice}
          <a className="login-feishu-link" href={feishuHref} ref={feishuRef}>
            飞书扫码登录<ArrowRight aria-hidden="true" size={16} />
          </a>
        </div>
      </section>
      <section className="login-panel login-password-panel" aria-hidden={!passwordActive} inert={!passwordActive}>
        <PasswordTitle>账号密码登录</PasswordTitle>
        <form className="login-password-form" aria-busy={loading} onSubmit={submit}>
          <label htmlFor="login-username">用户名</label>
          <input autoComplete="username" id="login-username" maxLength={120} autoCapitalize="none" spellCheck={false}
            onChange={(event) => { setUsername(event.target.value); setError(""); }} placeholder="请输入用户名"
            ref={usernameRef} required value={username} />
          <label htmlFor="login-password">密码</label>
          <div className="login-password-field">
            <input ref={passwordRef} autoComplete="current-password" id="login-password" maxLength={300}
              aria-describedby={error ? "login-error" : undefined}
              onChange={(event) => { setPassword(event.target.value); setError(""); }} placeholder="请输入密码"
              required type={showPassword ? "text" : "password"} value={password} />
            <IconButton tooltip={false} label={showPassword ? "隐藏密码" : "显示密码"} className="login-eye"
              onClick={() => setShowPassword(!showPassword)} type="button">
              {showPassword ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
            </IconButton>
          </div>
          {error && <div id="login-error" className="login-error" role="alert">{error}</div>}
          {passwordStatusNotice}
          <Button actionId="login" className="login-submit" disabled={!username.trim() || !password}
            loading={loading} size="large" type="submit" variant="primary">
            {loading ? "正在验证…" : "登录"}
            <span aria-hidden="true" className="login-submit-arrow"><ArrowRight size={14} strokeWidth={2.4} /></span>
          </Button>
        </form>
      </section>
      <div className="login-toggle-container">
        <div className="login-toggle-track">
          <div className="login-toggle-copy" aria-hidden={!passwordActive} inert={!passwordActive}>
            <Button className="login-overlay-toggle" variant="quiet" icon={<ScanLine size={18} />} onClick={() => setMode("feishu")}>
              飞书扫码登录
            </Button>
          </div>
          <div className="login-toggle-copy" aria-hidden={passwordActive} inert={passwordActive}>
            <Button className="login-overlay-toggle" variant="quiet" icon={<Keyboard size={18} />} onClick={() => setMode("password")}>
              账号密码登录
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
