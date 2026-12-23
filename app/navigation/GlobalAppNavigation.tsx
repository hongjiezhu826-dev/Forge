"use client";
import Link from "../components/ui/MotionLink";
import RouterLink from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { mapMobilePathToDesktop, viewportTarget } from "../../lib/mobile/edgeRouting";
import { MobileUnreadContext } from "./GlobalMessageBadge";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Box, BriefcaseBusiness, CalendarDays, ClipboardCheck, PanelLeft, FileUser, FolderKanban, LibraryBig, ListTodo, Menu, MessagesSquare, Compass, ShieldCheck, UserCheck, UserRound, UsersRound } from "lucide-react";
import { cancelContentTransition } from "../../lib/client/contentTransitions";
import { hrBotLeaveBalancePath, hrBotMonitorPath, isHrBotMonitorPath, matchesModulePath, primaryModulePaths } from "../../lib/client/primaryModules";
import { type Appearance, readAppearance } from "../design-system/appearance";
import { useGlobalSummary } from "./useGlobalSummary";
import { DisplayTools } from "./DisplayTools";
import { ToneAppShell } from "../../vendor/tone/shells";
import { useToneIsMobile } from "../../vendor/tone/runtime";
import { IconButton } from "../components/ui/Button";
import { activeUserRole, ROLE_DISPLAY_LABELS } from "../auth/roles";
import { useAccessManifest } from "../auth/AccessManifestProvider";
import { canEnter, type AccessManifest, type CapabilityId } from "../auth/accessTypes";
import { hasCapability } from "../auth/capabilities";
import { Drawer, OverlayHeader } from "../components/ui/Dialog";
import { ToneAvatar } from "../../vendor/tone/avatar";
import { ToneSidebarNav, type ToneSidebarNavGroup } from "../../vendor/tone/ui/sidebar-nav";
import { ToneTooltip } from "../../vendor/tone/ui/tooltip";
import { HrBotMonitorEntry } from "../profile/hr-bot/HrBotMonitorEntry";
import { workspaceSections } from "./WorkspaceSectionLinks";
import { GlobalUtilityBar, type UtilityCrumb, type UtilityLink } from "./GlobalUtilityBar";
import { isMobileShellPath, isPublicShellPath } from "./publicPaths";

const talentCenter = { href: "/talent-development", label: "人才发展中心" };
const hrBotMonitor = { href: hrBotMonitorPath, label: "HR 问答日志" };
const leaveBalance = { href: hrBotLeaveBalancePath, label: "假期余额" };

type NavigationItem = { href: string; label: string; icon: typeof CalendarDays; activePaths: readonly string[]; capability?: CapabilityId; viewCapability?: CapabilityId; unavailable?: boolean; children?: readonly NavigationItem[] };
const groups: readonly { label: string; items: readonly NavigationItem[] }[] = [
  { label: "工作", items: [
    { href: "/today", label: "我的工作台", icon: CalendarDays, activePaths: primaryModulePaths.today, capability: "operations" },
    { href: "/projects", label: "项目管理", icon: FolderKanban, activePaths: primaryModulePaths.projects, capability: "projects" },
    { href: "/inbox", label: "待办事项", icon: ListTodo, activePaths: primaryModulePaths.inbox, capability: "operations" },
  ] },
  { label: "人力资源", items: [
    { href: "/admin/employees", label: "员工档案", icon: UsersRound, activePaths: primaryModulePaths.employees, capability: "employees.governance" },
    { href: "/recruitment", label: "招聘管理", icon: BriefcaseBusiness, activePaths: primaryModulePaths.recruitment, capability: "recruitment" },
  ] },
  { label: talentCenter.label, items: [
    { href: "/qualification", label: "任职资格", icon: FileUser, activePaths: primaryModulePaths.qualification, capability: "qualification" },
    { href: "/talent-map", label: "人才地图", icon: Compass, activePaths: primaryModulePaths["talent-map"], capability: "talentMap" },
    { href: "/talent-assessment", label: "人才测评", icon: ClipboardCheck, activePaths: primaryModulePaths["talent-assessment"], capability: "operations" },
    { href: "/probation", label: "试用管理", icon: UserCheck, activePaths: primaryModulePaths.probation, capability: "probation" },
  ] },
  { label: "行政", items: [
    { href: "/administration", label: "物品领用", icon: Box, activePaths: primaryModulePaths.administration, capability: "operations" },
  ] },
  { label: "协同资料", items: [
    { href: "/knowledge-hub", label: "知识中心", icon: LibraryBig, activePaths: primaryModulePaths.knowledge, capability: "knowledge" },
    { href: "/messages", label: "站内私信", icon: MessagesSquare, activePaths: primaryModulePaths.messages, capability: "operations" },
  ] },
  { label: "设置", items: [
    { href: "/admin/users", label: "系统治理", icon: ShieldCheck, activePaths: primaryModulePaths.system, capability: "accounts.governance" },
    { href: "/profile", label: "个人中心", icon: UserRound, activePaths: primaryModulePaths.profile },
  ] },
];

const navigationItems = groups.flatMap(group => group.items).flatMap(item => item.children ?? [item]);

const additionalCrumbs: Readonly<Record<string, UtilityCrumb>> = {
  "/operations": { label: "事务管理" },
  "/delivery": { label: "交付中心" },
  "/feishu/assistant": { label: "飞书助手" },
  "/files": { label: "文件中心" },
  "/knowledge": { label: "资料库", href: "/knowledge-hub" },
  "/knowledge/governance": { label: "知识治理", href: "/knowledge-hub" },
  "/my-knowledge": { label: "我的知识", href: "/knowledge-hub" },
  "/profile/assessment": { label: "个人测评中心", href: "/profile" },
  [hrBotMonitor.href]: { label: hrBotMonitor.label },
  [leaveBalance.href]: { label: leaveBalance.label, href: hrBotMonitor.href },
  "/qualification/reviews": { label: "正式评审", href: "/qualification" },
  "/recruitment/recommendations": { label: "人选推荐", href: "/recruitment" },
  "/talent-development": { label: talentCenter.label },
  "/succession-map": { label: "人才地图" },
  "/trash": { label: "回收站", href: "/inbox" },
};

function routeCrumbs(pathname: string, isAllowed: (item: NavigationItem) => boolean, canEnterTalentCenter: boolean, canManageLeaveBalance: boolean): UtilityCrumb[] {
  if (pathname === "/" || pathname === "/today") return [];
  const item = navigationItems.find(entry => entry.activePaths.some(path => matchesModulePath(pathname, path)));
  const match = Object.keys(additionalCrumbs).filter(path => matchesModulePath(pathname, path))
    .sort((a, b) => b.length - a.length)[0];
  if (match) {
    const { label, href } = additionalCrumbs[match];
    if (href === hrBotMonitor.href) {
      return [{ label: hrBotMonitor.label, href: canManageLeaveBalance ? href : undefined }, { label }];
    }
    const parent = navigationItems.find(entry => entry.href === href);
    return parent ? [{ href: isAllowed(parent) ? href : undefined, label: parent.label }, { label }] : [{ label }];
  }
  if (!item || item.href === "/today") return [];
  if (sectionPaths.includes(item.href) && item.href !== "/recruitment") {
    return [{ label: talentCenter.label, href: canEnterTalentCenter ? talentCenter.href : undefined }, { label: item.label }];
  }
  return [{ label: item.label }];
}

function destination(item: NavigationItem, manifest: AccessManifest) {
  const scope = manifest.scopeSummary;
  if (item.href === "/recruitment" && scope.includes("recruitment:assigned-work")) return "/recruitment?view=applications";
  if (item.href === "/recruitment" && scope.includes("recruitment:assigned-directory-interviews")) return "/recruitment?view=interviews";
  if (item.href === "/qualification" && scope.includes("qualification:assigned-reviews")) return "/qualification?tab=reviews";
  if (item.href === "/talent-map" && scope.includes("talent-map:personal-actions")) return "/talent-map?view=actions";
  return item.href;
}

function MobileDirectory({ groups, pathname }: { groups: ToneSidebarNavGroup[]; pathname: string }) {
  const params = useSearchParams();
  const path = mapMobilePathToDesktop(pathname, new URLSearchParams(params.toString())).split("?")[0];
  return <ToneSidebarNav className="global-app-nav-primary" groups={groups} activeId={path} />;
}

function DirectoryDrawer({ home, directory, account }: { home?: ReactNode; directory: ReactNode; account?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    {home ? (
      <IconButton label="打开导航" className="global-app-mobile-toggle" tooltip={false} aria-haspopup="dialog"
        aria-expanded={open} aria-controls="global-app-mobile-directory" onClick={() => setOpen(true)}><Menu size={18} /></IconButton>
    ) : (
      <IconButton className="global-app-nav-toggle" label="展开导航" aria-haspopup="dialog" aria-expanded={open}
        aria-controls="global-app-mobile-directory" onClick={() => setOpen(true)}><PanelLeft size={17} /></IconButton>
    )}
    <Drawer open={open} placement="left" ariaLabel="全局工作导航" className="global-app-mobile-drawer" onClose={() => setOpen(false)}>
      <OverlayHeader title={home ? "全部应用" : "工作导航"} closeLabel="关闭导航" onClose={() => setOpen(false)} />
      <nav className="global-app-mobile-directory" id="global-app-mobile-directory" aria-label="全局工作导航"
        onClick={event => {
          if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
              event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
        }}>
        {home}
        {directory}
        {account}
      </nav>
    </Drawer>
  </>;
}

const sectionPaths = ["/recruitment", "/qualification", "/talent-map", "/talent-assessment", "/probation"];

function ModuleLink(props: ComponentProps<typeof RouterLink>) {
  return <RouterLink {...props} prefetch={false} onNavigate={cancelContentTransition} />;
}

export function GlobalAppNavigation({ children, initialAppearance = readAppearance() }: { children?: ReactNode; initialAppearance?: Appearance }) {
  const [appearance, setAppearance] = useState(initialAppearance);
  const pathname = usePathname();
  const { manifest, displayName, accountKey } = useAccessManifest();
  const mobile = useToneIsMobile();
  const drawer = useToneIsMobile(1024);
  const compact = useToneIsMobile(1100);
  const [rail, setRail] = useState<boolean>();
  const collapsed = drawer || (rail ?? compact);
  const mobilePage = isMobileShellPath(pathname);
  const hidden = isPublicShellPath(pathname) || (mobilePage && !mobile);
  const scope = !hidden && manifest?.capabilities.operations.canView ? JSON.stringify([accountKey, manifest.role]) : undefined;
  const activity = useGlobalSummary(scope);
  const readingMessages = pathname === "/messages" || pathname === "/m/inbox";
  const refresh = activity.refresh;
  useEffect(() => {
    if (readingMessages) return () => refresh();
  }, [readingMessages, refresh]);
  const mobileContent = (header?: ReactNode) => (
    <MobileUnreadContext.Provider value={{ count: activity.unread, error: activity.unreadError }}>
      {header}
      {children}
    </MobileUnreadContext.Provider>
  );
  if (mobilePage && (hidden || !manifest)) return mobileContent();
  if (hidden) return children;
  if (!manifest) return <ToneAppShell mobile={mobile}>{children}</ToneAppShell>;
  const isAllowed = (item: NavigationItem) => (item.href !== "/administration" || manifest.role !== "visitor")
    && (item.href !== "/talent-assessment" || manifest.role !== "visitor")
    && (!item.capability || canEnter(manifest, item.capability)
    || item.capability === "accounts.governance" && (manifest.role === "hrvp" || manifest.role === "hr_specialist") && manifest.capabilities["knowledge.governance"].canView)
    && (!item.viewCapability || manifest.capabilities[item.viewCapability].canView);
  const canManageLeaveBalance = hasCapability(manifest.role, "hrBot.leaveBalance.manage");
  const hrBotMonitorActive = isHrBotMonitorPath(pathname);
  const isActive = (item: NavigationItem) => !(item.href === "/profile" && hrBotMonitorActive)
    && item.activePaths.some(path => matchesModulePath(pathname, path));
  const canEnterTalentCenter = groups.some(group => group.label === talentCenter.label
    && group.items.some(item => item.href !== "/talent-assessment" && item.capability && manifest.capabilities[item.capability].canView));
  const links: UtilityLink[] = groups.flatMap(group => group.items.flatMap(item =>
    (item.children ?? [item]).filter(isAllowed).flatMap(entry => {
      const moduleLabel = item.children ? item.label : group.label;
      return [
        { href: destination(entry, manifest), label: entry.label, module: moduleLabel },
        ...workspaceSections(entry.href, manifest).map(section => ({
          ...section, module: entry.label, sectionPath: entry.href,
        })),
      ];
    }),
  ));
  if (canEnterTalentCenter) links.push({ ...talentCenter, module: "人才发展" });
  if (canManageLeaveBalance) links.push({ ...leaveBalance, module: hrBotMonitor.label });
  const hrefFor = (href: string) => mobile ? viewportTarget(new URL(href, window.location.origin), true) ?? href : href;
  const activeId = navigationItems.find(isActive)?.href ?? "";
  const visibleGroups: ToneSidebarNavGroup[] = groups.map(group => ({
    label: group.label,
    heading: group.label === talentCenter.label && canEnterTalentCenter
      ? <Link href={hrefFor(talentCenter.href)} aria-current={pathname === talentCenter.href ? "page" : undefined}>{group.label}</Link>
      : undefined,
    items: group.items.filter(isAllowed).map(item => {
      const Icon = item.icon;
      const count = item.href === "/inbox" ? activity.summary?.pendingCount : item.href === "/messages" ? activity.unread : undefined;
      const description = count ? count + (item.href === "/inbox" ? "项待办" : "条未读私信") : undefined;
      return {
        id: item.href,
        label: item.label,
        icon: <Icon size={16} strokeWidth={1.8} aria-hidden="true" />,
        badge: item.unavailable ? "暂未开放" : count ? count > 99 ? "99+" : count : undefined,
        link: <ModuleLink href={hrefFor(destination(item, manifest))}
          aria-description={description} data-has-count={count ? "true" : undefined}
          aria-label={item.unavailable ? item.label + "，暂未开放" : item.label} className="global-app-link" />,
      };
    }),
  })).filter(group => group.items.length > 0);
  const directory = (compact: boolean) => mobilePage ? (
    <MobileDirectory groups={visibleGroups} pathname={pathname} />
  ) : (
    <ToneSidebarNav className="global-app-nav-primary" groups={visibleGroups} activeId={activeId} collapsed={compact} />
  );
  const hrLog = (compact: boolean) => <HrBotMonitorEntry role={manifest.role} active={hrBotMonitorActive} collapsed={compact} />;
  const homeHref = manifest.capabilities.operations.canView ? "/today" : manifest.capabilities.recruitment.canView ? "/recruitment" : "/profile";
  const home = <ModuleLink className="global-app-home" href={hrefFor(homeHref)} aria-label="FORGE HR OS 工作台">
    <span aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 20 20">
        <path fill="currentColor" d="M3 3.5h14l-2.4 3H6.5v3h7.4l-2.3 3H6.5V17H3z" />
      </svg>
    </span>
    <strong>FORGE</strong><small>HR OS</small>
  </ModuleLink>;
  const utilityProps = { links, manifest, displayName, activity, crumbs: routeCrumbs(pathname, isAllowed, canEnterTalentCenter, canManageLeaveBalance) };
  const accountName = displayName?.trim() || "个人中心";
  const toggle = drawer ? <DirectoryDrawer directory={<>{directory(false)}{hrLog(false)}</>} /> : (
    <IconButton className="global-app-nav-toggle" label={collapsed ? "展开导航" : "收起导航"}
      aria-expanded={!collapsed} onClick={() => setRail(!collapsed)}>
      <PanelLeft size={17} />
    </IconButton>
  );
  const account = (
    <div className="global-app-nav-account">
      <ToneTooltip side="right" disabled={mobile || !collapsed} content={accountName}>
        <ModuleLink href={hrefFor("/profile")} className="global-app-nav-person" aria-label="进入个人中心" title={collapsed && !mobile ? undefined : accountName}>
          <ToneAvatar name={displayName?.trim() || "?"} size="sm" data-size="sm" className="global-account-avatar" aria-hidden="true" />
          <span className="global-app-nav-identity">
            <span className="global-utility-person">{accountName}</span>
            <small>{ROLE_DISPLAY_LABELS[activeUserRole(manifest.role)]}</small>
          </span>
        </ModuleLink>
      </ToneTooltip>
      {mobile && <DisplayTools value={appearance} onChange={setAppearance} controls="settings" />}
    </div>
  );
  const header = (
    <GlobalUtilityBar key={JSON.stringify([scope, pathname])} compact={mobile} {...utilityProps}
      sidebarToggle={mobile ? (
        <DirectoryDrawer home={home} directory={<>{directory(false)}{hrLog(false)}</>} account={account} />
      ) : toggle}
      displayTools={<DisplayTools value={appearance} onChange={setAppearance} controls={mobile ? "theme" : "all"} />} />
  );
  if (mobilePage) return mobileContent(header);
  return (
    <ToneAppShell
      mobile={mobile}
      sidebarCollapsed={collapsed}
      sidebarHeader={home}
      sidebar={directory(collapsed)}
      sidebarFooter={<>
        {hrLog(collapsed)}
        {account}
      </>}
      header={header}
    >
      {children}
    </ToneAppShell>
  );
}
