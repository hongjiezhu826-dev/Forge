"use client";

import { useSyncExternalStore } from "react";
import type { AccessManifest } from "../auth/accessTypes";
import { qualificationModuleAt } from "../qualification/qualificationLocation";
import { currentMapTab, mapTabHref, mapTabs } from "../talent-map/atlasLocation";
import { openMountedSection } from "./sectionNavigation";

export const recruitmentSections = [
  { value: "interviews", label: "面试管理" },
  { value: "offers", label: "录用通知书" },
  { value: "talents", label: "人才库" },
  { value: "recycle", label: "回收站" },
] as const;

const qualificationSections = [
  { value: "standards", label: "任职资格标准" },
  { value: "employees", label: "员工资格档案" },
  { value: "reviews", label: "正式评审流" },
  { value: "idp", label: "发展计划 IDP" },
  { value: "analytics", label: "数据分析" },
];
const probationSections = [
  { value: "workbench", label: "试用期工作台" },
  { value: "hr", label: "HR 台账" },
  { value: "department", label: "部门试用期台账" },
  { value: "mine", label: "与我相关" },
];

export function developmentSections(href: string, manifest: AccessManifest) {
  if (href === "/qualification" && manifest.capabilities.qualification.canView && !manifest.scopeSummary.includes("qualification:self")) {
    return qualificationSections.filter(item => item.value !== "reviews" || manifest.qualificationFormalReview)
      .filter(item => !manifest.scopeSummary.includes("qualification:assigned-reviews") || item.value === "reviews")
      .map(item => ({ ...item, href: href + "?tab=" + item.value }));
  }
  if (href === "/talent-map" && manifest.capabilities.talentMap.canView) {
    return mapTabs.filter(item => !manifest.scopeSummary.includes("talent-map:personal-actions") || item.id === "actions")
      .map(item => ({ value: item.id, label: item.label, href: mapTabHref(item.id, new URLSearchParams()) }));
  }
  if (href === "/probation" && manifest.capabilities.probation.canView) {
    return probationSections.filter(item => item.value !== "hr" || manifest.capabilities.probation.canCreate)
      .filter(item => item.value !== "department" || manifest.scopeSummary.includes("probation:managed-departments"))
      .map(item => ({ ...item, href: href + "?view=" + item.value }));
  }
  return [];
}

export function workspaceSections(href: string, manifest: AccessManifest) {
  if (href === "/recruitment") {
    if (manifest.scopeSummary.includes("recruitment:assigned-work")) {
      const links = [{ value: "applications", label: "已指派应聘", href: "/recruitment?view=applications" },
        { value: "jobs", label: "相关岗位", href: "/recruitment?view=jobs" }];
      if (manifest.scopeSummary.includes("recruitment:assigned-directory-interviews"))
        links.push({ value: "interviews", label: "受邀面试", href: "/recruitment?view=interviews" });
      return links;
    }
    return recruitmentSections.filter(item => !manifest.scopeSummary.includes("recruitment:assigned-directory-interviews") || item.value === "interviews")
      .filter(item => !manifest.scopeSummary.includes("recruitment:managed-departments") || item.value !== "recycle")
      .map(item => ({ ...item, href: href + "?view=" + item.value }));
  }
  return developmentSections(href, manifest);
}

const locationEvents = ["popstate", "hashchange", "forge-workspace-view", "forge-talent-map-location"];
function subscribe(listener: () => void) {
  for (const event of locationEvents) window.addEventListener(event, listener);
  return () => { for (const event of locationEvents) window.removeEventListener(event, listener); };
}
const readLocation = () => window.location.search + window.location.hash;
const initialLocation = () => "";

export function WorkspaceSectionLinks({ href, pathname, manifest, label }: {
  href: string; pathname: string; manifest: AccessManifest; label: string;
}) {
  const [search, hash] = useSyncExternalStore(subscribe, readLocation, initialLocation).split("#");
  const params = new URLSearchParams(search);
  const view = params.get("view");
  let selected = view;
  const links = workspaceSections(href, manifest);
  if (links.length === 0) return null;
  switch (href) {
    case "/qualification":
      selected = qualificationModuleAt({ searchParams: params, hash: hash ? "#" + hash : "" }, Boolean(manifest.qualificationFormalReview));
      break;
    case "/talent-map":
      selected = currentMapTab(params);
      break;
    case "/probation":
      selected = view === "team" ? "mine" : view || "workbench";
      break;
  }
  return <nav className="global-app-section-links" data-module={href.slice(1)} aria-label={label + "子功能"}>
    {links.map(link => <a href={link.href} key={link.value}
      onClick={event => {
        if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
            openMountedSection(href, link.value)) event.preventDefault();
      }}
      aria-current={pathname === href && selected === link.value ? "location" : undefined}>{link.label}</a>)}
  </nav>;
}
