"use client";

import { hasConciseAiCopy } from "./conciseCopy";
import { tenantFetch as fetch } from "../../lib/client/tenantFetch";

import { usePathname } from "next/navigation";
import { Bot, ChevronDown, CircleStop, ExternalLink, RotateCcw, Trash2, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import type { AiRunView } from "../../features/ai/runTypes";
import { aiRunTaskName, providerPhaseLabel } from "../../features/ai/runLabels";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { useSiteMotion } from "../components/ui/Motion";
import { isMobileShellPath, isPublicShellPath } from "../navigation/publicPaths";
import { AiDockFrame, useAiDockContent } from "./AiDockMotion";
import { useAiRunDock } from "./AiRunDockProvider";
import {AiRequestDock} from './AiRequestDock';
import {getAiRequests,getServerAiRequests,subscribeAiRequests,syncSamePathWorkspaceReturn} from '../../lib/client/aiRequestActivity';
import {tenantStorageKey} from '../../lib/client/tenantStorage';
import {isProjectDomainRun,notifyProjectRunUpdate,projectRunAction} from './projectRunAction';

const ACTIVE = new Set<AiRunView["status"]>(["queued", "running", "canceling"]);
const DISPOSABLE_RECRUITMENT_STATUSES = new Set<AiRunView["status"]>(["failed", "canceled", "rejected"]);

function isRetainedRecruitmentReport(run: AiRunView) {
  return run.ref.store === "recruitment" && !ACTIVE.has(run.status) && !DISPOSABLE_RECRUITMENT_STATUSES.has(run.status);
}
const STATUS_LABELS: Record<AiRunView["status"], string> = {
  applied: "已应用（历史）",
  audited: "已审计（历史）",
  canceled: "已取消",
  canceling: "取消中",
  failed: "失败",
  queued: "排队中",
  rejected: "已拒绝（历史）",
  reviewed: "已复核（历史）",
  running: "运行中",
  succeeded: "已完成",
};

const EXCLUDED_SOURCE_PATH = /^\/(ai-runs|approvals|cycles|imports|templates|versions)\/?$/u;

function pathSpecificity(url: URL) {
  const segments = url.pathname.split("/").filter(Boolean).length;
  let params = 0;
  for (const [key, value] of url.searchParams.entries()) {
    if (key !== "runKey" && value.trim()) params += 1;
  }
  return segments * 10 + params * 2 + (url.hash ? 1 : 0);
}

function sharesSourceRoot(candidate: URL, base: URL) {
  const basePath = base.pathname.replace(/\/+$/u, "") || "/";
  const candidatePath = candidate.pathname.replace(/\/+$/u, "") || "/";
  if (basePath === "/") return candidatePath === "/";
  return candidatePath === basePath || candidatePath.startsWith(`${basePath}/`);
}

function sourceHref(run: AiRunView, capturedReturnPath?: string) {
  if (!run.sourcePath.startsWith("/") || run.sourcePath.startsWith("//")) return null;
  const baseUrl = URL.parse(run.sourcePath, window.location.origin);
  if (!baseUrl || baseUrl.origin !== window.location.origin || EXCLUDED_SOURCE_PATH.test(baseUrl.pathname)) return null;
  let chosen = baseUrl;
  if (capturedReturnPath && capturedReturnPath.startsWith("/") && !capturedReturnPath.startsWith("//")) {
    const capturedUrl = URL.parse(capturedReturnPath, window.location.origin);
    if (
      capturedUrl
      && capturedUrl.origin === window.location.origin
      && !isPublicShellPath(capturedUrl.pathname)
      && !EXCLUDED_SOURCE_PATH.test(capturedUrl.pathname)
      && sharesSourceRoot(capturedUrl, baseUrl)
      && pathSpecificity(capturedUrl) > pathSpecificity(baseUrl)
    ) {
      chosen = capturedUrl;
    }
  }
  chosen.searchParams.set("runKey", run.runKey);
  return `${chosen.pathname}${chosen.search}${chosen.hash}`;
}

function elapsedLabel(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1_000));
  if (seconds < 60) return `${seconds} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

function stateTitle(run: AiRunView) {
  if (run.status === "succeeded" && run.surface === "talent-development") return "候选建议已生成，待人工核对";
  if (run.status === "succeeded") return "结果已送达工具";
  if (run.status === "failed") return run.error?.title || "AI 运行未完成";
  if (run.status === "canceled") return "运行已取消";
  if (ACTIVE.has(run.status)) return phaseLabel(run);
  return "历史运行记录";
}

function phaseLabel(run: AiRunView) {
  const phase = run.progress.phase.trim();
  const provider = providerPhaseLabel(phase);
  if (provider) return provider;
  if (/[一-鿿]/u.test(phase)) return phase;
  if (/queued|waiting|provider|connecting/iu.test(phase)) return "正在连接 AI 服务";
  if (/validat|schema|integrity/iu.test(phase)) return "正在校验业务结果";
  if (/deliver|write|apply|fill/iu.test(phase)) return "正在回填业务工具";
  if (/generat|running|infer/iu.test(phase)) return "正在生成业务结果";
  return run.status === "queued" ? "正在排队" : "正在处理任务";
}

export function AiRunDock() {
  const pathname = usePathname();
  const dock = useAiRunDock();
  const motion = useSiteMotion();
  const { state: contentState, rendered: contentRendered, toggleProps, toggleRef, frameRef, contentRef, contentProps } = useAiDockContent(dock.expanded);
  const [busy, setBusy] = useState(false);
  const [deletingRunKey, setDeletingRunKey] = useState("");
  const [error, setError] = useState("");
  const requests=useSyncExternalStore(subscribeAiRequests,getAiRequests,getServerAiRequests);
  const [requestSelection,setRequestSelection]=useState({id:'',latestId:''});
  const [hiddenRequestId,setHiddenRequestId]=useState('');
  const scopedRequests=requests.filter(item=>item.scope===tenantStorageKey('ai-request'));
  const latestRequest=scopedRequests.at(-1);
  const request=(requestSelection.latestId===latestRequest?.id?scopedRequests.find(item=>item.id===requestSelection.id):null)??latestRequest;
  const selected = dock.runs[dock.selectedRunKey] ?? dock.runKeys.map((key) => dock.runs[key]).find(Boolean);

  if (!dock.provided || isPublicShellPath(pathname) || isMobileShellPath(pathname) || typeof document === "undefined") return null;
  if(request&&(!selected||hiddenRequestId!==latestRequest?.id))return <AiRequestDock key={motion.enabled ? "requests" : request.id} activity={request} activities={scopedRequests} onSelect={id=>setRequestSelection({id,latestId:latestRequest?.id??''})} onShowRuns={selected?()=>setHiddenRequestId(latestRequest?.id??''):undefined}/>;
  if(!selected)return null;

  const terminal = !ACTIVE.has(selected.status);
  const returnHref = sourceHref(selected, dock.returnPaths[selected.runKey]);

  async function patch(action: "cancel" | "retry") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const domainKey=isProjectDomainRun(selected)?await projectRunAction(selected,action):null;
      const response = domainKey ? await fetch(`/api/ai-runs?runKey=${encodeURIComponent(domainKey)}`) : await fetch("/api/ai-runs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, expectedStatus: selected.status, runKey: selected.runKey }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; run?: AiRunView };
      if (!response.ok || !payload.run) throw new Error(payload.error || "AI 运行操作未能完成。");
      dock.syncRun(payload.run);
      if (action === "retry") {
        const executionResponse = await fetch("/api/ai-runs/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ runKey: payload.run.runKey }),
        });
        const executionPayload = await executionResponse.json().catch(() => ({})) as { error?: string; run?: AiRunView };
        if (!executionResponse.ok || !executionPayload.run) {
          throw new Error(executionPayload.error || "AI 重试已登记，但执行器没有启动。");
        }
        dock.syncRun(executionPayload.run);
        if(isProjectDomainRun(executionPayload.run))notifyProjectRunUpdate(executionPayload.run);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "AI 运行操作未能完成。");
    } finally {
      setBusy(false);
    }
  }

  async function deleteRun(run: AiRunView) {
    if (deletingRunKey || ACTIVE.has(run.status)) return;
    if (isRetainedRecruitmentReport(run)) {
      dock.dismissRun(run.runKey);
      return;
    }
    setDeletingRunKey(run.runKey);
    setError("");
    try {
      await dock.deleteTerminal(run.runKey);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法删除这条 AI 运行记录。");
    } finally {
      setDeletingRunKey("");
    }
  }

  return createPortal(
    <AiDockFrame frameRef={frameRef} expanded={dock.expanded} contentState={contentState} status={selected.status}>
      <header className="ai-run-dock__header">
        <span aria-hidden="true" className="ai-run-dock__mark"><Bot size={18} strokeWidth={1.8} /></span>
        <button {...toggleProps} ref={toggleRef} className="ai-run-dock__identity" onClick={() => dock.setExpanded(!dock.expanded)} type="button">
          <span>AI RUN / {String(dock.runKeys.indexOf(selected.runKey) + 1).padStart(2, "0")}</span>
          <b>{aiRunTaskName(selected)}</b>
        </button>
        <span className="ai-run-dock__status">{STATUS_LABELS[selected.status]}{ACTIVE.has(selected.status) ? ` · ${elapsedLabel(selected.progress.elapsedMs)}` : ""}{dock.runKeys.length > 1 ? ` · ${dock.runKeys.length} 条` : ""}</span>
        <IconButton
          {...toggleProps}
          data-native-cursor="true"
          label={dock.expanded ? "收起 AI 运行浮窗" : "展开 AI 运行浮窗"}
          onClick={dock.expanded ? dock.minimize : dock.expand}
          size="small"
          title=""
          tooltip={false}
        >
          <ChevronDown aria-hidden="true" size={17} className="ai-run-dock__chevron" />
        </IconButton>
      </header>

      {contentRendered ? <div {...contentProps} ref={contentRef} className="ai-run-dock__content">
        {dock.runKeys.length > 1 ? <nav aria-label="当前 AI 运行" className="ai-run-dock__runs">
          {dock.runKeys.map((runKey, index) => {
            const run = dock.runs[runKey];
            if (!run) return null;
            const retained = isRetainedRecruitmentReport(run);
            const actionLabel = retained
              ? `从浮窗移除第 ${index + 1} 条 AI 运行提示：${aiRunTaskName(run)}`
              : `删除第 ${index + 1} 条 AI 运行记录：${aiRunTaskName(run)}`;
            return <div className="ai-run-dock__run" data-current={String(runKey === selected.runKey)} key={runKey}>
              <button aria-current={runKey === selected.runKey ? "true" : undefined} className="ai-run-dock__run-select" onClick={() => dock.selectRun(runKey)} type="button">
                <span>{String(index + 1).padStart(2, "0")}</span><b>{aiRunTaskName(run)}</b><small>{STATUS_LABELS[run.status]}</small>
              </button>
              {!ACTIVE.has(run.status) ? <IconButton className="ai-run-dock__run-delete" label={actionLabel} loading={deletingRunKey === runKey} onClick={() => { void deleteRun(run); }} size="small" title={retained ? "从浮窗移除" : "删除记录"} tone={retained ? "default" : "danger"} tooltip={retained ? "从浮窗移除" : "删除记录"}>{retained ? <X size={15} strokeWidth={1.8} /> : <Trash2 size={15} strokeWidth={1.8} />}</IconButton> : null}
            </div>;
          })}
        </nav> : null}

        <div className="ai-run-dock__state">
          <div>
            {!hasConciseAiCopy(selected.surface) && <p className="ai-run-kicker">{selected.surface} / {selected.ref.store}</p>}
            <h2>{stateTitle(selected)}</h2>
          </div>
          {terminal ? (isRetainedRecruitmentReport(selected)
            ? <IconButton label={`从浮窗移除当前 AI 运行提示：${aiRunTaskName(selected)}`} onClick={() => { void deleteRun(selected); }} size="small" title="从浮窗移除" tooltip="从浮窗移除"><X size={17} strokeWidth={1.8} /></IconButton>
            : <IconButton label={`删除当前 AI 运行记录：${aiRunTaskName(selected)}`} loading={deletingRunKey === selected.runKey} onClick={() => { void deleteRun(selected); }} size="small" title="删除记录" tone="danger" tooltip="删除记录"><Trash2 size={17} strokeWidth={1.8} /></IconButton>) : null}
        </div>

        {ACTIVE.has(selected.status) ? <div className="ai-run-dock__progress">
          <div aria-label="AI 运行进度" aria-valuemax={100} aria-valuemin={0} aria-valuenow={selected.progress.percent} role="progressbar">
            <i style={{ transform: `scaleX(${Math.min(100, Math.max(0, selected.progress.percent)) / 100})` }} />
          </div>
          <p><span>{phaseLabel(selected)}</span><span>{selected.progress.percent}% · {elapsedLabel(selected.progress.elapsedMs)}</span></p>
        </div> : null}

        {selected.status === "succeeded" && (!hasConciseAiCopy(selected.surface) || selected.surface === "talent-development") ? <p className="ai-run-dock__message">{selected.surface === "talent-development" ? "候选建议尚未回填或发布。请返回业务页面核对，并选择需要回填的内容。" : "结果已自动回填到发起它的工具中，请返回业务页面校对。"}</p> : null}
        {selected.status === "failed" ? <p className="ai-run-dock__message">{selected.error?.reason || "本次运行未能完成，请重试。"}</p> : null}
        {error ? <p className="ai-run-dock__error" role="alert">{error}</p> : null}

        <div className="ai-run-dock__actions">
          {request&&<Button size="small" onClick={()=>setHiddenRequestId('')}>查看其他 AI 请求</Button>}
          {returnHref && <ButtonLink actionId="ai-run-return-source" href={returnHref} icon={<ExternalLink size={15} />} onClick={(event) => syncSamePathWorkspaceReturn(event, returnHref)} size="small" variant="secondary">返回业务页面</ButtonLink>}
          {selected.status === "queued" || selected.status === "running" ? <Button icon={<CircleStop size={15} />} loading={busy} onClick={() => { void patch("cancel"); }} size="small">取消运行</Button> : null}
          {selected.status === "failed" || selected.status === "canceled" || selected.status === "rejected" ? <Button icon={<RotateCcw size={15} />} loading={busy} onClick={() => { void patch("retry"); }} size="small" variant="primary">使用原输入重试</Button> : null}
        </div>
      </div> : null}
    </AiDockFrame>,
    document.body,
  );
}
