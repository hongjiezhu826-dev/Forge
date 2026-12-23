import { RotateCcw } from "lucide-react";

import { Button } from "../components/ui/Button";
import type { AiRunError } from "../../features/ai/runTypes";

type AiErrorStateProps = {
  error: AiRunError | null;
  onRetry?: () => void | Promise<void>;
};

const NEXT_ACTION_LABELS: Record<AiRunError["nextAction"], string> = {
  "contact-owner": "联系系统 Owner 并提供关联编号",
  "fix-input": "修正输入后重新发起",
  "request-access": "申请所需业务权限",
  retry: "可使用原输入安全重试",
};

export function AiErrorState({ error, onRetry }: AiErrorStateProps) {
  const current: AiRunError = error ?? {
    code: "AI_RUN_FAILED",
    correlationId: "",
    dataPreserved: true,
    nextAction: "retry",
    reason: "本次运行未完成，系统没有写入业务字段。",
    title: "AI 运行未完成",
  };
  return (
    <section aria-labelledby="ai-run-error-title" className="ai-run-error" data-motion="transition">
      <div className="ai-run-error__index" aria-hidden="true">ERR</div>
      <div className="ai-run-error__body">
        <p className="ai-run-kicker">STRUCTURED FAILURE / {current.code}</p>
        <h3 id="ai-run-error-title">{current.title}</h3>
        <p>{current.reason}</p>
        <dl className="ai-run-error__facts">
          <div>
            <dt>数据状态</dt>
            <dd>{current.dataPreserved ? "输入与证据已保留" : "需要重新确认输入与证据"}</dd>
          </div>
          <div>
            <dt>下一步</dt>
            <dd>{NEXT_ACTION_LABELS[current.nextAction]}</dd>
          </div>
          {current.correlationId ? <div><dt>关联编号</dt><dd>{current.correlationId}</dd></div> : null}
        </dl>
      </div>
      {current.nextAction === "retry" ? (
        <Button actionId="retry-ai-run" disabled={!onRetry} icon={<RotateCcw size={16} />} onClick={() => { void onRetry?.(); }} variant="primary">
          使用原输入重试
        </Button>
      ) : null}
    </section>
  );
}
