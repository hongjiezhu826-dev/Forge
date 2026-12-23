"use client";

import { useEffect } from "react";

import { clearRetiredMascotStorage } from "./clearRetiredMascotStorage";

export function RetiredMascotStorageCleanup() {
  useEffect(() => {
    clearRetiredMascotStorage(window.localStorage);
  }, []);

  return null;
}
