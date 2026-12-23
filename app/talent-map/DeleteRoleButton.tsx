"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useDialogs } from "../components/DialogProvider";
import { Button } from "../components/ui/Button";
import { mapFetch, message, useCommandKey } from "./client";

export function DeleteRoleButton({ roleId, roleTitle, version, onDeleted, disabled }: {
  roleId: string; roleTitle: string; version: number; onDeleted: () => void; disabled?: boolean;
}) {
  const dialogs = useDialogs();
  const key = useCommandKey();
  const [busy, setBusy] = useState(false);

  async function deleteRole() {
    const confirmed = await dialogs.confirm({
      title: `删除岗位“${roleTitle}”？`,
      description: "将删除该岗位的继任梯队、外部寻访及技能图谱记录，删除后无法恢复。",
      confirmLabel: "确认删除",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await mapFetch("/api/talent-map", key({ action: "delete_role", roleId, version }));
    } catch (err) {
      dialogs.notify(message(err), "error");
      return;
    } finally {
      setBusy(false);
    }
    dialogs.notify(`已删除岗位“${roleTitle}”。`, "success");
    onDeleted();
  }

  return <Button size="small" variant="danger" icon={<Trash2 size={15} />}
    disabled={disabled || busy} loading={busy} onClick={deleteRole}>删除岗位</Button>;
}
