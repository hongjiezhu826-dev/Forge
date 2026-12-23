"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { domMax, LazyMotion, MotionConfig } from "motion/react";
import { useToneInstantMotion } from "../../../vendor/tone/runtime";

type InputMode = "pointer" | "keyboard";
type SiteMotion = { enabled: boolean; reducedMotion: boolean; getInputMode: () => InputMode };
const MotionContext = createContext<SiteMotion>({ enabled: false, reducedMotion: false, getInputMode: () => "keyboard" });
export const supportsSiteMotion: (pathname: string) => boolean = () => true;

function subscribeReducedMotion(listener: () => void) {
  const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  media?.addEventListener("change", listener);
  return () => media?.removeEventListener("change", listener);
}
const getReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const serverReducedMotion = () => false;

/** Route scope and current input are shared by portals as well as page content. */
export function SiteMotionProvider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const inputMode = useRef<InputMode>("pointer");
  const instant = useToneInstantMotion();
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, serverReducedMotion) || instant;
  const getInputMode = useCallback(() => inputMode.current, []);
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-site-motion");
    const previousInput = root.getAttribute("data-site-input");
    const previousFocus = root.getAttribute("data-focus-input");
    root.dataset.focusInput = "keyboard";
    root.dataset.siteMotion = enabled && !instant ? "smooth" : "legacy";
    root.dataset.siteInput = inputMode.current;
    const setMode = (mode: InputMode) => {
      if (inputMode.current === mode) return;
      inputMode.current = mode;
      root.dataset.siteInput = mode;
    };
    const onPointer = () => {
      root.dataset.focusInput = "pointer";
      setMode("pointer");
    };
    const onKey = (event: KeyboardEvent) => {
      // Typing in a field selected with the mouse should not add a second navigation cue.
      if (event.ctrlKey || event.metaKey || event.altKey || ["Tab","ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End","Escape"].includes(event.key)) {
        root.dataset.focusInput = "keyboard";
      }
      if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) setMode("keyboard");
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      if (previousFocus === null) root.removeAttribute("data-focus-input");
      else root.dataset.focusInput = previousFocus;
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      if (previous === null) root.removeAttribute("data-site-motion");
      else root.setAttribute("data-site-motion", previous);
      if (previousInput === null) root.removeAttribute("data-site-input");
      else root.setAttribute("data-site-input", previousInput);
    };
  }, [enabled, instant]);
  const value = useMemo(() => ({ enabled, reducedMotion, getInputMode }), [enabled, reducedMotion, getInputMode]);
  return (
    <MotionContext.Provider value={value}>
      <LazyMotion features={domMax} strict>
        <MotionConfig reducedMotion={enabled && !instant ? "user" : "always"}>
          {children}
        </MotionConfig>
      </LazyMotion>
    </MotionContext.Provider>
  );
}

export function useSiteMotion() { return useContext(MotionContext); }
