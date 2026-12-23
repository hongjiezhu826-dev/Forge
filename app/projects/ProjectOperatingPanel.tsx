"use client";
import { businessDate, isCurrentTaskOverdue } from "./taskDeadline";

import { Activity } from "lucide-react";

import { Button } from "../components/ui/Button";
import { Disclosure } from "../components/ui/Disclosure";
import { ReadableText } from "../components/ui/ReadableText";
import { StatusTag } from "../components/ui/StatusTag";
import type { ProjectHub } from "./projectHubTypes";

export const riskLabels = { blocked: "受阻", overdue: "任务逾期", unowned: "责任缺口" } as const;
export type RiskKind = keyof typeof riskLabels;
export const riskKinds = ["blocked", "overdue", "unowned"] as const;

export function projectRisks(projects: ProjectHub[], now?: Date) {
  const items = projects.flatMap(project => project.actions
    .filter(action => action.status !== "done")
    .map(action => ({ project, action, overdue: isCurrentTaskOverdue(action.dueDate, action.status, now) })),
  ).sort((a, b) => Number(b.action.status === "blocked") - Number(a.action.status === "blocked") || Number(b.overdue) - Number(a.overdue));
  return {
    blocked: items.filter(item => item.action.status === "blocked"),
    overdue: items.filter(item => item.overdue),
    unowned: items.filter(item => !item.action.owner.trim() || !item.action.dueDate),
  };
}

export function ProjectOperatingPanel({
  project,
  risks,
  now,
  onInspect,
  onTask,
}: {
  project: ProjectHub;
  onTask: (action: ProjectHub["actions"][number]) => void;
  risks: ReturnType<typeof projectRisks>;
  now?: Date;
  onInspect: (kind: RiskKind) => void;
}) {
  const blocked = risks.blocked.length;
  const overdue = risks.overdue.length;
  const lateMilestones = project.milestones.filter(item => isCurrentTaskOverdue(item.dueDate, item.status, now));
  const unowned = risks.unowned.length;
  const pendingEvidence = project.evidence.some(item => item.state !== "confirmed");
  const reviewGap = !project.verification.reviewDate || project.verification.reviewDate < businessDate(now);
  const issueCount = blocked * 2 + overdue * 2 + unowned + Number(pendingEvidence) + Number(reviewGap);
  const next = blocked ? "先解除受阻任务" : overdue ? "先处理逾期任务" : unowned ? "补齐责任人与日期" : reviewGap ? "补齐复盘日期" : "按计划推进";

  return (
    <section className="project-operating-memory" aria-label="项目概况与风险">
      <div className="project-health-row">
        <div className="project-health-label">
          <Activity aria-hidden="true" size={16} />
          <span>任务健康度</span>
          <StatusTag status={issueCount >= 5 ? "danger" : issueCount >= 2 ? "warning" : "success"}>
            {issueCount >= 5 ? "高风险" : issueCount >= 2 ? "需关注" : "健康"}
          </StatusTag>
          <span className="project-next-step">{next}</span>
        </div>
        <div className="project-risk-counts">
          {lateMilestones.length > 0 && <Disclosure label={`里程碑超期 ${lateMilestones.length}`}>
            {lateMilestones.map(milestone => <div key={milestone.id}>
              <strong>{milestone.title} · {milestone.dueDate}</strong>
              {project.actions.filter(task => task.milestoneId === milestone.id && task.status !== "done")
                .map(task => <Button key={task.id} size="small" variant="quiet" onClick={() => onTask(task)}>{task.task}</Button>)}
            </div>)}
          </Disclosure>}
          {riskKinds.map(kind => {
            const count = risks[kind].length;
            const label = riskLabels[kind];
            return count ? (
              <Button key={kind} size="small" variant="quiet" data-tone={kind === "unowned" ? "warning" : "danger"}
                aria-label={`当前项目${label} ${count}`} onClick={() => onInspect(kind)}>
                {label} <strong>{count}</strong>
              </Button>
            ) : <span key={kind}>{label} 0</span>;
          })}
        </div>
      </div>
      {project.currentJudgment.trim() && (
        <Disclosure className="project-current-brief" label="当前要推进什么">
          <ReadableText text={project.currentJudgment} />
        </Disclosure>
      )}
    </section>
  );
}
