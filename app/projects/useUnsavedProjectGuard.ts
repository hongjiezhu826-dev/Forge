"use client";

import { useEffect } from "react";

import { useDialogs } from "../components/DialogProvider";

type BrowserNavigation = EventTarget & {
  navigate: (url: string, options?: { history: "push" | "replace" }) => void;
  traverseTo: (key: string) => void;
};

type BrowserNavigateEvent = Event & {
  destination: { url: string; key: string; sameDocument: boolean };
  hashChange: boolean;
  navigationType: "push" | "replace" | "reload" | "traverse";
};

function isCurrentRoute(target: URL) {
  return target.origin === window.location.origin && target.pathname === window.location.pathname;
}

export function useUnsavedProjectGuard(dirty: boolean, message = "项目有未保存修改，离开后将丢失。确定离开？") {
  const { confirm } = useDialogs();

  useEffect(() => {
    if (!dirty) return;
    const { navigation } = window as Window & { navigation?: BrowserNavigation };
    const controller = new AbortController();
    const { signal } = controller;
    let approvedDestination: string | undefined;

    const confirmLeave = async (href: string, resume: () => void) => {
      const approved = await confirm({
        title: "离开当前项目？",
        description: message,
        confirmLabel: "确定离开",
        cancelLabel: "继续编辑",
        tone: "danger",
      });
      if (!approved || signal.aborted) return;
      approvedDestination = href;
      resume();
    };

    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (approvedDestination) {
        approvedDestination = undefined;
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };

    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download") || link.getAttribute("aria-disabled") === "true") return;
      const target = new URL(link.href);
      if (target.origin !== window.location.origin || (isCurrentRoute(target) && target.search === window.location.search)) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      void confirmLeave(target.href, () => {
        if (navigation) navigation.navigate(target.href);
        else window.location.assign(target.href);
      });
    };

    function navigate(this: BrowserNavigation, event: Event) {
      const { destination, hashChange, navigationType } = event as BrowserNavigateEvent;
      if (hashChange || !event.cancelable || destination.url === approvedDestination) return;
      const target = new URL(destination.url);
      // A same-page replaceState updates local URL state, including overlay deep links.
      if (isCurrentRoute(target) && (target.search === window.location.search || (destination.sameDocument && navigationType === "replace"))) return;

      event.preventDefault();
      void confirmLeave(target.href, () => {
        if (navigationType === "traverse") this.traverseTo(destination.key);
        else this.navigate(target.href, { history: navigationType === "replace" ? "replace" : "push" });
      });
    }

    const clearApproval = () => { approvedDestination = undefined; };
    window.addEventListener("beforeunload", beforeUnload, { signal });
    document.addEventListener("click", click, { capture: true, signal });
    navigation?.addEventListener("navigate", navigate, { signal });
    navigation?.addEventListener("navigatesuccess", clearApproval, { signal });
    navigation?.addEventListener("navigateerror", clearApproval, { signal });
    return () => controller.abort();
  }, [confirm, dirty, message]);
}
