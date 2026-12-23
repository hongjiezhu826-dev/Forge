"use client";

import { hasConciseAiCopy } from "./conciseCopy";
import { RotateCcw, ShieldCheck, Sparkles } from "lucide-react";

import { AiApplyReceipt } from "./AiApplyReceipt";
import { AiErrorState } from "./AiErrorState";
import { AiRunProgress } from "./AiRunProgress";
import { AiRunResult, isRulesFallbackRun } from "./AiRunResult";
import { Button } from "../components/ui/Button";
import { StatusTag, type StatusTagProps } from "../components/ui/StatusTag";
import type { AiReviewDecision, AiRunView } from "../../features/ai/runTypes";

export type AiRunPanelProps = {
  onApply?: () => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  onCorrect?: () => void | Promise<void>;
  onRetry?: () => void | Promise<void>;
  onReview?: (decision: AiReviewDecision, note: string) => void | Promise<void>;
  run: AiRunView;
};

const STATUS_LABELS: Record<AiRunView["status"], string> = {
  applied: "已应用",
  audited: "已审计",
  canceled: "已取消",
  canceling: "取消中",
  failed: "失败",
  queued: "排队中",
  rejected: "已拒绝",
  reviewed: "已复核",
  running: "运行中",
  succeeded: "待复核",
};

const STATUS_TONES: Record<AiRunView["status"], StatusTagProps["status"]> = {
  applied: "success",
  audited: "neutral",
  canceled: "neutral",
  canceling: "warning",
  failed: "danger",
  queued: "info",
  rejected: "danger",
  reviewed: "warning",
  running: "info",
  succeeded: "warning",
};

export function AiRunPanel({ onApply, onCancel, onCorrect, onRetry, onReview, run }: AiRunPanelProps) {
  const active = ["queued", "running", "canceling"].includes(run.status);
  const rulesFallback = isRulesFallbackRun(run);
  return (
    <article className="ai-run-panel" data-ai-run-status={run.status}>
      <header className="ai-run-panel__header">
        <div className="ai-run-panel__identity">
          <span className="ai-run-panel__index" aria-hidden="true">
            {rulesFallback ? "RULE" : <Sparkles strokeWidth={1.8} />}
          </span>
          <div>
            {!hasConciseAiCopy(run.surface) && <p className="ai-run-kicker">{run.surface} / {run.ref.store}</p>}
            <h2>{rulesFallback ? "规则运行" : "AI 运行"}</h2>
          </div>
        </div>
        <StatusTag status={STATUS_TONES[run.status]}>{STATUS_LABELS[run.status]}</StatusTag>
      </header>

      {active ? <AiRunProgress onCancel={onCancel} run={run} /> : null}
      {run.status === "failed" ? <AiErrorState error={run.error} onRetry={onRetry} /> : null}
      {run.status === "succeeded" ? <AiRunResult onReview={onReview} run={run} showReviewActions /> : null}
      {run.status === "reviewed" ? (
        <>
          <AiRunResult run={run} />
          <section className="ai-run-apply-gate" aria-label="应用确认">
            <div>
              {!hasConciseAiCopy(run.surface) && <p className="ai-run-kicker">HUMAN GATE / WRITEBACK LOCKED</p>}
              <h3>人工复核已完成，业务字段尚未写入。</h3>
              {!hasConciseAiCopy(run.surface) && <p>应用时将校验目标版本并生成不可覆盖的前后值回执。</p>}
            </div>
            <Button actionId="apply-ai-result" disabled={!onApply} icon={<ShieldCheck size={16} />} onClick={() => { void onApply?.(); }} variant="primary">应用到业务记录</Button>
          </section>
        </>
      ) : null}
      {(run.status === "applied" || run.status === "audited") && run.receipt
        ? <AiApplyReceipt onCorrect={run.status === "applied" ? onCorrect : undefined} receipt={run.receipt} />
        : null}
      {run.status === "canceled" ? (
        <section className="ai-run-terminal-state">
          <div>{!hasConciseAiCopy(run.surface) && <p className="ai-run-kicker">CANCELED / NO WRITEBACK</p>}<h3>运行已取消</h3></div>
          <Button actionId="retry-ai-run" disabled={!onRetry} icon={<RotateCcw size={16} />} onClick={() => { void onRetry?.(); }}>使用原输入重试</Button>
        </section>
      ) : null}
      {run.status === "rejected" ? (
        <section className="ai-run-terminal-state">
          <div>{!hasConciseAiCopy(run.surface) && <p className="ai-run-kicker">REJECTED / REVIEWED</p>}<h3>候选结果已拒绝</h3></div>
          <Button actionId="retry-ai-run" disabled={!onRetry} icon={<RotateCcw size={16} />} onClick={() => { void onRetry?.(); }}>使用原输入重试</Button>
        </section>
      ) : null}
    </article>
  );
}
