"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const CaseComments = lazy(() => import("../knowledge/GlobalCaseComments").then((module) => ({ default: module.GlobalCaseComments })));

export function LazyGlobalUtilities() {
  const pathname = usePathname();
  const hidden = !pathname.startsWith("/knowledge");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (hidden) return;
    const start = () => setReady(true);
    const idle = window.requestIdleCallback?.(start, { timeout: 900 });
    const timer = idle === undefined ? window.setTimeout(start, 180) : undefined;
    return () => {
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [hidden]);
  if (!ready || hidden) return null;
  return <Suspense fallback={null}><CaseComments /></Suspense>;
}
