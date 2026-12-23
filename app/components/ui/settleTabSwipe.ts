import type { TouchEvent } from "react";

// A paused touch can end without native scroll snapping. Align the rail without selecting a tab.
export function settleTabSwipe({ currentTarget: viewport, touches }: TouchEvent<HTMLDivElement>, count: number, reducedMotion: boolean) {
  if (touches.length || viewport.scrollWidth <= viewport.clientWidth || getComputedStyle(viewport).scrollSnapType !== "x mandatory") return;
  const released = viewport.scrollLeft;
  const tabWidth = viewport.scrollWidth / count;
  const left = Math.round(released / tabWidth) * tabWidth;
  if (Math.abs(released - left) <= 1) return;

  // Let native momentum and CSS snapping take over before correcting a stationary rail.
  window.setTimeout(() => {
    if (viewport.scrollLeft === released) {
      viewport.scrollTo({ left, behavior: reducedMotion ? "instant" : "smooth" });
    }
  }, 80);
}
