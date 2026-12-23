"use client";

import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { ToneBadge } from "../../vendor/tone/ui/badge";
import { ToneKpiCard } from "../../vendor/tone/ui/kpi-card";
import MotionLink from "../components/ui/MotionLink";
import { ToneProgress } from "../../vendor/tone/ui/progress";
import { ToneRollingNumber } from "../../vendor/tone/ui/rolling-number";
import { HoverTrackList, SpotlightCard } from "../components/ui/motion/primitives";
import type { TodayKpi } from "../../db/todaySummary";

export function TodayKpiMotionCard({ kpi, href }: { kpi: TodayKpi; href?: string }) {
  const progress = kpi.kind === "qualification" ? undefined : kpi.progress;
  const progressLabel = kpi.kind === "employees" ? "在岗员工占当前档案比例" : "核定编制填充比例";
  const divider = kpi.title.indexOf(" / ");
  const card = (
    <ToneKpiCard
      className={href ? "today-kpi tone-hover-card" : "today-kpi"}
      label={divider < 0 ? kpi.title : <>
        <span className="today-metric-subject">{kpi.title.slice(0, divider + 2)}</span>{" "}<span className="today-metric-subject">{kpi.title.slice(divider + 3)}</span>
      </>}
      value={kpi.value}
      suffix={" " + kpi.unit}
      icon={href && <ArrowUpRight size={15} aria-hidden="true" />}
      footer={progress !== undefined &&
        <progress aria-label={progressLabel} title={progressLabel + " " + progress + "%"} max={100} value={progress} />}
      comparison={
        <span className="today-kpi-detail">
          <ToneBadge tone={kpi.tone === "warning" ? "warning" : "neutral"}>{kpi.status}</ToneBadge>
          {kpi.detail && <span>{kpi.detail}</span>}
          {kpi.kind === "recruitment" && progress !== undefined && <span>编制填充率 {progress}%</span>}
        </span>
      }
    />
  );
  return href
    ? <MotionLink className="today-kpi-shell" data-tone={kpi.tone} href={href}>{card}</MotionLink>
    : <article className="today-kpi-shell" data-tone={kpi.tone}>{card}</article>;
}

export function TodayTaskListMotion({ children }: { children: ReactNode }) {
  return (
    <HoverTrackList
      className="today-task-track"
      itemSelector="li.today-task"
      pillClassName="today-task-track__pill"
    >
      {children}
    </HoverTrackList>
  );
}

export function TodayProjectMotionCard({
  tone,
  detailKey,
  name,
  averageProgress,
  titleLink,
  footer,
  index,
}: {
  tone: "brand" | "success";
  detailKey: string;
  name: string;
  averageProgress: number | null;
  titleLink: ReactNode;
  footer: ReactNode;
  index: number;
}) {
  return (
    <SpotlightCard className="today-project-shell" lift={false} staggerIndex={index}>
      <article
        className="today-project"
        data-tone={tone}
        data-motion-detail-card=""
        data-motion-detail-key={detailKey}
      >
        <div className="today-project-title">
          <h3 data-motion-title="" aria-label={name}>{titleLink}</h3>
          {averageProgress === null ? <span>暂无任务</span> :
            <strong><span className="sr-only">平均进度 </span><ToneRollingNumber value={averageProgress} suffix="%" /></strong>}
        </div>
        {averageProgress !== null && <ToneProgress className="today-project-meter" value={averageProgress} size="sm" tone="neutral"
          ariaLabel={name + "平均任务进度"} />}
        {footer}
      </article>
    </SpotlightCard>
  );
}
