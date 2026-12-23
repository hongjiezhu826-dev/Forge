"use client";

import { useEffect, useRef, useState } from "react";
import { tenantFetch } from "../../../lib/client/tenantFetch";
import { useMobileLivePill } from "../../components/ui/mobile/MobileLivePill";

async function readResult<T>(response: Response) {
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `读取或处理招聘记录失败（${response.status}）`);
  return data;
}

export function useRecruitmentData<T>(url: string | null, revision: number) {
  const [result, setResult] = useState<{ url: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    tenantFetch(url, { signal: controller.signal, cache: "no-store" }).then(readResult<T>).then(data => {
      if (!controller.signal.aborted) setResult({ url, revision, data });
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setResult({ url, revision, error: cause.message });
    });
    return () => controller.abort();
  }, [url, revision]);
  const current = result?.url === url ? result : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(url && current?.revision !== revision) };
}

export function useRecruitmentMutation(refresh: () => void) {
  const { showPill } = useMobileLivePill();
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  async function mutate(path: string, body: Record<string, unknown>, success: string) {
    if (active.current) throw new Error("操作进行中");
    active.current = true;
    setBusy(true);
    try {
      const response = await tenantFetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await readResult<{ warning?: string; feishuEvaluationPush?: { sent: number; failed: number } }>(response);
      const push = result.feishuEvaluationPush;
      const message = push ? `面试已结束，已推送 ${push.sent} 张反馈卡${push.failed ? `，${push.failed} 张发送失败` : ""}` : result.warning || success;
      showPill({ label: message, tone: result.warning || push?.failed ? "warning" : "positive" });
      refresh();
      return result;
    } catch (cause) {
      showPill({ label: cause instanceof Error ? cause.message : "操作未完成，请重试", tone: "danger" });
      throw cause;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { busy, mutate };
}
export type RecruitmentMutation = ReturnType<typeof useRecruitmentMutation>;
