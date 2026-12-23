import { CircleStop } from "lucide-react";

import { Button } from "../components/ui/Button";
import type { AiRunView } from "../../features/ai/runTypes";
import { providerPhaseLabel } from "../../features/ai/runLabels";

type AiRunProgressProps = {
  onCancel?: () => void | Promise<void>;
  run: AiRunView;
};

function formatElapsed(elapsedMs: number) {
  const seconds = Math.max(0, Math.round(elapsedMs / 1_000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${seconds % 60} 秒`;
}

const PHASE_LABELS: Record<string, string> = {
  queued: "等待执行资源",
  running: "正在建立运行环境",
  canceling: "正在安全取消",
};

function phaseLabel(phase: string, status: AiRunView["status"]) {
  const normalized = phase.trim().toLowerCase();
  return providerPhaseLabel(phase) ?? PHASE_LABELS[normalized]
    ?? (phase.trim() || (status === "queued" ? PHASE_LABELS.queued : PHASE_LABELS.running));
}

export function AiRunProgress({ onCancel, run }: AiRunProgressProps) {
  const active = run.status === "queued" || run.status === "running";
  const phase = phaseLabel(run.progress.phase, run.status);
  const percent = Math.max(0, Math.min(100, Math.round(run.progress.percent)));

  return (
    <section
      aria-label="AI 运行进度"
      className="ai-run-progress"
      data-motion="transition"
    >
      <div className="ai-run-progress__main">
        <div className="ai-run-progress__heading">
          <p className="ai-run-progress__phase">{phase}</p>
          <span className="ai-run-progress__signal" aria-hidden="true">LIVE · {String(percent).padStart(3, "0")}</span>
        </div>
        <div
          aria-label="AI 运行完成度"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={percent}
          aria-valuetext={`${phase}，已完成 ${percent}%`}
          className="ai-run-progress__bar"
          role="progressbar"
        >
          <span
            aria-hidden="true"
            className="ai-run-progress__fill"
            style={{ transform: `scaleX(${percent / 100})` }}
          />
        </div>
        <div className="ai-run-progress__meta">
          <span>完成度 {percent}%</span>
          <span>已用时 {formatElapsed(run.progress.elapsedMs)}</span>
        </div>
      </div>
      <Button
        actionId="cancel-ai-run"
        disabled={!active || !onCancel}
        icon={<CircleStop size={16} />}
        onClick={() => { void onCancel?.(); }}
        variant="secondary"
      >
        {run.status === "canceling" ? "正在取消" : "取消运行"}
      </Button>
    </section>
  );
}
