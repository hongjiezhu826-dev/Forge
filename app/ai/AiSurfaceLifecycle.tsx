"use client";

import { hasConciseAiCopy } from "./conciseCopy";
import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";

import { fetchForgeJson } from "./forgeApiClient";
import { useAiRunDock } from "./AiRunDockProvider";
import { Button } from "../components/ui/Button";
import type { AiRunSurface, AiRunView } from "../../features/ai/runTypes";

type AiApplyTarget = Readonly<{
  beforeSnapshot?: unknown;
  targetId: string;
  targetType: string;
  targetVersionBefore: number;
}>;

export type AiSurfaceLifecycleProps = {
  applyTarget?: AiApplyTarget;
  cancelSignal?: number;
  endpoint: string;
  hidePreflight?: boolean;
  initialRun?: AiRunView | null;
  launchLabel: string;
  onBusyChange?: (busy: boolean) => void;
  onResult?: (run: AiRunView) => void;
  onRunChange?: (run: AiRunView) => void;
  onTerminal?: (run: AiRunView) => Promise<void> | void;
  preflight: Readonly<{ ready: boolean; reason: string }>;
  request: unknown;
  startSignal?: number;
  surface: Exclude<AiRunSurface, "ai-runs" | "recruitment">;
};

type RunResponse = { error?: string; run?: AiRunView };
type PatchResponse = { error?: string; run?: AiRunView };
const ACTIVE = new Set<AiRunView["status"]>(["queued", "running", "canceling"]);
const TERMINAL = new Set<AiRunView["status"]>(["canceled", "failed", "succeeded"]);

export function AiSurfaceLifecycle({
  cancelSignal = 0,
  endpoint,
  hidePreflight = false,
  initialRun = null,
  launchLabel,
  onBusyChange,
  onResult,
  onRunChange,
  onTerminal,
  preflight,
  request,
  startSignal = 0,
  surface,
}: AiSurfaceLifecycleProps) {
  const { syncRun } = useAiRunDock();
  const [run, setRun] = useState<AiRunView | null>(initialRun);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deliveredNotification = useRef("");
  const terminalNotification = useRef("");
  const terminalCallback = useRef(onTerminal);
  const currentRun = useRef<AiRunView | null>(initialRun);
  const latestRequest = useRef(request);
  const originalRequest = useRef(request);
  const connectedExecutions = useRef(new Set<string>());
  const observedStartSignal = useRef(0);
  const observedCancelSignal = useRef(cancelSignal);

  const acceptRun = useCallback((next: AiRunView) => {
    if (next.surface !== surface) throw new Error("AI 运行返回了不匹配的业务界面。");
    currentRun.current = next;
    setRun(next);
    syncRun(next);
    onRunChange?.(next);
  }, [onRunChange, surface, syncRun]);

  useEffect(() => {
    if (initialRun) syncRun(initialRun);
  }, [initialRun, syncRun]);

  useEffect(() => {
    latestRequest.current = request;
  }, [request]);

  useEffect(() => {
    terminalCallback.current = onTerminal;
  }, [onTerminal]);

  useEffect(() => {
    onBusyChange?.(busy || Boolean(run && ACTIVE.has(run.status)));
  }, [busy, onBusyChange, run]);

  const refresh = useCallback(async () => {
    const active = currentRun.current;
    if (!active) return null;
    const { response, data } = await fetchForgeJson<RunResponse>(
      `/api/ai-runs?runKey=${encodeURIComponent(active.runKey)}`,
    );
    if (!response.ok || !data.run) throw new Error(data.error || "AI 运行状态暂时无法刷新。");
    acceptRun(data.run);
    return data.run;
  }, [acceptRun]);

  useEffect(() => {
    if (!run || !["queued", "running"].includes(run.status) || connectedExecutions.current.has(run.runKey)) return;
    connectedExecutions.current.add(run.runKey);
    void fetchForgeJson<RunResponse>("/api/ai-runs/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runKey: run.runKey }),
    }).then(({ response, data }) => {
      if (!response.ok || !data.run) throw new Error(data.error || "AI 运行未能进入可靠执行通道。");
      acceptRun(data.run);
    }).catch((cause) => {
      setError(cause instanceof Error ? cause.message : "AI 运行未能进入可靠执行通道，系统将自动恢复。");
    });
  }, [acceptRun, run]);

  useEffect(() => {
    if (!run || !ACTIVE.has(run.status)) return;
    const timer = window.setTimeout(() => {
      void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : "AI 运行状态暂时无法刷新。"));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [refresh, run]);

  useEffect(() => {
    if (run?.status !== "succeeded" || deliveredNotification.current === run.runKey) return;
    deliveredNotification.current = run.runKey;
    onResult?.(run);
  }, [onResult, run]);

  useEffect(() => {
    if (!run || !TERMINAL.has(run.status) || terminalNotification.current === run.runKey) return;
    let disposed = false;
    let retryTimer: number | undefined;
    const notify = async (attempt: number) => {
      try {
        await terminalCallback.current?.(run);
        if (!disposed) terminalNotification.current = run.runKey;
      } catch (cause) {
        if (disposed) return;
        if (attempt < 2) {
          retryTimer = window.setTimeout(() => { void notify(attempt + 1); }, 400 * (attempt + 1));
          return;
        }
        setError(cause instanceof Error ? cause.message : "AI 运行结果暂时无法同步到业务归档。");
      }
    };
    void notify(0);
    return () => {
      disposed = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [run]);

  const start = useCallback(async (reuseOriginal = false) => {
    if (!preflight.ready || busy || (currentRun.current && ACTIVE.has(currentRun.current.status))) return;
    if (!reuseOriginal) {
      originalRequest.current = latestRequest.current;
    }
    setBusy(true);
    setError("");
    try {
      const { response, data } = await fetchForgeJson<RunResponse>(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(originalRequest.current),
      });
      if (!response.ok || !data.run) throw new Error(data.error || "AI 运行未能开始。");
      deliveredNotification.current = "";
      terminalNotification.current = "";
      acceptRun(data.run);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "AI 运行未能开始。");
    } finally {
      setBusy(false);
    }
  }, [acceptRun, busy, endpoint, preflight.ready]);

  const patch = useCallback(async (body: Record<string, unknown>) => {
    const { response, data } = await fetchForgeJson<PatchResponse>("/api/ai-runs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(data.error || "AI 运行操作未能完成。");
    if (data.run) acceptRun(data.run);
    return data;
  }, [acceptRun]);

  useEffect(() => {
    if (startSignal === observedStartSignal.current) return;
    observedStartSignal.current = startSignal;
    void start(false);
  }, [start, startSignal]);

  const perform = useCallback(async (operation: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await operation(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "AI 运行操作未能完成。"); }
    finally { setBusy(false); }
  }, [busy]);

  const cancel = useCallback(() => perform(async () => {
    const active = currentRun.current;
    if (!active) return;
    await patch({ action: "cancel", expectedStatus: active.status, runKey: active.runKey });
  }), [patch, perform]);

  useEffect(() => {
    if (cancelSignal === observedCancelSignal.current) return;
    observedCancelSignal.current = cancelSignal;
    void cancel();
  }, [cancel, cancelSignal]);

  return (
    <section className="ai-surface-lifecycle" data-ai-surface={surface} data-concise={hasConciseAiCopy(surface)}>
      {!run && !hidePreflight ? (
        <div className="ai-surface-lifecycle__preflight">
          {!preflight.ready && <p>{preflight.reason}</p>}
          <Button actionId={`start-${surface}-ai-run`} disabled={!preflight.ready} icon={<Sparkles size={16} />} loading={busy} onClick={() => { void start(); }} variant={hasConciseAiCopy(surface) ? "secondary" : "primary"}>
            {launchLabel}
          </Button>
        </div>
      ) : null}
      {error ? <p className="ai-surface-lifecycle__error" role="alert">{error}</p> : null}
    </section>
  );
}
