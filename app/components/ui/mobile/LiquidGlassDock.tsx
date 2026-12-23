"use client";

import { BriefcaseBusiness, CalendarDays, ChartNoAxesCombined, LayoutGrid, UsersRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ToneBottomTabBar } from "../../../../vendor/tone/mobile";
import { useAccessManifest } from "../../../auth/AccessManifestProvider";
import { analyticsSections } from "../../../m/analytics/sections";
import { mobileRecruitmentAccess } from "../../../m/recruitment/recruitmentRoute";

const ITEMS = [
  { id: "today", href: "/m/today", label: "工作", Icon: CalendarDays },
  { id: "recruitment", href: "/m/recruitment", label: "招聘", Icon: BriefcaseBusiness },
  { id: "org", href: "/m/org", label: "人才", Icon: UsersRound },
  { id: "analytics", href: "/m/analytics", label: "洞察", Icon: ChartNoAxesCombined },
  { id: "me", href: "/m/me", label: "更多", Icon: LayoutGrid },
] as const;

export function LiquidGlassDock() {
  const pathname = usePathname();
  const { manifest } = useAccessManifest();
  if (!manifest) return null;
  const items = ITEMS.filter(({ id }) => {
    if (id === "today") return manifest.capabilities.operations.canView;
    if (id === "recruitment") return mobileRecruitmentAccess(manifest, manifest.role).canView;
    if (id === "org") return manifest.role !== "visitor" && manifest.role !== "recruitment_specialist";
    if (id === "analytics") return analyticsSections(manifest.role, manifest).length > 0;
    return true;
  }).map(({ Icon, ...item }) => ({ ...item, icon: <Icon aria-hidden="true" size={20} /> }));
  const activeId = pathname === "/m/inbox" ? "today" : items.find(({ href }) => pathname === href || pathname.startsWith(href + "/"))?.id;
  return <ToneBottomTabBar ariaLabel="移动端导航" items={items} linkComponent={Link} activeId={activeId}
    pathname={pathname} position="fixed" className="m-dock-frame" />;
}
