"use client";

import { useState } from "react";
import { Upload } from "lucide-react";

import { ButtonLink } from "../components/ui/Button";
import { DialogPresence, ModalShell } from "../components/ui/Dialog";
import { InlineNotice } from "../components/ui/InlineNotice";
import { useTransientToast } from "../components/ui/useTransientToast";
import { PersonalKnowledgeUploadForm, type KnowledgeNotice } from "../my-knowledge/PersonalKnowledgeWorkspace";

export function PersonalUploadDialog() {
  const [draftId, setDraftId] = useState(0);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<KnowledgeNotice | null>(null);
  useTransientToast(notice?.text ?? "", notice?.tone ?? "info", { key: "catalog-personal-upload" });

  function report(next: KnowledgeNotice) {
    setNotice(next);
    if (next.tone === "success") setOpen(false);
  }

  return <>
    <ButtonLink
      actionId="knowledge-upload-personal"
      aria-haspopup="dialog"
      aria-expanded={open}
      href="/my-knowledge"
      icon={<Upload size={17} strokeWidth={1.8} />}
      variant="primary"
      onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.currentTarget.focus();
        setNotice(null);
        setDraftId(id => id + 1);
        setOpen(true);
      }}
    >上传个人资料</ButtonLink>
    <DialogPresence>{open && <ModalShell size="md" open busy={saving} onClose={() => setOpen(false)}
      title="上传个人资料" deepLinkHref="/my-knowledge" className="knowledge-upload-dialog">
        <PersonalKnowledgeUploadForm key={draftId} saving={saving} setSaving={setSaving} onNotice={report} />
        {notice?.tone === "error" && <InlineNotice tone="error" title="上传失败">{notice.text}</InlineNotice>}
    </ModalShell>}</DialogPresence>
  </>;
}
