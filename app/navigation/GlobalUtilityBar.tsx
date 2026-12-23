"use client";

import { displayWorkTitle } from "../../lib/recordTitle";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowRight, ChevronDown, MessagesSquare, MoreHorizontal, Search, Sparkles, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { subscribeToneVisualViewport } from "../../vendor/tone/visual-viewport";
import { ToneMobileHeader } from "../../vendor/tone/mobile";
import { ToneGlassPill } from "../../vendor/tone/glass";
import { TonePopover } from "../../vendor/tone/ui/popover";
import { ToneTooltip } from "../../vendor/tone/ui/tooltip";
import { ToneBreadcrumb } from "../../vendor/tone/ui/breadcrumb";
import { ToneBadge } from "../../vendor/tone/ui/badge";
import { ToneDialogHeader } from "../../vendor/tone/ui/dialog";
import { ToneInput } from "../../vendor/tone/ui/input";
import { useUtilitySearch } from "./useUtilitySearch";
import type { AccessManifest } from "../auth/accessTypes";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { Dialog, DialogPresence, OverlayBody } from "../components/ui/Dialog";
import { Menu, MenuItem } from "../components/ui/Menu";
import Link from "../components/ui/MotionLink";
import { DueTasks } from "./DueTasks";
import { GlobalMessageBadge } from "./GlobalMessageBadge";
import type { NavigationSummary } from "./useGlobalSummary";
import { ForgeDynamicIsland } from "../components/ui/motion/ForgeDynamicIsland";
import { HoverTrackList } from "../components/ui/motion/primitives";
import { ToneAvatar } from "../../vendor/tone/avatar";
import { openMountedSection } from "./sectionNavigation";

export type UtilityCrumb = { label: string; href?: string };
export type UtilityLink = { href: string; label: string; module: string; sectionPath?: string; value?: string };

function SearchPanel({ links, canSearchTalent, close, inputRef }: {
  links: UtilityLink[];
  canSearchTalent: boolean;
  close: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { input, update, term, matches, result: current, retry } = useUtilitySearch(links, canSearchTalent);

  useEffect(() => {
    const backdrop = inputRef.current?.closest<HTMLElement>(".global-utility-search-backdrop");
    if (!backdrop) return;
    return subscribeToneVisualViewport(({ height, offsetTop }) => {
      backdrop.style.setProperty("--global-utility-viewport-height", height + "px");
      backdrop.style.setProperty("--global-utility-viewport-top", offsetTop + "px");
    }, { writeCssVar: false });
  }, [inputRef]);

  return <>
    <ToneDialogHeader className="ui-overlay-header global-utility-search-header">
      <ToneInput ref={inputRef} aria-label="搜索岗位、人员或功能" type="search" value={input} maxLength={100}
          wrapperClassName="global-utility-search" size="lg" leadingIcon={<Search size={18} aria-hidden="true" />}
          placeholder="功能、岗位或人员" onChange={event => update(event.target.value)} clearable onClear={() => update("")}
          onKeyDown={event => {
            if (event.key !== "ArrowDown") return;
            const first = event.currentTarget.closest(".global-utility-dialog")?.querySelector<HTMLAnchorElement>(".global-utility-result");
            if (first) { event.preventDefault(); first.focus(); }
          }} />
      <IconButton className="ui-overlay-header__close" label="关闭弹窗" onClick={close} tooltip={false}><X /></IconButton>
    </ToneDialogHeader>
    <OverlayBody>
      <HoverTrackList itemSelector=".global-utility-result">
        <h3>功能入口</h3>
        {matches.length === 0 && <p className="global-utility-status" role="status">没有找到匹配的功能。</p>}
        {matches.map(item => <Link className="global-utility-result" key={item.href + item.label} href={item.href}
          onClick={event => {
            if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            if (item.sectionPath && item.value && openMountedSection(item.sectionPath, item.value)) event.preventDefault();
            close();
          }}><span>{item.label}</span><ToneBadge className="global-utility-result-module">{item.module}</ToneBadge></Link>)}
        {term && canSearchTalent && <>
          <h3>岗位与人员</h3>
          {!current && <p role="status" className="global-utility-status">正在搜索…</p>}
          {current && ("error" in current
            ? <p role="alert" className="global-utility-status"><span>岗位与人员暂时无法加载。</span><Button variant="secondary" size="small" onClick={() => { retry(); inputRef.current?.focus(); }}>重试</Button></p>
            : current.rows.length === 0
              ? <p className="global-utility-status" role="status">没有找到匹配的岗位或人员。</p>
              : current.rows.map(row => <Link className="global-utility-result global-utility-person-result" key={JSON.stringify([row.href, row.title, row.detail])} href={row.href}
                  onClick={event => {
                    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) close();
                  }}><span>{displayWorkTitle(row.title)}</span><small>{row.detail}</small></Link>))}
        </>}
      </HoverTrackList>
    </OverlayBody>
  </>;
}

function MobileActionMenu({ activity, visitor }: { activity: NavigationSummary; visitor: boolean }) {
  const { summary, summaryFailed, alertCount, setPanelOpen } = activity;
  const [open, setOpen] = useState(false);
  const countId = useId();
  useEffect(() => () => setPanelOpen(false), [setPanelOpen]);

  function show(next: boolean) {
    setOpen(next);
    setPanelOpen(next);
  }
  const close = () => show(false);

  return (
    <TonePopover align="center" open={open} onOpenChange={show} showClose title="FORGE 行动舱"
      className="global-mobile-actions" trigger={
        <button className="global-mobile-capsule tone-focus" type="button" aria-label="行动舱"
          aria-describedby={alertCount ? countId : undefined}>
          {alertCount > 0 && <span id={countId} className="sr-only">{alertCount} 项提醒</span>}
          <ToneGlassPill interactive icon={<Sparkles size={16} aria-hidden="true" />}
            badge={<ChevronDown size={13} aria-hidden="true" />}>行动舱</ToneGlassPill>
        </button>
      }>
      <div className="global-mobile-actions-body tone-scrollbar">
        {summaryFailed && <p role="status">通知暂时无法刷新。</p>}
        {summary ? <dl className="global-utility-notices">
          {!visitor && <>
            <div><dt>待办事项</dt><dd>{summary.pendingCount ?? "—"}</dd></div>
            <div><dt>今日到期</dt><dd>{summary.dueTodayCount ?? "—"}</dd></div>
          </>}
          <div><dt>未读私信</dt><dd>{summary.unreadMessages ?? "—"}</dd></div>
        </dl> : <p role="status">正在载入通知…</p>}
        {!visitor && <DueTasks active={open} close={close} />}
        <Link className="global-utility-result" href="/m/inbox?section=messages" onClick={close}>
          查看站内私信<ArrowRight size={14} aria-hidden="true" />
        </Link>
        {!visitor && <ButtonLink className="global-mobile-inbox" href="/m/inbox" variant="primary" onClick={close}>
          进入待办事项 <ArrowRight size={14} aria-hidden="true" />
        </ButtonLink>}
      </div>
    </TonePopover>
  );
}

export function GlobalUtilityBar({ compact, crumbs, links, manifest, displayName, sidebarToggle, displayTools, activity }: {
  activity: NavigationSummary;
  compact: boolean;
  crumbs: UtilityCrumb[];
  links: UtilityLink[];
  manifest: AccessManifest;
  displayName?: string;
  sidebarToggle?: ReactNode;
  displayTools?: ReactNode;
}) {
  const pathname = usePathname();
  const [searchOpen, setSearchOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey) return;
      const slash = event.key === "/" && !event.ctrlKey && !event.metaKey;
      const command = event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey);
      if (!slash && !command) return;
      if (slash && event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]:not([contenteditable=false])")) return;
      if (document.querySelector('[role="dialog"]:not([hidden]),[role="alertdialog"]:not([hidden])')) return;
      event.preventDefault();
      setSearchOpen(true);
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);

  const close = () => setSearchOpen(false);
  const access = manifest.capabilities;
  const canSearchTalent = manifest.role !== "visitor" && (access.talentMap.canView || access.probation.canView
    || access.recruitment.canView || access.qualification.canView || access["employees.governance"].canView);
  const unread = activity.unread ? activity.unread + "条未读私信" : undefined;
  const name = displayName?.trim() || "个人中心";
  const homeHref = access.operations.canView ? "/today" : access.recruitment.canView ? "/recruitment" : "/profile";
  const path = [{ label: "工作台", href: homeHref }, ...crumbs];
  const desktop = <>
    <div className="global-utility-path">
      {sidebarToggle}
      <ToneBreadcrumb className="global-utility-crumbs" aria-label="全局面包屑"
        linkComponent={Link} items={path} data-depth={path.length}>
        {crumbs.length > 0 && <Menu label="上级页面" align="start" className="global-utility-parents" portal
          triggerContent={<MoreHorizontal size={16} aria-hidden="true" />}>
          {path.slice(0, -1).map(({ href, label }) => href &&
            <MenuItem key={href} onSelect={() => window.location.assign(href)}>{label}</MenuItem>)}
        </Menu>}
      </ToneBreadcrumb>
    </div>
    <ForgeDynamicIsland
        activity={activity}
        pathname={pathname}
        links={links}
        canSearchTalent={canSearchTalent}
        canCreateTodo={manifest.capabilities.operations.canCreate}
    />
  </>;
  const tools = <div className="global-utility-tools">
      <IconButton label="全局搜索" className="global-utility-control global-utility-search-trigger" tooltip={compact ? false : "全局搜索　Ctrl + K"}
        aria-keyshortcuts="/ Control+k Meta+k" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}>
        <Search size={17} />
      </IconButton>
      {displayTools}
      {!compact && links.some(item => item.href === "/messages") && <ToneTooltip content={unread ?? "站内私信"}>
        <Link href="/messages" className="global-utility-control global-utility-mail" aria-label="打开站内私信" aria-description={unread}>
          <MessagesSquare size={17} aria-hidden="true" />
          {activity.unread ? <GlobalMessageBadge count={activity.unread} /> : null}
        </Link>
      </ToneTooltip>}
      {activity.unreadError && <span aria-live="polite" className="sr-only" role="status">{activity.unreadError}</span>}
      {!compact && <ToneTooltip content={name}>
        <Link href="/profile" className="global-utility-control" aria-label="进入个人中心">
          <ToneAvatar name={displayName?.trim() || "?"} size="sm" data-size="sm" className="global-account-avatar" aria-hidden="true" />
        </Link>
      </ToneTooltip>}
    </div>;

  return <>
    {compact ? <ToneMobileHeader className="global-app-mobile-bar" safeTop
      left={sidebarToggle} right={tools}
      title={activity.enabled ? <MobileActionMenu activity={activity} visitor={manifest.role === "visitor"} /> : "FORGE"} />
      : <>{desktop}{tools}</>}
    <DialogPresence>{searchOpen && <Dialog open ariaLabel="全局搜索" className="global-utility-dialog"
      backdropClassName="global-utility-search-backdrop" onClose={close} initialFocusRef={input}>
      <SearchPanel links={links} close={close} inputRef={input} canSearchTalent={canSearchTalent} />
    </Dialog>}</DialogPresence>
  </>;
}
