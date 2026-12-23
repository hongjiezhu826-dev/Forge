"use client";

import { useId, useRef } from "react";
import { ToneDialogAction } from "../../vendor/tone/ui/dialog";
import { AlertDialog, OverlayBody, OverlayFooter, OverlayHeader, OverlayMessageIcon } from "./ui/Dialog";
import { ForgeStampButton } from "./ui/motion/primitives";

export function ConfirmDialog({
  busy = false,
  confirmLabel = "确认删除",
  description,
  eyebrow,
  error = "",
  onCancel,
  onConfirm,
  onExitComplete,
  open,
  stampConfirm = false,
  stampLabel,
  stampSealText = "印",
  title,
  tone = "danger",
}: {
  busy?: boolean;
  confirmLabel?: string;
  description: string;
  eyebrow?: string;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
  onExitComplete?: () => void;
  open: boolean;
  /** 启用高仪式感长按 0.8s 朱砂落章确认模式 */
  stampConfirm?: boolean;
  stampLabel?: string;
  stampSealText?: string;
  title: string;
  tone?: "danger" | "info";
}) {
  const titleId = useId();
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog
      motion="smooth"
      className="forge-dialog"
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      initialFocusRef={cancelRef}
      labelledBy={titleId}
      describedBy={descriptionId}
      onClose={onCancel}
      onExitComplete={onExitComplete}
      open={open}
    >
      <OverlayHeader title={title} headingId={titleId} description={eyebrow} leading={<OverlayMessageIcon tone={tone} />} />
      <OverlayBody>
        <p id={descriptionId}>{description}</p>
        {error && <p className="forge-dialog-error" role="alert">{error}</p>}
      </OverlayBody>
      <OverlayFooter>
        <ToneDialogAction disabled={busy} onClick={onCancel} ref={cancelRef}>取消</ToneDialogAction>
        {stampConfirm ? (
          <ForgeStampButton
            disabled={busy}
            label={stampLabel ?? confirmLabel}
            loading={busy}
            onConfirm={onConfirm}
            sealText={stampSealText}
            tone={tone === "danger" ? "danger" : "brand"}
          />
        ) : (
          <ToneDialogAction loading={busy} onClick={onConfirm} tone={tone === "danger" ? "destructive" : "primary"}>
            {confirmLabel}
          </ToneDialogAction>
        )}
      </OverlayFooter>
    </AlertDialog>
  );
}
