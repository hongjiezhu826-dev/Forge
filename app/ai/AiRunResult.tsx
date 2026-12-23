"use client";

import { hasConciseAiCopy } from "./conciseCopy";
import { useState } from "react";
import { Check, PencilLine, Undo2, X } from "lucide-react";

import { ReadableText } from "../components/ui/ReadableText";
import { Button } from "../components/ui/Button";
import type { AiReviewDecision, AiRunView } from "../../features/ai/runTypes";

type AiRunResultProps = {
  onReview?: (decision: AiReviewDecision, note: string) => void | Promise<void>;
  run: AiRunView;
  showReviewActions?: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function isRulesFallbackRun(run: AiRunView) {
  return asRecord(run.outputSnapshot)?.source === "rules-fallback"
    || run.model === "qualification-rules-v1";
}

function textValue(value: unknown) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "无法显示该结果字段";
  }
}

function Evidence({ output }: { output: unknown }) {
  const evidence = asRecord(output)?.evidence;
  if (!Array.isArray(evidence) || evidence.length === 0) {
    return <p className="ai-run-result__empty">本次结果未附带独立证据条目，请结合原始业务记录复核。</p>;
  }
  return (
    <ol className="ai-run-result__evidence">
      {evidence.map((item, index) => <li key={`${index}-${textValue(item)}`}>{typeof item === "string" ? <ReadableText text={item} /> : textValue(item)}</li>)}
    </ol>
  );
}

export function AiRunResult({ onReview, run, showReviewActions = false }: AiRunResultProps) {
  const [note, setNote] = useState(run.review.note);
  const rulesFallback = isRulesFallbackRun(run);
  const output = asRecord(run.outputSnapshot);
  const resultEntries = output
    ? Object.entries(output).filter(([key]) => key !== "evidence")
    : [["result", run.outputSnapshot] as const];

  return (
    <section aria-labelledby="ai-run-result-title" className="ai-run-result" data-motion="immersive">
      <header className="ai-run-result__header">
        <div>
          {!hasConciseAiCopy(run.surface) && <p className="ai-run-kicker">{rulesFallback ? "RULE ENGINE / HUMAN REVIEW REQUIRED" : "PROVENANCE / REVIEW REQUIRED"}</p>}
          <h3 id="ai-run-result-title">{rulesFallback ? "规则候选结果（非 AI）" : "AI 候选结果"}</h3>
        </div>
        <dl className="ai-run-result__provenance">
          <div><dt>{rulesFallback ? "规则执行器" : "模型"}</dt><dd>{run.model || "未记录"}</dd></div>
        </dl>
      </header>

      <div className="ai-run-result__grid">
        <section aria-labelledby="ai-run-evidence-title">
          <h4 id="ai-run-evidence-title">证据索引</h4>
          <Evidence output={run.outputSnapshot} />
        </section>
        <section aria-labelledby="ai-run-output-title">
          <h4 id="ai-run-output-title">结构化输出</h4>
          <dl className="ai-run-result__fields">
            {resultEntries.map(([key, value]) => (
              <div key={key} className={typeof value === "string" || typeof value === "object" && value !== null ? "ai-run-result__text-field" : undefined}>
                <dt>{key}</dt>
                <dd>{typeof value === "string" ? <ReadableText text={value} /> : textValue(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {showReviewActions ? (
        <div className="ai-run-review">
          <label htmlFor={`ai-review-note-${run.ref.store}-${run.ref.id}`}>复核说明（选填）</label>
          <textarea
            id={`ai-review-note-${run.ref.store}-${run.ref.id}`}
            onChange={(event) => setNote(event.target.value)}
            placeholder="记录接受、修订、推翻或拒绝的依据"
            value={note}
          />
          <div className="ai-run-review__actions">
            <Button actionId="accept-ai-result" disabled={!onReview} icon={<Check size={16} />} onClick={() => { void onReview?.("accept", note); }} variant="primary">接受结果</Button>
            <Button actionId="revise-ai-result" disabled={!onReview} icon={<PencilLine size={16} />} onClick={() => { void onReview?.("revise", note); }}>修订后接受</Button>
            <Button actionId="overturn-ai-result" disabled={!onReview} icon={<Undo2 size={16} />} onClick={() => { void onReview?.("overturn", note); }}>推翻结论</Button>
            <Button actionId="reject-ai-result" disabled={!onReview} icon={<X size={16} />} onClick={() => { void onReview?.("reject", note); }} variant="danger">拒绝结果</Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
