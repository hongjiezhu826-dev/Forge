"use client";
import { useCallback, useRef, type FormEvent, type ReactNode } from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { Button } from "../components/ui/Button";

export async function mapFetch<T>(
  url: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const response = await tenantFetch(url, {
    cache: "no-store",
    signal,
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const json = (await response.json()) as {
    ok?: boolean;
    error?: string;
    code?: string;
    data: T;
  };
  if (!response.ok || !json.ok)
    throw Object.assign(new Error(json.error || "请求未完成，请重试。"), {code:json.code});
  return json.data as T;
}
export function useCommandKey() {
  const value = useRef({ body: "", id: "" });
  return (body: Record<string, unknown>) => {
    const serialized = JSON.stringify(body);
    if (value.current.body !== serialized)
      value.current = { body: serialized, id: crypto.randomUUID() };
    return { ...body, requestId: value.current.id };
  };
}
export function useInitialRecordFocus() {
  const focused = useRef(false);
  return useCallback((element: Pick<HTMLElement, "focus"> | null) => {
    if (element && !focused.current) {
      focused.current = true;
      element.focus();
    }
  }, []);
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="tm-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function CommandForm({
  submit,
  children,
  busy,
  label,
  formLabel,
  className,
}: {
  submit: (form: FormData) => Promise<boolean>;
  children: ReactNode;
  busy: boolean;
  label: string;
  formLabel?: string;
  className?: string;
}) {
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await submit(new FormData(form))) form.reset();
  }
  return (
    <form className={className ? "tm-form "+className : "tm-form"} aria-label={formLabel} onSubmit={handle}>
      {children}
      <div className="tm-form-actions">
        <Button type="submit" disabled={busy}>
          {label}
        </Button>
      </div>
    </form>
  );
}
export function message(error: unknown) {
  return error instanceof Error ? error.message : "本次操作未完成。";
}
export function day() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
    new Date(),
  );
}
