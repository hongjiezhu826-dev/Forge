"use client";

import { useEffect } from "react";
import { subscribeToneVisualViewport } from "../../vendor/tone/visual-viewport";

export function MobileViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;

    const revealField = () => {
      window.cancelAnimationFrame(frame);
      if (viewport.scale !== 1) return;
      frame = window.requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!(field instanceof HTMLElement) || !field.matches("input, textarea, [contenteditable=true]")) return;
        const rect = field.getBoundingClientRect();
        const bar = field.closest('[role="dialog"]') ? null : document.querySelector(".global-app-mobile-bar");
        const body = field.closest(".m-sheet__body, .m-subpage__body")?.getBoundingClientRect();
        if (!body && !root.hasAttribute("data-mobile-keyboard")) return;
        const top = Math.max(viewport.offsetTop, body?.top ?? 0, bar?.getBoundingClientRect().bottom ?? 0);
        const bottom = Math.min(viewport.offsetTop + viewport.height, body?.bottom ?? window.innerHeight);
        if (rect.bottom > bottom - 12 || rect.top < top + 8) {
          field.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        }
      });
    };

    const unsubscribe = subscribeToneVisualViewport(({ keyboardInset, offsetTop, isKeyboardOpen }) => {
      const open = isKeyboardOpen && viewport.scale === 1;
      root.toggleAttribute("data-mobile-keyboard", open);
      root.style.setProperty("--m-keyboard-inset", (open ? keyboardInset : 0) + "px");
      root.style.setProperty("--m-viewport-top", (open ? offsetTop : 0) + "px");
      revealField();
    }, { writeCssVar: false });
    window.addEventListener("resize", revealField);
    document.addEventListener("focusin", revealField);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", revealField);
      document.removeEventListener("focusin", revealField);
      unsubscribe();
      root.removeAttribute("data-mobile-keyboard");
      root.style.removeProperty("--m-keyboard-inset");
      root.style.removeProperty("--m-viewport-top");
    };
  }, []);
  return null;
}
