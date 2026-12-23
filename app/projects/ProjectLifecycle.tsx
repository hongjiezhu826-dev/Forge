"use client";

import { useState } from "react";
import { lifecycleLabels, type ProjectLifecycle as Lifecycle } from "../../lib/projects/collaboration";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { Button } from "../components/ui/Button";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { DialogPresence } from "../components/ui/Dialog";
import { InlineNotice } from "../components/ui/InlineNotice";
import { collaborationRequest, ProjectCollaboration } from "./ProjectCollaboration";
import type { ProjectHub } from "./projectHubTypes";

export function ProjectLifecycle({ project, canManage, dirty, onSaved }: {
  project: ProjectHub;
  canManage: boolean;
  dirty: boolean;
  onSaved: (project: ProjectHub) => void;
}) {
  const lifecycle = project.lifecycle ?? "active";
  const [pendingValue, setPendingValue] = useState<Lifecycle | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(false);
  const value = pendingValue ?? lifecycle;

  async function change(next: Lifecycle) {
    if (busy || dirty || next === lifecycle) return;
    setPendingValue(next);
    setBusy(true);
    setError("");
    try {
      await collaborationRequest(project.id, { action: "lifecycle", lifecycle: next, expectedVersion: project.version });
      const { response, data } = await fetchForgeJson<{ projects: ProjectHub[]; error?: string }>("/api/project-hubs");
      if (!response.ok) throw new Error(data.error ?? "刷新失败");
      const fresh = data.projects.find(item => item.id === project.id);
      if (fresh) onSaved(fresh);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "状态更新失败");
    } finally {
      setPendingValue(null);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="project-lifecycle-controls">
        {canManage ? (
          <ChoiceSelect compact className="project-lifecycle-select ui-field__control" aria-label="项目状态" value={value} disabled={busy || dirty}
            onValueChange={next => void change(next as Lifecycle)}
            options={Object.entries(lifecycleLabels).map(([key, label]) => ({ value: key, label }))} />
        ) : <span className="project-lifecycle-label">{lifecycleLabels[lifecycle]}</span>}
        <Button size="small" variant="secondary" onClick={() => setSettings(true)}>提醒与订阅</Button>
      </div>
      {(dirty || error) && (
        <div className="project-lifecycle-notices">
          {dirty && <small>正在同步编辑内容，请稍候再更改项目状态。</small>}
          {error && <InlineNotice tone="error">{error}</InlineNotice>}
        </div>
      )}
      <DialogPresence>
        {settings && <ProjectCollaboration open key={project.id} projectId={project.id} onClose={() => setSettings(false)} />}
      </DialogPresence>
    </>
  );
}
