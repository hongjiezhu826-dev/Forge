"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { Button, IconButton } from "../components/ui/Button";
import { Dialog, OverlayHeader, OverlayBody, OverlayFooter } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import type { ProjectHub } from "./projectHubTypes";
import "./project-create.css";

type ProjectDraft = { templateId?: string; direct?: boolean; name?: string; brief?: string };

export async function requestProjectCreation({ templateId = "", direct = false, name = "", brief = "" }: ProjectDraft) {
  const { response, data } = await fetchForgeJson<{ error?: string; project?: ProjectHub }>("/api/project-hubs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source: "blank",
      templateId,
      snapshot: {
        workspaceType: "forge",
        directCreate: direct,
        ...(name.trim() && { projectName: name.trim() }),
        ...(brief.trim() && { causality: { rationale: brief.trim() } }),
      },
    }),
  });
  if (!response.ok || !data.project) throw new Error(data.error || "项目创建失败。");
  return data.project;
}

type CreateDialogProps = {
  onClose: () => void;
  onSave: (name: string, brief: string) => Promise<unknown>;
  error: string;
  saving: boolean;
  open?: boolean;
  onExitComplete?: () => void;
};

export function ProjectCreateDialog({ onClose, onSave, error, saving, open = true, onExitComplete }: CreateDialogProps) {
  const firstField = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");

  return (
    <Dialog size="md" open={open} onExitComplete={onExitComplete} motion="smooth" className="project-create-dialog"
      backdropClassName="project-create-backdrop" labelledBy="project-create-title" initialFocusRef={firstField}
      closeOnBackdrop={!saving} closeOnEscape={!saving} onClose={() => { if (!pending.current) onClose(); }}>
      <OverlayHeader title="新建项目" headingId="project-create-title" actions={
        <IconButton actionId="project-create-close" disabled={saving} label="关闭新建项目" onClick={onClose}>
          <X size={18} />
        </IconButton>
      } />
      <form id="project-create-form" className="project-create-form" onSubmit={async event => {
        event.preventDefault();
        if (pending.current || saving || name.trim().length < 2) return;
        pending.current = true;
        try {
          await onSave(name, brief);
        } finally {
          pending.current = false;
        }
      }}>
        <OverlayBody><div className="project-create-fields">
          <Field label="项目名称" required>
            <input ref={firstField} value={name} maxLength={120} disabled={saving}
              onChange={event => setName(event.target.value)} placeholder="例如：装配车间新员工带教试点" />
          </Field>
          <Field label="当前要推进什么">
            <textarea value={brief} maxLength={800} rows={3} disabled={saving}
              onChange={event => setBrief(event.target.value)} placeholder="写下要解决的问题或要交付的结果" />
          </Field>
        </div>
        {error && <p role="alert" className="project-create-error">{error}</p>}
        </OverlayBody><OverlayFooter>
          <Button actionId="project-create-cancel" disabled={saving} onClick={onClose}>取消</Button>
          <Button actionId="project-create-confirm" type="submit" variant="primary" loading={saving}
            disabled={saving || name.trim().length < 2}>确认并建立项目</Button>
        </OverlayFooter>
      </form>
    </Dialog>
  );
}
