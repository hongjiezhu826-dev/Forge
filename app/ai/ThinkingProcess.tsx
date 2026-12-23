"use client";

import { useEffect, useState } from "react";
import { m } from "motion/react";

import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { useSiteMotion } from "../components/ui/Motion";
import type { JudgmentSnapshot } from "./JudgmentConsole";

export type ForgeThinkingStage =
  | "facts"
  | "outcomes"
  | "root-cause"
  | "governance"
  | "execution";

const forgeStageLanguage = {
  facts: {
    code: "F",
    title: "事实归位",
    detail: "正在区分事实、判断、假设和仍待确认的缺口。",
  },
  outcomes: {
    code: "O",
    title: "结果对焦",
    detail: "正在定位目标、现状、业务差距与影响。",
  },
  "root-cause": {
    code: "R",
    title: "验证主要原因",
    detail: "正在挑战薄弱解释，并寻找会改变判断的反向证据。",
  },
  governance: {
    code: "G",
    title: "机制锻造",
    detail: "正在编排规则、责任、节奏、触发与例外处理。",
  },
  execution: {
    code: "E",
    title: "工具成型",
    detail: "正在把判断转成行动、工具、试点与验证条件。",
  },
} as const;

export function ThinkingProcess({
  active,
  model,
  steps,
  stage = "facts",
  title,
  detail,
  snapshot,
  onCancel,
}: {
  active: boolean;
  model: string;
  steps: readonly string[];
  stage?: ForgeThinkingStage;
  title?: string;
  detail?: string;
  snapshot?: JudgmentSnapshot;
  onCancel?: () => void;
}) {
  const [elapsed, setElapsed] = useState(0);
  const { reducedMotion } = useSiteMotion();

  useEffect(() => {
    if (!active) return;
    const startedAt = Date.now();
    const resetFrame = window.requestAnimationFrame(() => {
      setElapsed(0);
    });
    const elapsedTimer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => {
      window.cancelAnimationFrame(resetFrame);
      window.clearInterval(elapsedTimer);
    };
  }, [active]);

  if (!active) return null;
  const stageLanguage = forgeStageLanguage[stage];

  const depthLabel = model.toLowerCase().includes("max")
    ? "最大深度"
    : model.toLowerCase().includes("flash")
      ? "快速深度"
      : "高深度";

  return (
    <section className="thinking-process" data-motion="transition" role="status" aria-live="polite">
      <header>
        <div className="thinking-process-title">
          <div>
            <i />
            <span>FORGE 判断台</span>
          </div>
          <b>
            {stageLanguage.code} · {title || stageLanguage.title}
          </b>
        </div>
        <div className="thinking-process-meta">
          <span title={model}>{depthLabel}</span>
          <strong>{elapsed}s</strong>
          {onCancel && (
            <button onClick={onCancel} type="button">
              ■ 停止
            </button>
          )}
        </div>
      </header>
      <div className="thinking-process-body">
        <div className="thinking-now">
          <span>CURRENT FACE / {stageLanguage.code}</span>
          <h3>{detail || stageLanguage.detail}</h3>
          <div className="thinking-progress-track" aria-hidden="true">
            <i />
          </div>
          <div className="thinking-progress-caption">
            <span>PROCESSING</span>
            <b>FORGE 正在完成本轮判断</b>
          </div>
        </div>

        {snapshot &&
        (snapshot.judgment ||
          snapshot.challenge ||
          snapshot.gap ||
          snapshot.change) ? (
          <div className="thinking-snapshot">
            <span>本轮正在重铸上一轮判断</span>
            <h4>{snapshot.judgment || "候选判断仍在整理"}</h4>
            <div>
              <article>
                <b>挑战重点</b>
                <p>{snapshot.challenge || "继续寻找最薄弱假设"}</p>
              </article>
              <article>
                <b>关键缺口</b>
                <p>{snapshot.gap || "继续识别会改变判断的信息"}</p>
              </article>
            </div>
          </div>
        ) : (
          <div className="thinking-scope">
            <span>本轮检查范围</span>
            <div>
              {steps.map((step, index) => (
                <m.b
                  key={step}
                  initial={reducedMotion ? false : { opacity: 0, y: 6, filter: "blur(3px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  transition={reducedMotion ? { duration: 0 } : { ...FORGE_SPRINGS.expressive, delay: Math.min(index * 0.045, 0.28) }}
                >
                  {step}
                </m.b>
              ))}
            </div>
          </div>
        )}
      </div>
      <footer>
        <p>
          这里只显示当前判断维度与工作动作，不展示模型的隐藏思维原文。返回后会更新事实、挑战、判断变化和下一问。
        </p>
      </footer>
    </section>
  );
}
