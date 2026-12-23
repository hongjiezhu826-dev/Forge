import { hasConciseAiCopy } from "./conciseCopy";
import { History } from "lucide-react";

import { Button } from "../components/ui/Button";
import type { AiApplyReceipt as AiApplyReceiptView } from "../../features/ai/runTypes";

type AiApplyReceiptProps = {
  onCorrect?: () => void | Promise<void>;
  receipt: AiApplyReceiptView;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : { value };
}

function display(value: unknown) {
  if (value === undefined) return "—";
  if (value === null) return "空值";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  try { return JSON.stringify(value); } catch { return "无法显示"; }
}

export function AiApplyReceipt({ onCorrect, receipt }: AiApplyReceiptProps) {
  const before = asRecord(receipt.beforeSnapshot);
  const after = asRecord(receipt.afterSnapshot);
  const planned = asRecord(receipt.plannedSnapshot);
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(planned)])).sort();

  return (
    <section aria-labelledby="ai-apply-receipt-title" className="ai-apply-receipt" data-motion="immersive">
      <header>
        <div>
          {!hasConciseAiCopy(receipt.surface) && <p className="ai-run-kicker">WRITEBACK RECEIPT / IMMUTABLE</p>}
          <h3 id="ai-apply-receipt-title">业务写入回执</h3>
        </div>
      </header>
      <dl className="ai-apply-receipt__target">
        <div><dt>目标</dt><dd>{receipt.targetType}</dd></div>
        <div><dt>复核人</dt><dd>{receipt.reviewerUsername}</dd></div>
      </dl>
      <div className="ai-apply-receipt__diff" role="table" aria-label="字段写入明细">
        <div className="ai-apply-receipt__row ai-apply-receipt__row--head" role="row">
          <span role="columnheader">字段</span><span role="columnheader">写入前</span><span role="columnheader">写入后</span>
        </div>
        {keys.map((key) => {
          const beforeText = display(before[key]);
          const afterText = display(Object.hasOwn(after, key) ? after[key] : planned[key]);
          const changed = beforeText !== afterText;
          return (
            <div className="ai-apply-receipt__row" key={key} role="row">
              <span role="cell">{key}</span>
              <span role="cell">{beforeText}</span>
              <span className="ai-apply-receipt__after" data-changed={changed ? "true" : undefined} role="cell">{afterText}</span>
            </div>
          );
        })}
      </div>
      <div className="ai-apply-receipt__footer">
        <Button actionId="correct-ai-application" disabled={!onCorrect} icon={<History size={16} />} onClick={() => { void onCorrect?.(); }}>发起前向更正</Button>
      </div>
    </section>
  );
}
