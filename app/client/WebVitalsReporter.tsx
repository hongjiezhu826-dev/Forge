"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isPublicShellPath } from "../navigation/publicPaths";

function rating(metric: string, value: number) {
  const limits: Record<string, [number, number]> = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], TTFB: [800, 1800] };
  const [good, poor] = limits[metric] ?? [Infinity, Infinity];
  return value <= good ? "good" : value <= poor ? "needs-improvement" : "poor";
}

export function WebVitalsReporter() {
  const pathname = usePathname();

  useEffect(() => {
    if (isPublicShellPath(pathname)) return;
    const values = new Map<string, number>();
    const observers: PerformanceObserver[] = [];
    const observe = (type: string, onEntry: (entry: PerformanceEntry) => void) => {
      try {
        const observer = new PerformanceObserver((list) => list.getEntries().forEach(onEntry));
        observer.observe({ type, buffered: true });
        observers.push(observer);
      } catch { /* Older browsers can ignore unsupported metrics. */ }
    };
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation) values.set("TTFB", Math.max(0, navigation.responseStart));
    observe("largest-contentful-paint", (entry) => values.set("LCP", entry.startTime));
    observe("layout-shift", (entry) => {
      const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
      if (!shift.hadRecentInput) values.set("CLS", (values.get("CLS") || 0) + Number(shift.value || 0));
    });
    observe("event", (entry) => {
      const event = entry as PerformanceEntry & { duration?: number; interactionId?: number };
      if (event.interactionId && Number(event.duration || 0) > (values.get("INP") || 0)) values.set("INP", Number(event.duration || 0));
    });
    let sent = false;
    const send = () => {
      if (sent || !values.size) return;
      sent = true;
      const navigationType = navigation?.type || "navigate";
      for (const [metric, value] of values) {
        void fetch("/api/performance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ route: pathname, metric, value: Math.round(value * 100) / 100, rating: rating(metric, value), navigationType }), keepalive: true }).catch(() => undefined);
      }
    };
    const timer = window.setTimeout(send, 15_000);
    window.addEventListener("pagehide", send, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", send);
      observers.forEach((observer) => observer.disconnect());
      send();
    };
  }, [pathname]);
  return null;
}
