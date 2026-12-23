import type { ReactNode } from "react";
import { ChevronRight, Search } from "lucide-react";
import { MobileRowButton } from "../../components/ui/mobile/MobilePrimitives";
import type { ApplicationStage } from "../../recruitment/recruitmentTypes";
import { ReadableText } from "../../components/ui/ReadableText";
import { timestampMs } from "../../recruitment/recruitmentTime";

export const stageLabels: Record<ApplicationStage, string> = {
  new: "简历筛选中", screening: "简历筛选中", interview: "面试中", interview_passed: "面试通过", offer: "Offer 跟进", accepted: "已接受 Offer",
  hired: "已入职", rejected: "已淘汰", withdrawn: "候选人退出", talent_pool: "人才库",
};

export function dateLabel(value?: string) {
  const time = timestampMs(value);
  if (!Number.isFinite(time)) return "待确认";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time);
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`m-badge m-badge--${tone}`}>{children}</span>;
}
export function StageBadge({ stage }: { stage: ApplicationStage }) {
  const tone = stage === "interview" ? "brand" : ["interview_passed", "hired", "accepted"].includes(stage) ? "positive" : stage === "offer" ? "warning" : "neutral";
  return <Badge tone={tone}>{stageLabels[stage]}</Badge>;
}

export function RecruitmentAvatar({ name }: { name: string }) {
  const characters = Array.from(name.trim());
  const tone = characters.reduce((sum, character) => sum + character.codePointAt(0)!, 0) % 6;
  return <span className="ui-person-avatar" data-avatar-tone={tone} data-size="lg" data-shape="square" aria-hidden="true">
    {characters.slice(-2).join("")}
  </span>;
}

export function RecruitmentCard({ name, subtitle, badge, next, action, tag, onClick, id, avatar = true }: {
  name: string; subtitle: string; badge?: ReactNode; next?: string; action?: string; tag?: ReactNode; onClick: () => void; id?: string; avatar?: boolean;
}) {
  return <MobileRowButton className="m-card m-rec-feed m-stagger-item" onClick={onClick} id={id}>
    <span className="m-rec-feed-head">
      {avatar && <RecruitmentAvatar name={name} />}
      <span className="m-rec-feed-copy"><span className="m-rec-name-line"><b>{name}</b>{tag}</span><span className="m-rec-meta">{subtitle}</span></span>
      {badge || <ChevronRight aria-hidden size={17} />}
    </span>
    {next && <span className="m-tile m-rec-next"><span>{next}</span><span>{action || "查看详情"} <ChevronRight size={14} aria-hidden /></span></span>}
  </MobileRowButton>;
}

export function SearchBox({ label, placeholder = label, value, onChange }: { label: string; placeholder?: string; value: string; onChange: (value: string) => void }) {
  return <label className="m-rec-search"><Search size={17} aria-hidden /><input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></label>;
}

export function Fields({ items }: { items: [string, string | undefined][] }) {
  return <dl className="m-rec-fields">{items.filter(([, value]) => value).map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function RecruitmentNarrative({ title, text }: { title: string; text?: string }) {
  if (!text?.trim()) return null;
  return <section className="m-rec-narrative"><h3>{title}</h3><ReadableText text={text} /></section>;
}

export function StateCard({ children }: { children: ReactNode }) {
  return <div className="m-card m-rec-state" role="status">{children}</div>;
}
