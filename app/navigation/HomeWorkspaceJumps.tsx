"use client";

import { ArrowDown } from "lucide-react";
import type { MouseEvent } from "react";

import { ButtonLink } from "../components/ui/Button";
import { scrollToWorkspaceSection, type WorkspaceSectionId } from "./workspaceScroll";

function isDirectClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0
    && !event.metaKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.altKey;
}

export function HomeWorkspaceJumps() {
  function jump(event: MouseEvent<HTMLAnchorElement>, sectionId: WorkspaceSectionId) {
    if (!isDirectClick(event)) return;
    event.preventDefault();
    window.history.replaceState(null, "", `/#${sectionId}`);
    scrollToWorkspaceSection(sectionId, "smooth");
  }

  return (
    <div className="home-command-actions">
      <ButtonLink actionId="jump-project-workspace" href="#project-workspace" icon={<ArrowDown />} onClick={(event) => jump(event, "project-workspace")} size="large" variant="secondary">
        项目工作台
      </ButtonLink>
      <ButtonLink actionId="jump-professional-workspace" href="#professional-workspace" icon={<ArrowDown />} onClick={(event) => jump(event, "professional-workspace")} size="large" variant="secondary">
        专业场景工作台
      </ButtonLink>
    </div>
  );
}
