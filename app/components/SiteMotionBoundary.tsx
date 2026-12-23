"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ToneTooltipProvider } from "../../vendor/tone/ui/tooltip";
import { SiteMotionProvider, supportsSiteMotion } from "./ui/Motion";

export function SiteMotionBoundary({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <SiteMotionProvider enabled={supportsSiteMotion(pathname)}><ToneTooltipProvider>{children}</ToneTooltipProvider></SiteMotionProvider>;
}
