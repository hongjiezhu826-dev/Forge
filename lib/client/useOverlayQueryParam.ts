"use client";

import { useCallback, useSyncExternalStore } from "react";

const queryChangeEvent = "overlay-query-change";
const serverSnapshot = () => null;

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(queryChangeEvent, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(queryChangeEvent, onChange);
  };
}

export function useOverlayQueryParam(paramName: string) {
  const getSnapshot = useCallback(() => new URLSearchParams(window.location.search).get(paramName), [paramName]);
  const value = useSyncExternalStore(subscribe, getSnapshot, serverSnapshot);

  const update = useCallback((nextValue: string | null) => {
    const url = new URL(window.location.href);
    if (nextValue === null) url.searchParams.delete(paramName);
    else url.searchParams.set(paramName, nextValue);
    window.history.replaceState(window.history.state, "", url.href);
    window.dispatchEvent(new Event(queryChangeEvent));
  }, [paramName]);

  const open = useCallback((nextValue: string) => update(nextValue), [update]);
  const close = useCallback(() => update(null), [update]);
  return { value, open, close };
}
