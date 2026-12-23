import { Archive, Boxes, Building2, Check, CircleHelp, CircuitBoard, Factory, Landmark, Megaphone, PenLine, UsersRound, type LucideIcon } from "lucide-react";

import { StatusTag } from "../components/ui/StatusTag";
import type { QualificationStandard } from "./types";

const centerStyles = [
  { name: /财务|财经|财会|资金|finance/i, tone: "teal", icon: Landmark },
  { name: /人力|人事|行政|human resources|\bhr\b/i, tone: "violet", icon: UsersRound },
  { name: /技术|研发|信息|工程|engineering|technology|r&d/i, tone: "blue", icon: CircuitBoard },
  { name: /制造|生产|工厂|manufacturing|production/i, tone: "copper", icon: Factory },
  { name: /供应链|采购|物流|supply|logistics/i, tone: "olive", icon: Boxes },
  { name: /销售|营销|市场|商务|marketing|sales/i, tone: "rose", icon: Megaphone },
] as const;

export function qualificationCenterStyle(center: string) {
  const name = center.trim();
  if (!name || name === "未归类中心") return { tone: "neutral", icon: Building2 };
  const known = centerStyles.find(style => style.name.test(name));
  if (known) return known;

  // A local center keeps its color when filters, pagination or directory order change.
  let hash = 0;
  for (const character of name) hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  return { tone: centerStyles[hash % centerStyles.length].tone, icon: Building2 };
}

export function QualificationCenterMark({ icon: Icon }: { icon: LucideIcon }) {
  return <span aria-hidden="true" className="q-center-mark"><Icon size={20} strokeWidth={1.8} /></span>;
}

export function QualificationOrganizationPath({ center, department }: { center: string; department: string }) {
  return <span className="q-standard-org-path"><b>{center}</b><span aria-hidden="true"> / </span>{department}</span>;
}

export function QualificationLevelPill({ level }: { level: string }) {
  return <span className="q-level-pill" data-level={level.trim()}>{level}</span>;
}

const standardStates = {
  draft: { label: "草稿", status: "draft", icon: PenLine },
  published: { label: "已发布", status: "success", icon: Check },
  retired: { label: "已停用", status: "neutral", icon: Archive },
} as const;

export function QualificationStandardStatus({ status }: { status: QualificationStandard["status"] }) {
  const { label, status: tone, icon: Icon } = standardStates[status] ?? { label: status || "未记录", status: "neutral", icon: CircleHelp };
  return <StatusTag className="q-standard-status" data-standard-status={status} status={tone}>
    <Icon aria-hidden="true" size={13} />{label}
  </StatusTag>;
}
