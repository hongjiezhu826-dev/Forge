import { ArrowUpRight } from "lucide-react";

type CandidateMessageCardProps = {
  href: string;
  title: string;
  subtitle?: string;
  className?: string;
};

export function CandidateMessageCard({ href, title, subtitle, className = "" }: CandidateMessageCardProps) {
  return (
    <a className={`candidate-message-card ${className}`.trim()} href={href}>
      <span className="candidate-message-card__kind">候选人卡片</span>
      <h3>{title}</h3>
      <p>当前职位 · {subtitle || "待确认"}</p>
      <span className="candidate-message-card__action">查看详情 <ArrowUpRight size={16} strokeWidth={1.8} aria-hidden="true" /></span>
    </a>
  );
}
