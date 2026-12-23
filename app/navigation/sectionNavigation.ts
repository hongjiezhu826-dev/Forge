"use client";

import { useEffect } from "react";

type SectionRequest = { path: string; view: string };
const eventName = "forge-open-workspace-section";

// Mounted workspaces own the current drafts and history. Links also work before hydration.
export function openMountedSection(path: string, view: string): boolean {
  if (window.location.pathname !== path) return false;
  return !window.dispatchEvent(new CustomEvent<SectionRequest>(eventName, {
    detail: { path, view }, cancelable: true,
  }));
}

export function useSectionNavigation(path: string, activate: (view: string) => void) {
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<SectionRequest>).detail;
      if (detail?.path !== path || window.location.pathname !== path) return;
      event.preventDefault();
      activate(detail.view);
    };
    window.addEventListener(eventName, handle);
    return () => window.removeEventListener(eventName, handle);
  }, [path, activate]);
}
