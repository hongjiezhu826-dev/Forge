"use client";

import { m } from "motion/react";
import { useSiteMotion } from "../ui/Motion";

export function AccessStateVisual({ variant }: { variant: "permission" | "closed" }) {
  const { reducedMotion } = useSiteMotion();
  const drawTransition = reducedMotion
    ? { duration: 0 }
    : { duration: 0.72, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <div className="access-state-emblem" data-variant={variant} aria-hidden="true">
      <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
        {variant === "permission" ? (
          <>
            <m.path
              d="M22 4.5L36 10.2V21.5C36 30.2 29.8 36.7 22 39.5C14.2 36.7 8 30.2 8 21.5V10.2L22 4.5Z"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0, opacity: 0.3 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={drawTransition}
            />
            <m.rect
              x="16.5"
              y="20.5"
              width="11"
              height="9"
              rx="2.2"
              stroke="currentColor"
              strokeWidth="2"
              initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ ...drawTransition, delay: reducedMotion ? 0 : 0.25 }}
            />
            <m.path
              d="M19 20.5V17.5C19 15.8 20.3 14.5 22 14.5C23.7 14.5 25 15.8 25 17.5V20.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ ...drawTransition, delay: reducedMotion ? 0 : 0.38 }}
            />
          </>
        ) : (
          <>
            <m.circle
              cx="22"
              cy="22"
              r="16.5"
              stroke="currentColor"
              strokeWidth="2.1"
              initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0, opacity: 0.3 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={drawTransition}
            />
            <m.path
              d="M22 13V22L28 25.5"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ ...drawTransition, delay: reducedMotion ? 0 : 0.28 }}
            />
          </>
        )}
      </svg>
    </div>
  );
}
