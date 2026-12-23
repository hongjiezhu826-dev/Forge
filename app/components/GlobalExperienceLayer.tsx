"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { AiRunDock } from "../ai/AiRunDock";
import { useAiRunDock } from "../ai/AiRunDockProvider";
import { isMobileShellPath, isPublicShellPath } from "../navigation/publicPaths";

export function GlobalExperienceLayer() {
  const pathname = usePathname();
  const mobileShell = isMobileShellPath(pathname);
  const queryRunKey = useSearchParams().get("runKey")?.trim() || "";
  const { registerRun } = useAiRunDock();

  useEffect(() => {
    if (!mobileShell && pathname !== "/ai-runs" && !isPublicShellPath(pathname) && queryRunKey) registerRun(queryRunKey);
  }, [mobileShell, pathname, queryRunKey, registerRun]);

  if (mobileShell) return null;
  return <AiRunDock />;
}
