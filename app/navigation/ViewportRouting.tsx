"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { viewportTarget } from "../../lib/mobile/edgeRouting";

export function ViewportRouting() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const narrow = window.matchMedia("(width < 768px)");
    const edited = new Set<HTMLElement>();
    const pending = new MutationObserver(sync);

    function sync() {
      pending.disconnect();
      // A collapsed surface can report 1 × 1 during a capture or window transition.
      // Re-evaluate on restore even when the final width stays below the same breakpoint.
      if (window.innerWidth <= 1 || window.innerHeight <= 1) {
        window.addEventListener("resize", sync, { once: true });
        return;
      }
      const url = new URL(window.location.href);
      if (url.pathname !== pathname) return;
      const target = viewportTarget(url, narrow.matches);
      if (!target) return;

      // Only a read-only detail with the same record in the target URL can cross layouts.
      for (const el of edited) if (!el.isConnected) edited.delete(el);
      const focus = new URL(target, url).searchParams.get("focus");
      const blocksSwitch = Array.from(document.querySelectorAll('[role="dialog"]')).some(dialog =>
        !focus || dialog.querySelector<HTMLElement>("[data-inbox-detail]")?.dataset.inboxDetail !== focus);
      if (edited.size || blocksSwitch || document.querySelector('[role="alertdialog"],[aria-busy="true"]')) {
        pending.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy"] });
        return;
      }
      router.replace(target);
    }

    function onEdit(event: Event) {
      const el = event.target;
      if (!(el instanceof HTMLElement)) return;
      if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.value) {
        edited.delete(el);
        sync();
      } else if (el.matches("input, textarea, select, [contenteditable=true]")) {
        edited.add(el);
      }
    }

    sync();
    narrow.addEventListener("change", sync);
    window.addEventListener("popstate", sync);
    document.addEventListener("input", onEdit, true);
    return () => {
      pending.disconnect();
      window.removeEventListener("resize", sync);
      narrow.removeEventListener("change", sync);
      window.removeEventListener("popstate", sync);
      document.removeEventListener("input", onEdit, true);
    };
  }, [pathname, router]);

  return null;
}
