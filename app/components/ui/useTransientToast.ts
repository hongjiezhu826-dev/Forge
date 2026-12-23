"use client";

import { useEffect, useRef } from "react";

import { type ToastTone, useToastScope } from "./Toast";

export function useTransientToast(
  message: string,
  tone: ToastTone,
  options: { key?: string } = {},
) {
  const toast = useToastScope();
  const delivered = useRef("");
  const activeToastId = useRef("");
  const messageKey = options.key ?? "";

  useEffect(() => {
    const normalized = message.trim();
    if (!normalized) {
      if (toast && activeToastId.current) toast.dismiss(activeToastId.current);
      activeToastId.current = "";
      delivered.current = "";
      return;
    }
    if (!toast) return;
    const key = `${messageKey}:${tone}:${normalized}`;
    if (delivered.current === key) return;
    if (activeToastId.current) toast.dismiss(activeToastId.current);
    delivered.current = key;
    activeToastId.current = toast.show(normalized, tone);
  }, [message, messageKey, toast, tone]);

  useEffect(() => () => {
    if (toast && activeToastId.current) toast.dismiss(activeToastId.current);
    activeToastId.current = "";
    delivered.current = "";
  }, [toast]);
}
