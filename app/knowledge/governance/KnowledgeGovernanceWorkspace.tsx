"use client";

import type { UserRole } from "../../auth/roles";
import { ShieldCheck } from "lucide-react";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatusTag } from "../../components/ui/StatusTag";
import {
  CandidateQueue,
  KnowledgeIntake,
  KnowledgeMetricsPanel,
  ProjectFeedbackForm,
} from "../KnowledgeFlywheel";
import type {
  KnowledgeCandidate,
  KnowledgeMetrics,
  ProjectFeedbackRecord,
} from "../../../db/knowledgeFlywheel";
import type { KnowledgeItem } from "../../../db/knowledgeLibrary";

export type KnowledgeGovernanceData = {
  items: KnowledgeItem[];
  candidates: KnowledgeCandidate[];
  metrics: KnowledgeMetrics;
  feedback: ProjectFeedbackRecord[];
  role: UserRole;
};

export function KnowledgeGovernanceWorkspace({
  data,
}: {
  data: KnowledgeGovernanceData;
}) {
  return (
    <section className="knowledge-governance-panel">
      <SectionHeader
        actions={<><StatusTag status="neutral">共享 {data.items.length}</StatusTag><StatusTag status="warning">待处理 {data.candidates.filter((item) => item.status === "pending").length}</StatusTag></>}
        index="04"
        title={<span className="knowledge-section-title"><ShieldCheck aria-hidden="true" size={24} strokeWidth={1.8} />审核与复盘</span>}

      />
      <div className="flywheel-stack">
        <KnowledgeIntake initialScope="shared" lockScope role={data.role} />
        <CandidateQueue candidates={data.candidates} role={data.role} />
        <ProjectFeedbackForm knowledgeOptions={data.items.map(({ id, title }) => ({ id, title }))} />
        <KnowledgeMetricsPanel feedback={data.feedback} metrics={data.metrics} />
      </div>
    </section>
  );
}
