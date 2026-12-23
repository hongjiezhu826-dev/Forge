"use client";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "../components/ui/Button";
import { DialogPresence, FormDialog } from "../components/ui/Dialog";
import { MapRecordDialog, useInMapRecord, type MapDialogPresenceProps } from "./MapRecordDialog";
import { message } from "./client";

export function MapFormDialog({ title, context, submitLabel, onClose, onSave, children, open = true, motion, onExitComplete }: MapDialogPresenceProps & {
  title: string;
  context: string;
  submitLabel: string;
  onClose: () => void;
  onSave: (fields: FormData) => Promise<void>;
  children: ReactNode;
}) {
  const formId = useId();
  const inRecord = useInMapRecord();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave(new FormData(event.currentTarget));
      onClose();
    } catch (problem) {
      setError(message(problem));
    } finally {
      setBusy(false);
    }
  }
  const fields = <>{children}{error && <p role="alert" className="tm-error">{error}</p>}</>;
  const form = <FormDialog open={open} motion={motion} onExitComplete={onExitComplete} title={title} description={context}
    backdropClassName="atlas-dialog-backdrop" className="atlas-form-dialog" formId={formId} busy={busy}
    onClose={onClose} onSubmit={submit} submitLabel={submitLabel}>
    <div className="tm-map-form-fields">{fields}</div>
  </FormDialog>;
  if (inRecord) return <MapRecordDialog standaloneForm={form} open={open} title={title} context={context} className="atlas-form-dialog" closeLabel="关闭"
    closeDisabled={busy} onClose={onClose}
    secondary={<Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button>}
    primary={<Button form={formId} type="submit" variant="primary" loading={busy}>{submitLabel}</Button>}>
    <form id={formId} className="tm-map-form-fields" onSubmit={submit}>{fields}</form>
  </MapRecordDialog>;
  return <DialogPresence>{form}</DialogPresence>;
}
