"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAccessManifest } from "../auth/AccessManifestProvider";

export function TodayEntryBoundary({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const pathname = usePathname();
  const { loading } = useAccessManifest();

  return <>{pathname === "/today" && loading ? fallback : children}</>;
}
