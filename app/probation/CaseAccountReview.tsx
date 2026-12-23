"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, Link2, UsersRound } from "lucide-react";
import { Button } from "../components/ui/Button";
import type { RosterAccountReview } from "../../lib/probation/rosterTypes";

const connectionPath = "/profile#feishu-connection";

export function CaseAccountReview({ review, onHandoff, onRefresh }: {
  review: RosterAccountReview;
  onHandoff: () => void;
  onRefresh: () => void;
}) {
  const [copied, setCopied] = useState<"done" | "manual" | null>(null);
  const [opened, setOpened] = useState(false);
  const { roles, webAccount, businessAccount } = review;
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") onRefresh(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) onRefresh(); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", restored);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", restored);
    };
  }, [onRefresh]);
  async function copyConnection() {
    try {
      await navigator.clipboard.writeText(new URL(connectionPath, window.location.origin).href);
      setCopied("done");
    } catch {
      setCopied("manual");
    }
  }
  return <div className="pb-account-review">
    {roles.includes("manager") && <section className="pb-account-duties" aria-label="本案职责交接">
      <div className="pb-account-subhead"><h3><UsersRound size={17} aria-hidden="true" />交接本案主管</h3></div>
      <p>员工本人的账号同时登记为本案主管。请先核对并更换负责主管。</p>
      <div className="pb-account-actions"><a href="#pb-transfer-manager"
        onClick={e => { e.preventDefault(); onHandoff(); }}>交接主管<ArrowUpRight size={14} aria-hidden="true" /></a></div>
    </section>}
    {review.kind === "split-accounts" && <section className="pb-account-connections" aria-label="飞书账号归属">
      <h3><Link2 size={17} aria-hidden="true" />核实飞书账号归属</h3>
      <dl className="pb-account-pair">
        <div><dt>网页登录账号</dt><dd>{webAccount?.name || webAccount?.username || "姓名待核对"}
          {webAccount?.username && webAccount.username !== webAccount.name && <small>@{webAccount.username}</small>}
          {webAccount?.isPlatform && <small>平台管理账号</small>}</dd></div>
        <div><dt>员工业务账号</dt><dd>{businessAccount?.name || "姓名待核对"}<small>通讯录预登记</small></dd></div>
      </dl>
      <p>请先核对花名册工号并确认账号归属。</p>
      {review.canUseBusinessAccount ? <ul className="pb-account-paths">
        <li><strong>沿用原账号扫码</strong>　保持当前飞书绑定。</li>
        <li><strong>改用业务账号扫码</strong>　原账号持有人到个人中心解绑飞书后，员工重新扫码关联。</li>
      </ul> : <p>业务账号尚待核验，请先核对花名册或通讯录记录。</p>}
      {webAccount && <div className="pb-account-actions">{webAccount.isOwn
        ? <a href={connectionPath} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>查看我的飞书连接<ArrowUpRight size={14} aria-hidden="true" /></a>
        : <Button size="small" variant="secondary" onClick={() => void copyConnection()}>复制给账号持有人的链接</Button>}
        {(opened || copied) && <Button size="small" variant="quiet" onClick={onRefresh}>查看最新账号状态</Button>}
      </div>}
      {copied === "done" && <p role="status">已复制个人中心链接，请交给网页登录账号持有人。</p>}
      {copied === "manual" && <label>个人中心链接<input readOnly value={new URL(connectionPath, window.location.origin).href} onFocus={e => e.currentTarget.select()} /></label>}
    </section>}
  </div>;
}
