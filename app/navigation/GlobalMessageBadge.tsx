"use client";

import { createContext } from "react";
import { m } from "motion/react";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";

export const MobileUnreadContext = createContext<{ count?: number; error?: string }>({});

export function GlobalMessageBadge({ count }: { count: number }) {
  const { reducedMotion } = useSiteMotion();
  return (
    <m.span
      key={count}
      className="global-unread-badge"
      aria-label={count + "条未读私信"}
      initial={reducedMotion ? false : { scale: 1.35 }}
      animate={{ scale: 1 }}
      transition={reducedMotion ? { duration: 0 } : FORGE_SPRINGS.vivid}
    />
  );
}
