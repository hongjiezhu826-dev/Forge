"use client";

import { useEffect, useState, type ReactNode } from "react";
import { employeeArchiveHref } from "../admin/employees/archiveLocation";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { Button, ButtonLink } from "../components/ui/Button";
import { ActionBar } from "../components/ui/ActionBar";
import { Drawer, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { StatusTag } from "../components/ui/StatusTag";
import type { RecruitmentApplication, RecruitmentWorkspace } from "./recruitmentTypes";
import { interviewerName } from './interviewerIdentity';
import { ProbationHandoffLink, type RecruitmentHandoff } from "./RecruitmentArrival";

export function HiredApplicationHistory({ item, workspace, title, ownerName, dateLabel, decisionLabels, onClose, open = true, onExitComplete, children }: {
  item: RecruitmentApplication;
  workspace: RecruitmentWorkspace;
  title: string;
  ownerName: string;
  dateLabel: (value: string) => string;
  decisionLabels: Record<string, string>;
  onClose: () => void;
  open?: boolean;
  onExitComplete?: () => void;
  children: ReactNode;
}) {
  type Handoff = RecruitmentHandoff & { failed?: boolean };
  const [link, setLink] = useState<Handoff>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ hiredEmployeeFor: item.id });
    fetchForgeJson<Handoff>("/api/recruitment-os?" + query, { signal: controller.signal })
      .then(({ response, data }) => {
        if (!response.ok) throw new Error("employee_link_unavailable");
        if (!controller.signal.aborted) setLink(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLink({ employeeId: null, failed: true });
      });
    return () => controller.abort();
  }, [item.id, attempt]);
  const interviews = workspace.interviews.filter(interview => interview.applicationId === item.id).sort((a, b) => a.roundNumber - b.roundNumber);
  const decisions = workspace.decisions.filter(decision => decision.applicationId === item.id);
  return <Drawer motion="smooth" open={open} onExitComplete={onExitComplete} ariaLabel="已入职申请履历" className="ros-application-drawer" onClose={onClose}>
    <OverlayHeader title="已入职申请履历" onClose={onClose}/>
    <OverlayBody>
    <article className="ros-application-detail">
      <header><div><h3>{title}</h3><p>经办人 {ownerName}{item.source && " · " + item.source}</p></div><StatusTag status="success">已入职 · 已交接</StatusTag></header>
      {!link && <p role="status">正在核对员工档案…</p>}
      {(link?.employeeId || link?.probation) && <ActionBar label="入职交接档案">
        {link.employeeId && <ButtonLink href={employeeArchiveHref(link.employeeId)}>打开员工档案</ButtonLink>}
        <ProbationHandoffLink handoff={link} caseLabel="查看试用档案" />
      </ActionBar>}
      {link?.failed && <p role="status">员工档案关联暂未载入。 <Button onClick={() => { setLink(undefined); setAttempt(n => n + 1); }}>重试</Button></p>}
      {children}
      {interviews.length > 0 && <section><h4>面试记录</h4><ol className="ros-timeline">{interviews.map(round =>
        <li key={round.id}><i /><div><b>{round.roundName || `第 ${round.roundNumber} 轮`}</b><span>{({ scheduled: "已安排", completed: "已完成", cancelled: "已取消" })[round.status]}</span><small>{dateLabel(round.scheduledAt)} · {round.interviewers.map(ref=>interviewerName(workspace,round,ref)).join("、") || "面试官未记录"}</small></div></li>
      )}</ol></section>}
      {decisions.length > 0 && <section><h4>录用决定</h4><div className="ros-decision-history">{decisions.map(decision =>
        <article key={decision.id}><b>{decisionLabels[decision.outcome] || decision.outcome}</b><p>{decision.rationale}</p>{decision.evidence && <p>{decision.evidence}</p>}<small>{decision.decidedBy} · {dateLabel(decision.createdAt)}</small></article>
      )}</div></section>}
    </article>
    </OverlayBody>
  </Drawer>;
}
