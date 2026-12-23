"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cancelContentTransition, hasContentTransition, notifyNavigationCommit, transitionContent } from "../../lib/client/contentTransitions";
import { mainTransitionRegion, navigateWithMotion } from "../../lib/client/motionNavigation";
import { isMobileShellPath } from "../navigation/publicPaths";
import { supportsSiteMotion, useSiteMotion } from "./ui/Motion";

function browserHistoryIndex() {
  return (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation?.currentEntry?.index ?? null;
}

/** Lives outside route content so changing a page never remounts drafts or navigation. */
export function SiteTransitionBoundary({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const mobileShell = isMobileShellPath(pathname);
  const search = useSearchParams().toString();
  const href = pathname + (search ? `?${search}` : "");
  const previous = useRef(href);
  const committedHref = useRef(href);
  const browserIndex = useRef<number | null>(null);
  const history = useRef({ hrefs: [href], index: 0 });
  const pendingHistory = useRef<string | null>(null);
  const [routePulseKey, setRoutePulseKey] = useState<number | null>(null);
  const motion = useSiteMotion();
  const currentSettings = useRef(motion);
  useLayoutEffect(() => {
    currentSettings.current = motion;
    const before = previous.current;
    const lastPathname = committedHref.current.split("?")[0];
    committedHref.current = href;
    if (mobileShell && !isMobileShellPath(lastPathname)) cancelContentTransition();
    notifyNavigationCommit(href);
    const routeChanged = lastPathname !== pathname;
    if (!mobileShell && routeChanged && motion.enabled && !motion.reducedMotion) {
      setRoutePulseKey((current) => (current ?? 0) + 1);
    }
    // A synchronous router may commit inside an earlier popstate listener. Let the
    // event finish before deciding whether this is an unhandled route transition.
    const scheduled = setTimeout(() => {
      if (committedHref.current !== href) return;
      previous.current = href;
      browserIndex.current = browserHistoryIndex();
      if (pendingHistory.current === href) {
        pendingHistory.current = null;
        const { hrefs, index } = history.current;
        const adjacent = hrefs[index - 1] === href ? index - 1 : hrefs[index + 1] === href ? index + 1 : hrefs.lastIndexOf(href);
        if (adjacent >= 0) history.current.index = adjacent;
      } else if (before !== href) {
        history.current.hrefs = [...history.current.hrefs.slice(0, history.current.index + 1), href];
        history.current.index++;
      }
      if (mobileShell || before === href || hasContentTransition() || before.split("?")[0] === pathname) return;
      transitionContent({ kind: "route", direction: 1, entryOnly: true, update: () => {}, region: mainTransitionRegion,
        enabled: motion.enabled && supportsSiteMotion(before.split("?")[0]) && motion.getInputMode() === "pointer", reducedMotion: motion.reducedMotion });
    }, 0);
    return () => { clearTimeout(scheduled); };
  }, [href, mobileShell, pathname, motion]);
  useEffect(() => {
    if (mobileShell || routePulseKey === null) return;
    const timer = window.setTimeout(() => {
      setRoutePulseKey((current) => current === routePulseKey ? null : current);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [mobileShell, routePulseKey]);
  useEffect(() => {
    const pop = () => {
      const nextPathname = window.location.pathname;
      const href = nextPathname + window.location.search;
      const value = currentSettings.current;
      const alreadyCommitted = committedHref.current === href;
      if (!value.enabled || !supportsSiteMotion(nextPathname)) return;
      pendingHistory.current = href;
      if (isMobileShellPath(nextPathname) || isMobileShellPath(committedHref.current.split("?")[0])) return;
      const index = browserHistoryIndex();
      const direction = index !== null && browserIndex.current !== null ? (index > browserIndex.current ? 1 : -1)
        : history.current.hrefs[history.current.index + 1] === href ? 1 : -1;
      const enabled = value.enabled && value.getInputMode() === "pointer";
      if (alreadyCommitted) {
        transitionContent({ kind: "route", direction, entryOnly: true, update: () => {}, region: mainTransitionRegion, enabled, reducedMotion: value.reducedMotion });
      } else {
        navigateWithMotion(href, () => {}, { ...value, enabled }, null, direction, previous.current);
      }
    };
    window.addEventListener("popstate", pop, true);
    return () => {
      window.removeEventListener("popstate", pop, true);
      cancelContentTransition();
    };
  }, []);
  return <>
    {!mobileShell && routePulseKey !== null && motion.enabled && !motion.reducedMotion && (
      <div
        key={routePulseKey}
        aria-hidden="true"
        className="forge-route-thread-track"
        data-route-thread="active"
      >
        <div
          className="forge-route-thread"
          onAnimationEnd={() => setRoutePulseKey((current) => current === routePulseKey ? null : current)}
        />
      </div>
    )}
    {children}
  </>;
}
