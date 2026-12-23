"use client";

import { createContext, type Dispatch, type ReactNode, type SetStateAction, useContext, useEffect, useState } from "react";
import { useAccessManifest } from "../auth/AccessManifestProvider";

type Entries = Map<string, { text: string }>;
const DraftContext = createContext<[Entries, Dispatch<SetStateAction<Entries>>] | null>(null);

// Only the active mobile layout owns these drafts. No message content is persisted.
function DraftScope({ children }: { children: ReactNode }) {
  const state = useState<Entries>(() => new Map());
  const [, setEntries] = state;
  useEffect(() => {
    const clear = () => setEntries(new Map());
    window.addEventListener("forge:session-invalidated", clear);
    window.addEventListener("forge:account-group-stale", clear);
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("forge:session-invalidated", clear);
      window.removeEventListener("forge:account-group-stale", clear);
      window.removeEventListener("pagehide", clear);
    };
  }, [setEntries]);
  return <DraftContext.Provider value={state}>{children}</DraftContext.Provider>;
}

export function MobileDraftProvider({ initialAccount, children }: { initialAccount: string; children: ReactNode }) {
  const { accountKey, loading } = useAccessManifest();
  return <DraftScope key={loading ? initialAccount : accountKey}>{children}</DraftScope>;
}

export function useMobileDraft(key: string) {
  const context = useContext(DraftContext);
  if (!context) throw new Error("useMobileDraft requires MobileDraftProvider");
  const [entries, setEntries] = context;
  const entry = entries.get(key);

  function update(text: string) {
    setEntries(current => {
      const next = new Map(current);
      if (text) next.set(key, { text });
      else next.delete(key);
      return next;
    });
  }

  function submitted() {
    setEntries(current => {
      // A late response must not delete text entered after leaving and reopening this form.
      if (!entry || current.get(key) !== entry) return current;
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }

  return [entry?.text ?? "", update, submitted] as const;
}
