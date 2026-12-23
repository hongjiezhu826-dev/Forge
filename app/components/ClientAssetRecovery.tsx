"use client";

import { useEffect } from "react";
import {
  cleanRefreshParamFromUrl,
  isStaleAssetError,
  triggerStaleAssetReload,
} from "../client/staleAssetRecovery";

export function ClientAssetRecovery() {
  useEffect(() => {
    const cleanedPath = cleanRefreshParamFromUrl(window.location.href);
    if (cleanedPath) {
      window.history.replaceState(window.history.state, "", cleanedPath);
    }

    const onError = (event: ErrorEvent) => {
      const target = event.target;
      if (target instanceof HTMLScriptElement && target.src.includes("/assets/")) {
        triggerStaleAssetReload();
        return;
      }
      if (target instanceof HTMLLinkElement && target.href.includes("/assets/")) {
        triggerStaleAssetReload();
        return;
      }
      if (isStaleAssetError(event.error ?? event.message)) {
        triggerStaleAssetReload();
      }
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      if (isStaleAssetError(event.reason)) {
        triggerStaleAssetReload();
      }
    };

    const onVitePreloadError = (event: Event) => {
      event.preventDefault();
      triggerStaleAssetReload();
    };

    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("vite:preloadError", onVitePreloadError);

    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("vite:preloadError", onVitePreloadError);
    };
  }, []);

  return null;
}
