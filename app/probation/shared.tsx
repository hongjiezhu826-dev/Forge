"use client";
import { DateInput } from "../components/ui/DateInput";
export { DateInput };
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { tenantFetch } from "../../lib/client/tenantFetch";
import { Button } from "../components/ui/Button";
import type {
  CaseOptions,
  CaseView,
  PersonOption,
  Receipt,
  Stage,
} from "../../lib/probation/types";

const generatedAccount = /^(?:(?:po-|pb-|ou_|on_)?[a-f\d]{20,}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i;
export function personLabel(person: PersonOption, includeUsername = true) {
  const name = person.name && !generatedAccount.test(person.name) ? person.name : "";
  const username = person.username && !generatedAccount.test(person.username) ? person.username : "";
  if (includeUsername && name && username && name !== username) return name + " · @" + username;
  return name || username || "姓名待核对";
}
export const caseManagers=(options:CaseOptions)=>options.managerCandidates ?? options.approvers?.filter(person=>person.canManageCase) ?? options.managers;

export const stages = {
  goals: "目标确认",
  tracking: "目标执行",
  self: "员工自评",
  manager: "主管评估",
  closing: "结果办理",
  archived: "已归档",
};
export function currentStage(stage: Stage | "approval"): keyof typeof stages {
  return stage === "approval" ? "closing" : stage;
}
export const casePath = (id: string) =>
  "/api/probation/cases/" + encodeURIComponent(id);
export function localDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? match[1] + "年" + Number(match[2]) + "月" + Number(match[3]) + "日" : value;
}
export function timestamp(at: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(at));
}
export function signature(by: Receipt | null) {
  return by ? personLabel({ id: by.userId, name: by.name }) + " · " + timestamp(by.at) : "待确认";
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await tenantFetch(url, { cache: "no-store", ...init });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const problem = body as {
      error?: string | { message?: string };
      message?: string;
    } | null;
    throw new HttpError(
      response.status,
      problem?.message ||
        (typeof problem?.error === "string"
          ? problem.error
          : problem?.error?.message) ||
        "请求未完成，请重试。",
    );
  }
  if (!body) throw new Error("未能读取服务器结果，请重试。");
  return body as T;
}
export function useResource<T>(url: string | null, refreshKey = "") {
  const [result, setResult] = useState<{
    url: string;
    data?: T;
    error?: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    request<T>(url, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ url, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({ url, error: error.message });
      });
    return () => controller.abort();
  }, [url, attempt, refreshKey]);
  return {
    data: result?.url === url ? result?.data : undefined,
    lastData: result?.data,
    lastUrl: result?.url,
    error: result?.url === url ? result?.error : undefined,
    refresh: () => setAttempt((v) => v + 1),
    setData: (data: T) => {
      if (url) setResult({ url, data });
    },
  };
}
export function useSave<T>(
  done: (data: T) => void | Promise<void>,
  denied?: () => void,
  conflictHint = "请查看最新版本后核对本次填写的内容。",
) {
  const [busy, setBusy] = useState(false),
    [failure, setFailure] = useState<{message:string; status?:number} | null>(null);
  const running = useRef(false),
    retry = useRef<{ key: string; id: string } | null>(null);
  async function send(
    url: string,
    data: Record<string, unknown>,
    method = "POST",
  ) {
    if (running.current) return false;
    const key = JSON.stringify([url, data, method]);
    if (retry.current?.key !== key)
      retry.current = { key, id: crypto.randomUUID() };
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const body = JSON.stringify({ ...data, requestId: retry.current.id });
      const submit = () =>
        request<T>(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.timeout(25000),
        });
      let result: T;
      try {
        result = await submit();
      } catch (error) {
        if (error instanceof HttpError) throw error;
        // Replaying the same ID retrieves the committed write after a lost response.
        result = await submit();
      }
      await done(result);
      retry.current = null;
      return true;
    } catch (e) {
      if (e instanceof HttpError && [401, 403, 404].includes(e.status))
        denied?.();
      const message = e instanceof Error ? e.message : "提交失败";
      setFailure({
        status: e instanceof HttpError ? e.status : undefined,
        message: e instanceof HttpError && e.status === 409 && conflictHint
          ? message + " " + conflictHint
          : message,
      });
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function reset() {
    setFailure(null);
    retry.current = null;
  }
  return { send, reset, busy, error: failure?.message || "", errorStatus: failure?.status };
}
export type Send = (
  path: string,
  data?: Record<string, unknown>,
  method?: string,
) => Promise<boolean>;
export type PanelProps = CaseView & { send: Send };
export function SubmitForm({
  onSubmit,
  children,
  label,
  disabled = false,
  id,
  externalSubmit,
}: {
  onSubmit: (data: FormData) => Promise<boolean>;
  children: ReactNode;
  label: string;
  disabled?: boolean;
  id?: string;
  externalSubmit?: boolean;
}) {
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (disabled) return;
    const form = e.currentTarget;
    if (await onSubmit(new FormData(form))) form.reset();
  }
  return (
    <form className="pb-form" id={id} onSubmit={submit}>
      {children}
      {!externalSubmit && <Button variant="primary" type="submit" disabled={disabled}>
        {label}
      </Button>}
    </form>
  );
}
export function Field({
  label,
  name,
  type = "text",
  required = true,
  defaultValue,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  defaultValue?: string | number;
}) {
  return (
    <label>
      {label}
      {type === "textarea" ? (
        <textarea name={name} required={required} defaultValue={defaultValue} />
      ) : type === "date" ? (
        <DateInput aria-label={label} name={name} required={required} defaultValue={defaultValue} />
      ) : (
        <input
          name={name}
          type={type}
          required={required}
          defaultValue={defaultValue}
          step={type === "number" ? "any" : undefined}
        />
      )}
    </label>
  );
}
export const value = (d: FormData, key: string) =>
  String(d.get(key) || "").trim();
export const FileNames = createContext<Record<string, string>>({});
export function FileLinks({ caseId, ids }: { caseId: string; ids: string[] }) {
  const names = useContext(FileNames);
  return (
    <>
      {ids.map((id, i) => (
        <a
          className="pb-file"
          key={id}
          href={casePath(caseId) + "/files/" + encodeURIComponent(id)}
        >
          {names[id] || "附件 " + (i + 1)}
        </a>
      ))}
    </>
  );
}
export function Upload({
  caseId,
  ids,
  onChange,
}: {
  caseId: string;
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const [uploading, setUploading] = useState(false),
    [error, setError] = useState("");
  const savedNames = useContext(FileNames);
  const [names, setNames] = useState<Record<string, string>>({});
  return (
    <div>
      <label>
        添加附件
        <input
          type="file"
          aria-disabled={uploading}
          onClick={(e) => {
            if (uploading) e.preventDefault();
          }}
          onChange={async (e) => {
            const input = e.currentTarget,
              file = input.files?.[0];
            if (!file) return;
            const body = new FormData();
            body.append("file", file);
            input.setCustomValidity("请等附件上传完成后再保存。");
            setUploading(true);
            setError("");
            try {
              const result = await request<{ id: string; name: string }>(
                casePath(caseId) + "/files",
                { method: "POST", body },
              );
              setNames((v) => ({ ...v, [result.id]: result.name }));
              onChange([...ids, result.id]);
            } catch (err) {
              setError(err instanceof Error ? err.message : "上传失败");
            } finally {
              setUploading(false);
              input.value = "";
              input.setCustomValidity("");
            }
          }}
        />
      </label>
      {uploading && <span role="status">正在上传附件…</span>}
      {ids.map((id, index) => (
        <div className="pb-actions" key={id}>
          <a href={casePath(caseId) + "/files/" + encodeURIComponent(id)}>
            {names[id] || savedNames[id] || "附件 " + (index + 1)}
          </a>
          <Button
            type="button"
            onClick={() => onChange(ids.filter((v) => v !== id))}
          >
            移除附件
          </Button>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
