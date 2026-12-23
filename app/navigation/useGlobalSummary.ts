"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { unreadTotal } from "../../features/messages/mailboxStore.mjs";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { createVisibilityPoller } from "../../lib/client/visibilityPoller.mjs";

const SUMMARY_KEYS = ["pendingCount", "dueTodayCount", "approvalCount", "riskCount"] as const;

type WorkCounts = Record<(typeof SUMMARY_KEYS)[number], number>;

type IslandOfferReminder = {
  id: string;
  title: string;
  statusLabel: string;
  href: string;
};

function sanitizeOfferReminders(raw: unknown): IslandOfferReminder[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const title = typeof item.title === "string" ? item.title : "";
    const statusLabel = typeof item.statusLabel === "string" ? item.statusLabel : "";
    const href = typeof item.href === "string" ? item.href : "";
    if (!id || !title || !statusLabel || !href.startsWith("/recruitment?view=offers&") || href.includes("//")) return [];
    return [{ id, title, statusLabel, href }];
  }).slice(0, 6);
}

async function loadWork(signal: AbortSignal) {
  const response = await tenantFetch("/api/summary", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Notification summary request failed");
  const { summary, offerReminders } = await response.json() as { summary: WorkCounts; offerReminders?: unknown };
  if (!summary || SUMMARY_KEYS.some(key => !Number.isFinite(summary[key]))) {
    throw new Error("Notification summary is unavailable");
  }
  const { pendingCount, dueTodayCount, approvalCount, riskCount } = summary;
  return { pendingCount, dueTodayCount, approvalCount, riskCount, offerReminders: sanitizeOfferReminders(offerReminders) };
}

async function loadUnread(signal: AbortSignal) {
  const response = await tenantFetch("/api/messages?summary=unread", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Unread summary request failed");
  const { unreadCounts, degraded } = await response.json() as { unreadCounts?: Record<string, number>; degraded?: boolean };
  if (degraded || !unreadCounts || typeof unreadCounts !== "object" || Array.isArray(unreadCounts)
    || Object.values(unreadCounts).some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Unread summary is unavailable");
  }
  return unreadTotal(unreadCounts);
}

type SummaryState = {
  scope: string;
  work?: Awaited<ReturnType<typeof loadWork>>;
  unreadMessages?: number;
  workFailed: boolean;
  unreadFailed: boolean;
};

export function useGlobalSummary(scope: string | undefined) {
  const [snapshot, setSnapshot] = useState<SummaryState>();
  const panelOpen = useRef(false);
  const refreshNow = useRef<() => void>(undefined);
  const refresh = useCallback(() => refreshNow.current?.(), []);
  const setPanelOpen = useCallback((open: boolean) => {
    panelOpen.current = open;
    if (open) refresh();
  }, [refresh]);

  useEffect(() => {
    if (!scope) return;
    let requested = false;
    const poller = createVisibilityPoller({
      intervalMs: 30_000,
      enabled: () => true,
      isVisible: () => document.visibilityState === "visible",
      run: async (signal: AbortSignal) => {
        if (panelOpen.current && !requested) return;
        requested = false;
        const [work, mail] = await Promise.allSettled([loadWork(signal), loadUnread(signal)]);
        if (signal.aborted) return;
        setSnapshot(previous => ({
          scope,
          work: work.status === "fulfilled" ? work.value : undefined,
          unreadMessages: mail.status === "fulfilled" ? mail.value : previous?.scope === scope ? previous.unreadMessages : undefined,
          workFailed: work.status === "rejected",
          unreadFailed: mail.status === "rejected",
        }));
      },
      setTimer: (callback: () => void, delay: number) => window.setTimeout(callback, delay),
      clearTimer: (timer: number) => window.clearTimeout(timer),
    });
    const sync = () => { if (!panelOpen.current) poller.syncNow(); };
    const visibilityChanged = () => poller.visibilityChanged();
    const reset = () => {
      poller.stop();
      setSnapshot(undefined);
    };
    refreshNow.current = () => {
      requested = true;
      poller.syncNow();
    };
    poller.start();
    window.addEventListener("forge:work-items-changed", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("forge:session-invalidated", reset);
    window.addEventListener("forge:account-group-stale", reset);
    return () => {
      refreshNow.current = undefined;
      window.removeEventListener("forge:work-items-changed", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("forge:session-invalidated", reset);
      window.removeEventListener("forge:account-group-stale", reset);
      reset();
    };
  }, [scope]);

  const current = snapshot?.scope === scope ? snapshot : undefined;
  const work = current?.work;
  const unread = current?.unreadMessages;
  const summaryFailed = Boolean(current?.workFailed || current?.unreadFailed);
  const alertCount = work && unread !== undefined && !summaryFailed ? work.dueTodayCount + work.approvalCount + unread : 0;
  return {
    enabled: Boolean(scope),
    summary: current && { ...work, unreadMessages: current.unreadFailed ? undefined : unread },
    unread, alertCount, summaryFailed, refresh, setPanelOpen,
    unreadError: current?.unreadFailed ? "未读私信暂时无法刷新，将自动重试。" : undefined,
  };
}

export type NavigationSummary = ReturnType<typeof useGlobalSummary>;
