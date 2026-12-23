"use client";

import { useState } from "react";
import { ToneTabs, ToneTabPanel } from "../../vendor/tone/ui/tabs";
import { AssessmentGovernance } from "../admin/users/AssessmentGovernance";
import { AssessmentHub } from "../profile/assessment/AssessmentHub";
import { OwnerAssessmentDispatch } from "./OwnerAssessmentDispatch";

type WorkspaceTab = "mine" | "dispatch" | "records";

const ownerTabs = [
  { value: "mine", label: "我的测评" },
  { value: "dispatch", label: "测评分发" },
  { value: "records", label: "全员测评与综合报告" },
] as const;

function readInitialWorkspaceTab(canDistribute: boolean): WorkspaceTab {
  if (!canDistribute || typeof window === "undefined") return "mine";
  const tab = new URLSearchParams(window.location.search).get("view");
  if (tab === "dispatch" || tab === "records") return tab;
  return "mine";
}

export function TalentAssessmentWorkspace({ canDistribute }: { canDistribute: boolean }) {
  const [tab, setTab] = useState<WorkspaceTab>(() => readInitialWorkspaceTab(canDistribute));

  if (!canDistribute) {
    return <AssessmentHub basePath="/talent-assessment" />;
  }

  const handleTabChange = (next: WorkspaceTab) => {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = next === "mine" ? "/talent-assessment" : `/talent-assessment?view=${next}`;
      window.history.replaceState(null, "", url);
    }
  };

  return (
    <div className="ta-workspace">
      <ToneTabs<WorkspaceTab>
        items={ownerTabs}
        value={tab}
        onChange={handleTabChange}
        ariaLabel="人才测评工作区切换"
        size="md"
        className="ta-workspace-tabs"
      >
        <ToneTabPanel value="mine" keepMounted={false}>
          {tab === "mine" && <AssessmentHub basePath="/talent-assessment" />}
        </ToneTabPanel>
        <ToneTabPanel value="dispatch" keepMounted={false}>
          {tab === "dispatch" && <OwnerAssessmentDispatch />}
        </ToneTabPanel>
        <ToneTabPanel value="records" keepMounted={false}>
          {tab === "records" && <AssessmentGovernance />}
        </ToneTabPanel>
      </ToneTabs>
    </div>
  );
}
