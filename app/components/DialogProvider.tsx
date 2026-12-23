"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ToneDialogAction } from "../../vendor/tone/ui/dialog";
import { Field } from "./ui/Field";
import { AlertDialog, DialogPresence, OverlayBody, OverlayFooter, OverlayHeader, OverlayMessageIcon, PromptDialog } from "./ui/Dialog";
import { ToastProvider, ToastViewport, type ToastTone, useToast, useToastScope } from "./ui/Toast";

type DialogTone = "default" | "danger";
type NoticeTone = ToastTone;

type DialogOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: DialogTone;
};

type PromptOptions = DialogOptions & {
  inputLabel: string;
  initialValue?: string;
  placeholder?: string;
  required?: boolean;
};

type DialogRequest =
  | ({ kind: "confirm" } & DialogOptions & { resolve: (value: boolean) => void })
  | ({ kind: "prompt" } & PromptOptions & { resolve: (value: string | null) => void })
  | ({ kind: "alert" } & DialogOptions & { resolve: () => void });

type DialogApi = {
  confirm: (options: DialogOptions) => Promise<boolean>;
  prompt: (options: PromptOptions) => Promise<string | null>;
  alert: (options: DialogOptions) => Promise<void>;
  notify: (message: string, tone?: NoticeTone) => void;
};

function sameRequest(a: DialogRequest, b: DialogRequest) {
  if (a.kind !== b.kind || a.title !== b.title || a.description !== b.description ||
      a.tone !== b.tone || a.confirmLabel !== b.confirmLabel || a.cancelLabel !== b.cancelLabel) return false;
  return a.kind !== "prompt" || (b.kind === "prompt" && a.inputLabel === b.inputLabel &&
    a.initialValue === b.initialValue && a.required === b.required && a.placeholder === b.placeholder);
}

function settle(request: DialogRequest, confirmed: boolean, value: string) {
  if (request.kind === "alert") request.resolve();
  else if (request.kind === "prompt") request.resolve(confirmed ? value : null);
  else request.resolve(confirmed);
}

const DialogContext = createContext<DialogApi | null>(null);

export function useDialogs() {
  const value = useContext(DialogContext);
  if (!value) throw new Error("useDialogs must be used inside DialogProvider");
  return value;
}

function DialogRuntimeProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [inputValue, setInputValue] = useState("");
  const inputValueRef = useRef("");
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const toast = useToast();

  const current = useRef<DialogRequest | null>(null);
  const pending = useRef<DialogRequest[]>([]);
  const display = useCallback((request: DialogRequest | null) => {
    current.current = request;
    inputValueRef.current = request?.kind === "prompt" ? request.initialValue ?? "" : "";
    setInputValue(inputValueRef.current);
    setDialog(request);
  }, []);

  const enqueue = useCallback((request: DialogRequest) => {
    if (!current.current) {
      display(request);
      return;
    }
    if ([current.current, ...pending.current].some(item => sameRequest(item, request))) {
      settle(request, false, "");
      return;
    }
    pending.current.push(request);
  }, [display]);

  const confirm = useCallback((options: DialogOptions) => new Promise<boolean>(resolve => {
    enqueue({ kind: "confirm", ...options, resolve });
  }), [enqueue]);
  const prompt = useCallback((options: PromptOptions) => new Promise<string | null>(resolve => {
    enqueue({ kind: "prompt", ...options, resolve });
  }), [enqueue]);
  const alert = useCallback((options: DialogOptions) => new Promise<void>(resolve => {
    enqueue({ kind: "alert", ...options, resolve });
  }), [enqueue]);
  const notify = useCallback((message: string, tone: NoticeTone = "info") => {
    toast.show(message, tone);
  }, [toast]);

  const closeDialog = (request: DialogRequest, confirmed: boolean) => {
    if (current.current !== request) return;
    settle(request, confirmed, inputValueRef.current.trim());
    display(pending.current.shift() ?? null);
  };

  useEffect(() => () => {
    if (current.current) settle(current.current, false, "");
    for (const request of pending.current) settle(request, false, "");
    current.current = null;
    pending.current = [];
  }, []);

  const api = useMemo(() => ({ confirm, prompt, alert, notify }), [alert, confirm, notify, prompt]);
  const promptInvalid = dialog?.kind === "prompt" && dialog.required && !inputValue.trim();
  const Overlay = dialog?.kind === "prompt" ? PromptDialog : AlertDialog;

  return (
    <DialogContext.Provider value={api}>
      {children}
      <DialogPresence>{dialog ? (
        <Overlay
          key={JSON.stringify([dialog.kind, dialog.tone, dialog.title, dialog.description])}
          motion="smooth"
          className="forge-dialog"
          closeOnBackdrop={false}
          describedBy={descriptionId}
          initialFocusRef={dialog.kind === "prompt"
            ? promptRef
            : dialog.kind === "confirm" && dialog.tone === "danger"
              ? cancelRef
              : primaryRef}
          labelledBy={titleId}
          onClose={() => closeDialog(dialog, false)}
          open
        >
          <OverlayHeader title={dialog.title} headingId={titleId}
            leading={<OverlayMessageIcon tone={dialog.kind === "prompt" ? "prompt" : dialog.tone === "danger" ? "danger" : "info"} />} />
          <OverlayBody>
            <p id={descriptionId}>{dialog.description}</p>
            {dialog.kind === "prompt" ? (
              <Field className="forge-dialog-input" label={dialog.inputLabel}>
                <textarea
                  onChange={(event) => {
                    inputValueRef.current = event.target.value;
                    setInputValue(event.target.value);
                  }}
                  placeholder={dialog.placeholder}
                  required={dialog.required}
                  ref={promptRef}
                  rows={4}
                  value={inputValue}
                />
              </Field>
            ) : null}
          </OverlayBody>
          <OverlayFooter>
            {dialog.kind !== "alert" ? (
              <ToneDialogAction onClick={() => closeDialog(dialog, false)} ref={cancelRef}>{dialog.cancelLabel ?? "取消"}</ToneDialogAction>
            ) : null}
            <ToneDialogAction
              tone={dialog.tone === "danger" ? "destructive" : "primary"}
              disabled={promptInvalid}
              onClick={() => closeDialog(dialog, true)}
              ref={primaryRef}
              type="button"
            >
              {dialog.confirmLabel ?? (dialog.kind === "alert" ? "知道了" : "确认")}
            </ToneDialogAction>
          </OverlayFooter>
        </Overlay>
      ) : null}</DialogPresence>
    </DialogContext.Provider>
  );
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const inheritedToastScope = useToastScope();
  if (inheritedToastScope) return <DialogRuntimeProvider>{children}</DialogRuntimeProvider>;
  return (
    <ToastProvider>
      <DialogRuntimeProvider>{children}</DialogRuntimeProvider>
      <ToastViewport />
    </ToastProvider>
  );
}
