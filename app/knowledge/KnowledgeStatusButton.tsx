"use client";

import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CirclePause, CirclePlay, Trash2 } from "lucide-react";
import { useDialogs } from "../components/DialogProvider";
import { Button, IconButton } from "../components/ui/Button";
import { useTransientToast } from "../components/ui/useTransientToast";

export function KnowledgeStatusButton({
  id,
  status,
  canDelete = false,
}: {
  id: string;
  status: "approved" | "paused";
  canDelete?: boolean;
}) {
  const router = useRouter();
  const dialogs = useDialogs();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useTransientToast(error, "error", { key: `knowledge-status-${id}-error` });
  const nextStatus = status === "approved" ? "paused" : "approved";

  async function updateStatus() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/knowledge", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: nextStatus }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "状态更新失败");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "状态更新失败");
    } finally {
      setSaving(false);
    }
  }

  async function removeItem() {
    if (!(await dialogs.confirm({
      title: "删除这条知识？",
      description: "知识正文、来源说明与证据边界将一并删除，操作无法恢复。",
      confirmLabel: "删除知识",
      tone: "danger",
    }))) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/knowledge?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "删除失败");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "删除失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="knowledge-status-control">
      <Button
        actionId={`knowledge-${nextStatus === "paused" ? "pause" : "resume"}-${id}`}
        icon={status === "approved" ? <CirclePause size={16} strokeWidth={1.8} /> : <CirclePlay size={16} strokeWidth={1.8} />}
        loading={saving}
        onClick={updateStatus}
        variant="secondary"
      >
        {status === "approved" ? "暂停 FORGE 调用" : "重新启用"}
      </Button>
      {canDelete && (
        <IconButton
          actionId={`knowledge-delete-${id}`}
          className="knowledge-delete-button"
          disabled={saving}
          label="删除知识"
          onClick={removeItem}
          tone="danger"
          tooltip="删除知识"
        >
          <Trash2 size={16} strokeWidth={1.8} />
        </IconButton>
      )}
    </div>
  );
}
