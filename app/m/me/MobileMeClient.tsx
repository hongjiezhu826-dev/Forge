"use client";

import { ArrowUpRight, BookOpen, Bot, Boxes, ChevronRight, FolderKanban, LockKeyhole, MessageSquare, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import { HoldConfirmButton } from "../../components/ui/mobile/HoldConfirmButton";
import { MobileScrollShell } from "../../components/ui/mobile/MobileScrollShell";
import { SegmentedControl } from "../../components/ui/mobile/SegmentedControl";
import { MobileAssistant, type AssistantContext } from "./MobileAssistant";
import type { MonitorSnapshot } from "../../../features/hrBotMonitoring/contracts";

type Section = "ai" | "site" | "account";
type Props = {
  initialSection: Section; displayName: string; username: string; roleLabel: string; recruitmentScope: string;
  canCheckHrBot: boolean; canCheckLeave: boolean; context: AssistantContext | null;
  siteModules: { title: string; href: string; detail: string }[];
};
const icons = { "/projects": FolderKanban, "/administration": Boxes, "/knowledge-hub": BookOpen, "/m/inbox?section=messages": MessageSquare, "/talent-assessment": Sparkles, "/profile/assessment": Sparkles, "/admin/users": LockKeyhole };

function BotStatus() {
  const [metrics, setMetrics] = useState<MonitorSnapshot["metrics"] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await tenantFetch("/api/profile/hr-bot?pageSize=20", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("monitor unavailable");
        const snapshot = await response.json() as MonitorSnapshot;
        if (!controller.signal.aborted) setMetrics(snapshot.metrics);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read();
    return () => controller.abort();
  }, []);
  return <a className="m-card m-me-row" href="/profile/hr-bot">
    <Bot size={20} /><span className="m-me-copy"><strong>飞书 HR 助手</strong>
      <small>{metrics ? `问答记录 ${metrics.total} 条 · 待复核 ${metrics.pending} 条` : error ? "日志读取失败，查看完整日志" : "正在读取问答日志…"}</small></span><ArrowUpRight size={18} /></a>;
}

export function MobileMeClient({ initialSection, displayName, username, roleLabel, recruitmentScope, canCheckHrBot, canCheckLeave, siteModules, context }: Props) {
  const [section, setCurrentSection] = useState<Section>(initialSection);
  function setSection(next: Section) {
    window.history.replaceState(window.history.state, "", next === "ai" ? "/m/me" : `/m/me?section=${next}`);
    setCurrentSection(next);
  }
  const [logoutError, setLogoutError] = useState("");
  async function logout() {
    setLogoutError("");
    const response = await tenantFetch("/api/auth/logout", { method: "POST" });
    if (!response.ok) throw new Error("退出登录失败，请重试。");
    window.location.assign("/login");
  }
  return <MobileScrollShell className="m-me" title="更多与助手">
    <SegmentedControl ariaLabel="更多与助手分区" value={section} onChange={setSection} options={[
      { value: "ai", label: "AI 助手" }, { value: "site", label: "应用目录" }, { value: "account", label: "我的账号" },
    ]} />
    <div hidden={section !== "ai"} className="m-me-panel" role="tabpanel" aria-label="AI 助手">
      <MobileAssistant context={context} />
    </div>
    {section === "site" && <div className="m-me-panel" role="tabpanel" aria-label="应用目录">
      <h2 className="m-section-title">全站入口</h2>
      <div className="m-card m-me-modules">{siteModules.map(module => {
        const Icon = icons[module.href as keyof typeof icons];
        const content = <><span className="m-me-icon"><Icon size={19} /></span><span className="m-me-copy"><strong>{module.title}</strong><small>{module.detail}</small></span><ChevronRight size={16} /></>;
        return module.href.startsWith("/m/") ? <Link className="m-me-row" key={module.href} href={module.href}>{content}</Link>
          : <a className="m-me-row" key={module.href} href={module.href}>{content}</a>;
      })}</div>
    </div>}
    {section === "account" && <div className="m-me-panel" role="tabpanel" aria-label="我的账号">
      <section className="m-card m-me-row"><span className="m-me-avatar">{displayName.slice(0, 1)}</span><span className="m-me-copy"><strong>{displayName}</strong><small>@{username}</small></span>
        <span className="m-badge m-badge--positive">当前操作者</span></section>
      <section className="m-card"><h2 className="m-section-title">角色与权限</h2><dl className="m-me-fields">
        <div><dt>身份</dt><dd>{roleLabel}</dd></div><div><dt>招聘范围</dt><dd>{recruitmentScope}</dd></div>
      </dl><a className="m-me-row" href="/profile?workspace=full"><strong>个人资料与账号安全</strong><ArrowUpRight size={16} /></a></section>
      {canCheckHrBot ? <BotStatus /> : canCheckLeave && <a className="m-card m-me-row" href="/profile/hr-bot"><Bot size={20} /><strong>飞书 HR 助手 · 假期余额</strong><ArrowUpRight size={17} /></a>}
      <section className="m-card"><HoldConfirmButton actionId="mobile-logout" label="长按退出登录" chargingLabel="按住确认" confirmedLabel="正在退出" tone="danger"
        onConfirm={logout} onError={() => setLogoutError("退出登录失败，请重试。")} />
        {logoutError && <p className="m-me-note" role="alert">{logoutError}</p>}</section>
    </div>}
  </MobileScrollShell>;
}
