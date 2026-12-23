"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";
import { usePathname } from "next/navigation";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import type { AccessManifest } from "./accessTypes";
import type { PlatformRole } from "../../db/accountGroupTypes";

type AccessManifestContextValue = {
  loading: boolean;
  manifest: AccessManifest | null;
  displayName?: string;
  accountKey?: string;
  platformRole?: PlatformRole;
};

type AccessManifestProviderProps = {
  children: ReactNode;
  initialManifest?: AccessManifest | null;
};

type SessionPayload = {
  authenticated?: boolean;
  displayName?: string;
  username?: string;
  accountGroup?: { id: string } | null;
  manifest?: AccessManifest;
  platformRole?: PlatformRole;
};

const AccessManifestContext = createContext<AccessManifestContextValue>({
  loading: true,
  manifest: null,
});

export function AccessManifestProvider({
  children,
  initialManifest,
}: AccessManifestProviderProps) {
  if (initialManifest !== undefined) {
    return (
      <AccessManifestContext.Provider value={{ loading: false, manifest: initialManifest }}>
        {children}
      </AccessManifestContext.Provider>
    );
  }

  return <FetchedAccessManifestProvider>{children}</FetchedAccessManifestProvider>;
}

function FetchedAccessManifestProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [value, setValue] = useState<AccessManifestContextValue>({
    loading: true,
    manifest: null,
  });

  useEffect(() => {
    let current: AbortController | undefined;
    async function refresh() {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store", signal: controller.signal });
        const data = response.ok ? await response.json() as SessionPayload : null;
        if (controller.signal.aborted) return;
        setValue({
          loading: false,
          manifest: data?.authenticated === true ? data.manifest ?? null : null,
          accountKey: data?.authenticated ? JSON.stringify([data.accountGroup?.id, data.username]) : undefined,
          displayName: data?.authenticated === true ? data.displayName || data.username : undefined,
          platformRole: data?.authenticated === true ? data.platformRole ?? "standard" : "standard",
        });
      } catch {
        if (!controller.signal.aborted) setValue({ loading: false, manifest: null });
      }
    }
    void refresh();
    const refreshVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("forge:session-invalidated", refresh);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      current?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("forge:session-invalidated", refresh);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [pathname]);

  return (
    <AccessManifestContext.Provider value={value}>
      {children}
    </AccessManifestContext.Provider>
  );
}

export function useAccessManifest(): AccessManifestContextValue {
  return useContext(AccessManifestContext);
}
