"use client";

import { useEffect } from "react";

import { claimReleaseMismatchReload } from "../release/releaseIdentity";

type ReleaseResponse = Pick<Response, "json">;
type ReleaseFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<ReleaseResponse>;

type ReleaseConsistencyGuardProps = {
  fetchRelease?: ReleaseFetcher;
  pollIntervalMs?: number;
  releaseId: string;
  reload?: () => void;
};

const DEFAULT_RELEASE_POLL_INTERVAL_MS = 60_000;

/** 正在文本框输入时暂缓整页刷新，避免打断问卷或表单填写 */
function isUserActivelyEditing(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const nonTextTypes = new Set(["button", "submit", "reset", "checkbox", "radio", "file", "hidden"]);
    return !el.readOnly && !el.disabled && !nonTextTypes.has(el.type.toLowerCase());
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

export function ReleaseConsistencyGuard({
  fetchRelease = fetch,
  pollIntervalMs = DEFAULT_RELEASE_POLL_INTERVAL_MS,
  releaseId,
  reload = () => window.location.reload(),
}: ReleaseConsistencyGuardProps) {
  useEffect(() => {
    let active = true;
    let pendingServerRelease: string | null = null;

    const flushReloadIfSafe = (serverRelease: string) => {
      if (!active || !serverRelease || serverRelease === releaseId) return;
      if (isUserActivelyEditing()) {
        pendingServerRelease = serverRelease;
        return;
      }
      pendingServerRelease = null;
      if (claimReleaseMismatchReload(window.sessionStorage, releaseId, serverRelease)) {
        reload();
      }
    };

    const checkRelease = () => fetchRelease("/api/release", {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" },
    })
      .then(async (response) => {
        const payload = (await response.json()) as { release?: unknown };

        if (active && typeof payload.release === "string") {
          flushReloadIfSafe(payload.release);
        }
      })
      .catch(() => {
        // A diagnostic endpoint must never interrupt normal page rendering.
      });

    void checkRelease();
    const intervalId = window.setInterval(() => void checkRelease(), pollIntervalMs);
    const handleFocus = () => void checkRelease();
    const handleFocusOut = () => {
      if (!pendingServerRelease) return;
      const target = pendingServerRelease;
      window.setTimeout(() => {
        if (pendingServerRelease === target) flushReloadIfSafe(target);
      }, 0);
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("focusout", handleFocusOut, true);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("focusout", handleFocusOut, true);
    };
  }, [fetchRelease, pollIntervalMs, reload, releaseId]);

  return null;
}
