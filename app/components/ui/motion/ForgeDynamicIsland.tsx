"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { ArrowRight, ChevronDown, Plus, Search, Sparkles, X } from "lucide-react";
import { ToneGlass, ToneGlassPill } from "../../../../vendor/tone/glass";
import { ToneInput } from "../../../../vendor/tone/ui/input";
import { ToneBadge } from "../../../../vendor/tone/ui/badge";
import { tenantFetch } from "../../../../lib/client/tenantFetch";
import { useUtilitySearch } from "../../../navigation/useUtilitySearch";
import { openMountedSection } from "../../../navigation/sectionNavigation";
import type { UtilityLink } from "../../../navigation/GlobalUtilityBar";
import { DueTasks } from "../../../navigation/DueTasks";
import type { NavigationSummary } from "../../../navigation/useGlobalSummary";
import { Button, IconButton } from "../Button";
import Link from "../MotionLink";
import { useSiteMotion } from "../Motion";
import { Tab, Tabs } from "../Tabs";
import { CeramicSkeleton } from "./CeramicSkeleton";

const ISLAND_HIDDEN_QUERY = "(width < 768px)";
const RECENT_LIMIT = 4;
const ISLAND_TABS = [["notices", "行动通知"], ["search", "搜索直达"]] as const;

function recentStorageKey() {
  const { forgeAccountGroup, forgeAccountUser } = document.documentElement.dataset;
  return `forge:action-island:recent:${forgeAccountGroup ?? ""}:${forgeAccountUser ?? ""}`;
}

function readRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(recentStorageKey()) ?? "[]");
    return Array.isArray(stored) ? stored.filter((href): href is string => typeof href === "string").slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

function rememberVisit(href: string, recent = readRecent()) {
  try {
    sessionStorage.setItem(recentStorageKey(), JSON.stringify([href, ...recent.filter(item => item !== href)].slice(0, RECENT_LIMIT)));
  } catch {
    // Storage may be unavailable in the browser; navigation still works.
  }
}

const linkPath = (href: string) => href.split(/[?#]/u, 1)[0];

function hasOpenDialog() {
  const dialogs = document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]');
  return Array.from(dialogs).some((dialog) => !dialog.closest('[hidden], [inert], [aria-hidden="true"], dialog:not([open])'));
}

function QuickTodo({ onCreated }: { onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");

  async function createTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || status === "submitting") return;
    setStatus("submitting");
    try {
      const response = await tenantFetch("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "work-item", title: trimmed, priority: "medium" }),
      });
      if (!response.ok) throw new Error("Todo creation failed");
      setTitle("");
      setStatus("success");
      onCreated();
    } catch {
      setStatus("error");
    }
  }

  return (
    <form className="forge-island__todo" onSubmit={createTodo}>
      <ToneInput
        type="text"
        aria-label="待办标题"
        placeholder="输入待办标题"
        maxLength={180}
        value={title}
        readOnly={status === "submitting"}
        onChange={event => {
          setTitle(event.target.value);
          setStatus("idle");
        }}
      />
      <Button type="submit" variant="primary" icon={<Plus size={14} />} disabled={!title.trim()} loading={status === "submitting"}>
        快速建待办
      </Button>
      {status === "success" && <p className="forge-island__feedback" role="status">待办已创建</p>}
      {status === "error" && <p className="forge-island__feedback" role="alert">暂时无法创建待办，请重试。</p>}
    </form>
  );
}

export function ForgeDynamicIsland({
  pathname,
  links,
  canSearchTalent,
  canCreateTodo,
  activity,
}: {
  activity: NavigationSummary;
  pathname: string;
  links: UtilityLink[];
  canSearchTalent: boolean;
  canCreateTodo: boolean;
}) {
  const { reducedMotion } = useSiteMotion();
  const [open, setOpen] = useState(false);
  const [bodyRendered, setBodyRendered] = useState(false);
  const [selectedTab, setSelectedTab] = useState<string>();
  const { alertCount, summary, summaryFailed, setPanelOpen } = activity;
  const [pulsing, setPulsing] = useState(false);
  const [recentHrefs, setRecentHrefs] = useState<string[]>([]);
  const anchorRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openRef = useRef(false);
  const closeTimerRef = useRef<number>(undefined);
  const pulseTimerRef = useRef<number>(undefined);
  const previousCount = useRef<number>(undefined);
  const panelId = useId();

  const clearCloseTimer = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!summary || summaryFailed) return;
    if (!openRef.current && previousCount.current !== undefined && alertCount > previousCount.current
      && !reducedMotion && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      window.clearTimeout(pulseTimerRef.current);
      setPulsing(true);
      pulseTimerRef.current = window.setTimeout(() => setPulsing(false), 3_000);
    }
    previousCount.current = alertCount;
  }, [alertCount, reducedMotion, summary, summaryFailed]);

  function openIsland() {
    if (window.matchMedia?.(ISLAND_HIDDEN_QUERY).matches || hasOpenDialog()) return;
    clearCloseTimer();
    window.clearTimeout(pulseTimerRef.current);
    setPulsing(false);
    update("");
    setSelectedTab(undefined);
    setRecentHrefs(readRecent());
    setBodyRendered(true);
    openRef.current = true;
    setOpen(true);
    setPanelOpen(true);
  }

  const closeIsland = useCallback(() => {
    if (!openRef.current) return;
    openRef.current = false;
    setPanelOpen(false);
    setOpen(false);
    closeTimerRef.current = window.setTimeout(() => setBodyRendered(false), 160);
  }, [setPanelOpen]);

  useEffect(() => () => {
    clearCloseTimer();
    window.clearTimeout(pulseTimerRef.current);
    setPanelOpen(false);
  }, [clearCloseTimer, setPanelOpen]);

  useEffect(() => {
    const current = links.reduce<UtilityLink | undefined>((match, link) => {
      const path = linkPath(link.href);
      if (link.sectionPath || (pathname !== path && !pathname.startsWith(path + "/"))) return match;
      return !match || path.length > linkPath(match.href).length ? link : match;
    }, undefined);
    if (!current) return;
    const recent = readRecent();
    if (recent[0] && linkPath(recent[0]) === linkPath(current.href) && links.some(link => link.href === recent[0])) return;
    rememberVisit(current.href, recent);
  }, [links, pathname]);

  const compactCount = alertCount > 99 ? "99+" : alertCount;
  const activeTab = activity.enabled ? selectedTab ?? (alertCount > 0 ? "notices" : "search") : "search";
  const showPulse = pulsing && alertCount > 0 && !open && !reducedMotion;
  const { input: query, update, term, matches, result: liveResult, retry } = useUtilitySearch(
    links, open && activeTab === "search" && canSearchTalent,
  );
  const recentLinks = recentHrefs.flatMap(href => links.find(item => item.href === href) ?? []);
  const filteredLinks = term ? matches.slice(0, 8) : links.filter(item => !recentHrefs.includes(item.href)).slice(0, 5);

  useEffect(() => {
    if (!open) return;
    const narrow = window.matchMedia?.(ISLAND_HIDDEN_QUERY);
    const blocked = () => narrow?.matches || hasOpenDialog();
    const focusTimer = window.setTimeout(() => {
      if (blocked()) closeIsland();
      else if (!bodyRef.current?.contains(document.activeElement)) inputRef.current?.focus({ preventScroll: true });
    }, reducedMotion ? 0 : 110);

    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !anchorRef.current?.contains(event.target)) {
        closeIsland();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !event.altKey && !event.shiftKey && !event.repeat) {
        if (bodyRef.current?.contains(document.activeElement) && !hasOpenDialog()) {
          triggerRef.current?.focus({ preventScroll: true });
        }
        closeIsland();
        return;
      }
      if (event.key !== "Escape" || hasOpenDialog()) return;
      event.preventDefault();
      event.stopPropagation();
      closeIsland();
      triggerRef.current?.focus({ preventScroll: true });
    };
    const closeIfBlocked = () => {
      if (blocked()) closeIsland();
    };
    const dialogs = new MutationObserver(closeIfBlocked);
    dialogs.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ["aria-modal", "aria-hidden", "role", "hidden", "inert", "open"],
    });
    narrow?.addEventListener("change", closeIfBlocked);
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      dialogs.disconnect();
      narrow?.removeEventListener("change", closeIfBlocked);
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [closeIsland, open, reducedMotion]);

  function followLink(event: MouseEvent<HTMLAnchorElement>, item?: UtilityLink) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const href = event.currentTarget.getAttribute("href");
    if (href && links.some(link => link.href === href)) rememberVisit(href);
    if (item?.sectionPath && item.value && openMountedSection(item.sectionPath, item.value)) event.preventDefault();
    closeIsland();
  }

  const renderDestination = (item: UtilityLink) => (
    <Link key={item.href + item.label} href={item.href} className="forge-island__item" onClick={event => followLink(event, item)}>
      <span className="forge-island__item-title">{item.label}</span>
      <span className="forge-island__item-meta">{item.module}<ArrowRight size={12} aria-hidden="true" /></span>
    </Link>
  );

  const noticeLinks = (
    <div className="forge-island__actions">
      <Link className="forge-island__item" href="/inbox" onClick={followLink}>查看待办事项<ArrowRight size={14} aria-hidden="true" /></Link>
      <Link className="forge-island__item" href="/messages" onClick={followLink}>查看站内私信<ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
  );
  const noticeCards = [
    { label: "待办事项", count: summary?.pendingCount, href: "/inbox" },
    { label: "今日到期", count: summary?.dueTodayCount, href: "/inbox" },
    { label: "未读私信", count: summary?.unreadMessages, href: "/messages" },
    { label: "待审批", count: summary?.approvalCount, href: links.some(link => link.href === "/approvals") ? "/approvals" : "/inbox" },
  ];

  return (
    <div ref={anchorRef} className="forge-island-anchor" data-open={String(open)} data-pulse={showPulse || undefined}>
      <div className="forge-island">
        <ToneGlassPill
          as="button"
          type="button"
          ref={triggerRef}
          interactive
          icon={<Sparkles size={16} strokeWidth={1.5} aria-hidden="true" />}
          badge={<ChevronDown size={13} strokeWidth={1.5} aria-hidden="true" />}
          className="forge-island__head tone-focus"
          aria-expanded={open}
          aria-controls={bodyRendered ? panelId : undefined}
          aria-label={open ? "收起 FORGE 行动舱" : "打开 FORGE 行动舱" + (alertCount > 0 ? `，${alertCount} 项提醒` : "")}
          onClick={open ? closeIsland : openIsland}
        >
          行动舱
          {showPulse && <ToneBadge className="forge-island__pulse">收到新动态 · 共 {alertCount} 项</ToneBadge>}
          {alertCount > 0 && <ToneBadge className="forge-island__count">{compactCount}</ToneBadge>}
          <span className="sr-only">{open ? "收起" : "展开"}</span>
        </ToneGlassPill>

        {bodyRendered && (
          <ToneGlass
            rounded="lg"
            ref={bodyRef}
            id={panelId}
            role="region"
            data-tone-glass-overlay="true"
            aria-label="FORGE 行动舱"
            aria-hidden={!open || undefined}
            inert={!open}
            className="forge-island__body tone-scrollbar"
          >
            <div className="forge-island__title">
              <strong>FORGE 行动舱</strong>
              <IconButton label="关闭行动舱" tooltip={false} onClick={() => {
                closeIsland();
                triggerRef.current?.focus({ preventScroll: true });
              }}><X size={16} /></IconButton>
            </div>
            <ToneInput
              leadingIcon={<Search size={16} aria-hidden="true" />}
              ref={inputRef}
              type="search"
              maxLength={100}
              value={query}
              aria-label="快速跳转功能、岗位或员工"
              placeholder={canSearchTalent ? "搜索功能、岗位或员工" : "搜索功能"}
              clearable
              onClear={() => update("")}
              onChange={event => {
                update(event.target.value);
                if (event.target.value) setSelectedTab("search");
              }}
              onKeyDown={event => {
                if (event.key !== "ArrowDown") return;
                const first = bodyRef.current?.querySelector<HTMLAnchorElement>('[role="tabpanel"]:not([hidden]) a');
                if (first) {
                  event.preventDefault();
                  first.focus();
                }
              }}
            />

            <Tabs className="forge-island__tabs" label="行动舱分段" value={activeTab} onValueChange={setSelectedTab} contentTransition={false}>
              {ISLAND_TABS.filter(([value]) => activity.enabled || value === "search").map(([value, label]) => (
                <Tab
                  key={value}
                  id={`${panelId}-tab-${value}`}
                  className="forge-island__tab"
                  controls={`${panelId}-${value}`}
                  value={value}
                >
                  {label}
                </Tab>
              ))}
            </Tabs>

            <div className="forge-island__scroll">
              {summaryFailed && (
                <div className="forge-island__degraded">
                  <p className="forge-island__empty" role="status">暂时无法读取通知，可直接查看待办和私信。</p>
                  {activeTab === "search" && noticeLinks}
                </div>
              )}
              {activity.enabled && <div id={`${panelId}-notices`} role="tabpanel" aria-labelledby={`${panelId}-tab-notices`} hidden={activeTab !== "notices"}>
                <div className="forge-island__cards">
                  {noticeCards.map(({ label, count, href }) => (
                    <Link key={label} className="forge-island__card" href={href} onClick={followLink} aria-label={`${label} ${count ?? "未获取"}`}>
                      <span>{label}</span>
                      <strong data-long={count !== undefined && count >= 1000 || undefined}>{count ?? "—"}</strong>
                    </Link>
                  ))}
                </div>
                {!summary && !summaryFailed && <p className="forge-island__empty" role="status">正在载入通知…</p>}
                <DueTasks active={open && activeTab === "notices"} close={closeIsland} />
                {summary?.offerReminders && summary.offerReminders.length > 0 && (
                  <div className="forge-island__list" role="group" aria-label="录用通知书提醒">
                    <div className="forge-island__group-label">录用通知书提醒</div>
                    {summary.offerReminders.map((item) => (
                      <Link key={item.id} href={item.href} className="forge-island__item forge-island__offer" onClick={followLink}>
                        <span className="forge-island__item-title">{item.title}</span>
                        <span className="forge-island__item-meta">{item.statusLabel}<ArrowRight size={12} aria-hidden="true" /></span>
                      </Link>
                    ))}
                  </div>
                )}
                {noticeLinks}
                {canCreateTodo && <QuickTodo onCreated={activity.refresh} />}
              </div>}

              <div id={`${panelId}-search`} role="tabpanel" aria-labelledby={`${panelId}-tab-search`} hidden={activeTab !== "search"}>
                {!term && recentLinks.length > 0 && (
                  <div className="forge-island__list" role="group" aria-label="最近访问">
                    <div className="forge-island__group-label">最近访问</div>
                    {recentLinks.map(renderDestination)}
                  </div>
                )}
                <div className="forge-island__list">
                  <div className="forge-island__group-label">{term ? "匹配的功能入口" : "快捷直达"}</div>
                  {filteredLinks.length > 0 ? filteredLinks.map(renderDestination) : (
                    <p className="forge-island__empty" role="status">{term ? "没有匹配的功能入口" : "暂无更多快捷入口"}</p>
                  )}
                </div>

                {term && canSearchTalent && (
                  <div className="forge-island__list">
                    <div className="forge-island__group-label">岗位与人员</div>
                    {!liveResult && (
                      <div className="forge-island__loading">
                        <CeramicSkeleton variant="line" lines={2} label="正在搜索岗位与人员…" />
                      </div>
                    )}
                    {liveResult && ("error" in liveResult ? (
                      <div className="global-utility-status" role="alert">
                        <span>暂时无法加载岗位与人员</span>
                        <Button variant="secondary" size="small" onClick={() => { retry(); inputRef.current?.focus(); }}>重试</Button>
                      </div>
                    ) : liveResult.rows.length === 0 ? (
                      <p className="forge-island__empty" role="status">未找到匹配的岗位或员工</p>
                    ) : (
                      liveResult.rows.slice(0, 6).map((row) => (
                        <Link
                          key={JSON.stringify([row.href, row.title, row.detail])}
                          href={row.href}
                          className="forge-island__item forge-island__person"
                          onClick={followLink}
                        >
                          <span className="forge-island__item-title">{row.title}</span>
                          <span className="forge-island__item-meta">{row.detail}</span>
                        </Link>
                      ))
                    ))}
                  </div>
                )}
              </div>
            </div>
          </ToneGlass>
        )}
      </div>
    </div>
  );
}
