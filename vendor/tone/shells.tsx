"use client";

import type { ReactNode } from "react";
import { ToneScrollHeader } from "./glass";

// FORGE pages own their main landmark, content width and padding. Keep the page host stable on resize.
export function ToneAppShell({ sidebar, sidebarHeader, sidebarFooter, sidebarCollapsed = false,
  sidebarWidth = 240, header, mobile, children }: {
  sidebar?: ReactNode;
  sidebarHeader?: ReactNode;
  sidebarFooter?: ReactNode;
  sidebarCollapsed?: boolean;
  sidebarWidth?: number;
  header?: ReactNode;
  mobile: boolean;
  children?: ReactNode;
}) {
  const resolvedSidebarW = sidebarCollapsed ? 64 : sidebarWidth;
  const resolvedMainId = "forge-main";
  return (
    <div
      data-tone-viewport={mobile ? "mobile" : "desktop"}
      style={{ backgroundColor: "var(--tone-bg)", color: "var(--tone-ink)", fontFamily: "var(--tone-font-sans)" }}
      className="tone-app-shell flex min-h-dvh w-full min-w-0 overflow-x-clip"
    >
      {header && (
        <a
          href={`#${resolvedMainId}`}
          onClick={event => {
            // Keep the business URL unchanged so a later viewport switch can still use it.
            event.preventDefault();
            const page = document.getElementById(resolvedMainId)!;
            page.focus({ preventScroll: true });
            page.scrollIntoView({ block: "start", behavior: "instant" });
          }}
          className="tone-focus sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--tone-z-toast)] focus:rounded-[var(--tone-radius-md)] focus:bg-[var(--tone-primary)] focus:px-3 focus:py-1.5 focus:text-[length:var(--tone-text-sm)] focus:font-medium focus:text-[var(--tone-ink-on-primary)] focus:shadow-[var(--tone-shadow-md)]"
        >
          跳至主内容
        </a>
      )}
      {sidebar && !mobile && (
        <aside
          style={{ width: resolvedSidebarW, backgroundColor: "var(--tone-bg-surface)" }}
          className="tone-app-sidebar sticky top-0 flex h-dvh shrink-0 flex-col border-r border-[var(--tone-rail)] transition-[width] duration-[var(--tone-dur-control)] ease-[var(--tone-ease-out)]"
        >
          <nav className="global-app-nav" aria-label="全局工作导航" data-collapsed={sidebarCollapsed}>
            <div className="shrink-0 border-b border-[var(--tone-border-subtle)]" style={{ padding: "var(--tone-space-3)" }}>
              {sidebarHeader}
            </div>
            {sidebar}
            <div className="shrink-0 border-t border-[var(--tone-border-subtle)]" style={{ padding: "var(--tone-space-3)" }}>
              {sidebarFooter}
            </div>
          </nav>
        </aside>
      )}
      <div className="tone-app-workspace tone-scrollbar relative flex min-h-dvh min-w-0 flex-1 flex-col">
        {mobile ? header : header && (
          <ToneScrollHeader progressiveBlur className="global-utility-bar">{header}</ToneScrollHeader>
        )}
        <div id={resolvedMainId} tabIndex={-1} className="tone-app-page w-full min-w-0 flex-1 outline-none">
          {children}
        </div>
      </div>
    </div>
  );
}
